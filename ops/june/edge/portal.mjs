// Use only Avatar's public device grant. Never give the browser OAuth tokens.
const client = 'companion-unity-avatar'
const portal = 'https://hub.ci.computer'
const device = async (path, data) => {
  const res = await fetch(portal + '/api/auth/device/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ client_id: client, ...data }),
    redirect: 'manual',
    signal: AbortSignal.timeout(8000)
  })
  if (res.status >= 300 && res.status < 400) throw Error('Unexpected redirect')
  if (!res.ok && path === 'code')
    throw Object.assign(Error('Portal refused challenge'), { code: 'portal', status: res.status })
  const row = await res.json().catch(() => {
    throw Object.assign(Error('Format'), { code: 'portal', status: 'format' })
  })
  if (!res.ok && !['authorization_pending', 'slow_down'].includes(row.error))
    throw Error('Portal unavailable')
  return row
}
export async function start() {
  const row = await device('code', {
    scope: 'openid email',
    device_name: 'Companion Avatar',
    device_platform: 'Web'
  })
  const url = new URL(row.verification_uri_complete)
  if (
    url.origin !== portal ||
    url.username ||
    url.password ||
    url.pathname !== '/device' ||
    !row.device_code ||
    !row.user_code ||
    url.searchParams.get('user_code') !== row.user_code
  )
    throw Object.assign(Error('Invalid challenge'), { code: 'portal', status: 'link' })
  return {
    code: row.device_code,
    link: url.href,
    userCode: row.user_code,
    ttl: Math.min(600, Number(row.expires_in) || 300),
    interval: Math.max(3, Number(row.interval) || 5)
  }
}
export async function profile(code) {
  const value = await device('token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    device_code: code
  })
  if (value.error === 'authorization_pending' || value.error === 'slow_down')
    return { pending: true, delay: value.error === 'slow_down' ? 5 : 0 }
  if (!value.access_token) throw Error('Incomplete grant')
  try {
    const res = await fetch(portal + '/api/auth/oauth2/userinfo', {
      headers: { Authorization: 'Bearer ' + value.access_token, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000)
    })
    if (!res.ok) throw Error('Account unavailable')
    return { person: await res.json(), ttl: Math.min(3600, Math.floor(value.expires_in || 900)) }
  } finally {
    // A device grant can include a Memory audience. End the entire grant before
    // issuing a separate site session, even for declined accounts or a bad profile.
    await revoke(value.refresh_token || value.access_token)
  }
}

async function revoke(token) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(portal + '/api/auth/oauth2/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: client, token }),
      redirect: 'manual',
      signal: AbortSignal.timeout(2500)
    }).catch(() => null)
    if (res?.status === 200) return
    if (res && res.status !== 503) break
  }
  throw Error('Device sign-out unavailable')
}
