// Wire format v1. Keep this tiny, dependency-free receiver identical in Avatar and Compass.
// The only address in the link identifies the opener. An app does not fetch from it.
const prefix = '#activity?'
export function memoryOrigin(hash) {
  if (!hash.startsWith(prefix)) return null
  const from = new URLSearchParams(hash.slice(prefix.length)).get('from')
  if (!from || hash !== prefix + new URLSearchParams({ from })) return null
  try {
    const url = new URL(from)
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    return (url.protocol === 'https:' || local) && url.origin === from ? from : null
  } catch {
    return null
  }
}

function shape(value, keys) {
  return !!value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).sort().join(' ') === keys
}
function label(value, limit = 256) {
  return typeof value === 'string' && !!value.trim() && value.length <= limit &&
    !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value)
}
function instant(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return false
  const date = new Date(value.slice(0, 10) + 'T00:00:00Z')
  return Number.isFinite(Date.parse(value)) && Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value.slice(0, 10)
}
function position(value) {
  return value === null || (Array.isArray(value) && value.length === 3 &&
    Object.keys(value).join(' ') === '0 1 2' && value.every(n => Number.isFinite(n) && Math.abs(n) <= 1e6))
}
export function validProjection(message) {
  if (!shape(message, 'activity type') || message.type !== 'companion.activity.open.v1') return false
  const task = message.activity
  if (!shape(task, 'dueAt observation status title') || !label(task.title, 500) ||
      !['open', 'packed', 'done', 'preview'].includes(task.status) || !(task.dueAt === null || instant(task.dueAt))) return false
  const o = task.observation
  if (task.status === 'preview' && (o === null || task.dueAt !== null)) return false
  return o === null || (
    shape(o, 'accuracyM aligned basis label observedAt positionM revision roomName simulated') &&
    label(o.label) && label(o.roomName) && instant(o.observedAt) && ['capture', 'upload'].includes(o.basis) &&
    Number.isSafeInteger(o.revision) && o.revision > 0 && position(o.positionM) &&
    (o.accuracyM === null || (Number.isFinite(o.accuracyM) && o.accuracyM >= 0 && o.accuracyM <= 1e6)) &&
    typeof o.aligned === 'boolean' && (o.simulated === null || typeof o.simulated === 'boolean')
  )
}

export const dateLabel = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const provenance = o => o.simulated === true ? 'Simulation' :
  o.simulated === null ? 'Source type unknown' : 'Reviewed scan'
export const stamp = o => (o.basis === 'capture' ? 'Captured ' : 'Uploaded ') + dateLabel(o.observedAt)
export const accuracy = o => o.accuracyM === null ? 'Accuracy unknown' : 'Reported uncertainty ' + o.accuracyM + ' m'

export function start(render) {
  const byId = id => document.getElementById(id)
  const source = memoryOrigin(location.hash)
  const opener = window.opener
  const events = new AbortController()
  const options = { signal: events.signal }
  let port
  let opened = false
  let timer, wall, elapsed
  const ended = 'Private view closed. Open the activity again in Memory to continue.'
  function close(text = ended, intent = 'close') {
    if (events.signal.aborted) return
    events.abort()
    clearTimeout(timer)
    if (port) {
      port.onmessage = port.onmessageerror = null
      port.postMessage('companion.activity.' + intent + '.v1')
      port.close()
      port = undefined
    }
    window.opener = null
    byId('view').replaceChildren()
    byId('view').hidden = true
    byId('approval').remove()
    byId('end').hidden = true
    byId('notice').textContent = text
    byId('notice').hidden = false
  }
  function expire() {
    close(port && !opened
      ? 'Memory didn’t respond within 30 seconds. Switch to the Memory tab and open this item again.'
      : ended)
  }
  function limit(ms) {
    clearTimeout(timer)
    wall = Date.now() + ms
    elapsed = performance.now() + ms
    timer = setTimeout(expire, ms)
  }
  function current() {
    if (events.signal.aborted) return false
    if (document.hidden || Date.now() >= wall || performance.now() >= elapsed) {
      if (document.hidden) close()
      else expire()
      return false
    }
    return true
  }
  if (!source || location.search || !opener || opener.closed || window.top !== window) {
    close('Choose Continue in Memory to open a private activity.')
    return
  }
  try { history.replaceState(null, '', location.pathname) } catch { close(); return }
  byId('source').textContent = source
  byId('approval').hidden = false
  byId('end').hidden = false
  limit(60000)
  byId('end').addEventListener('click', () => close(), options)
  for (const name of ['pagehide', 'hashchange', 'popstate', 'storage']) {
    window.addEventListener(name, () => close(), options)
  }
  document.addEventListener('visibilitychange', () => { if (port) current() }, options)
  window.addEventListener('focus', () => { if (port) current() }, options)
  byId('continue').addEventListener('click', () => {
    if (!current() || port || opener.closed || opener !== window.opener) return close()
    const { port1, port2 } = new MessageChannel()
    port = port1
    byId('approval').hidden = true
    byId('notice').textContent = 'Checking your selection with Memory. Stay on this tab for up to 30 seconds.'
    byId('notice').hidden = false
    // No data is visible while Memory checks the app, account and selection.
    limit(30000)
    port.onmessageerror = () => close()
    port.onmessage = ({ data, ports }) => {
      if (!current() || ports.length) return close()
      if (opened && data === 'companion.activity.renew.v1') return limit(15000)
      if (opened || !validProjection(data)) return close()
      opened = true
      limit(15000)
      const task = data.activity
      byId('notice').hidden = true
      byId('title').textContent = task.title
      const preview = task.status === 'preview'
      byId('status').textContent = { open: 'To do', packed: 'Packed', done: 'Done', preview: 'One-time preview' }[task.status]
      byId('due').textContent = preview ? 'No task created' : task.dueAt ? 'Due ' + dateLabel(task.dueAt) : 'No due date'
      byId('packed').hidden = task.status !== 'open'
      byId('done').hidden = byId('confirm-note').hidden = preview || task.status === 'done'
      for (const intent of ['packed', 'done', 'compass']) {
        const button = byId(intent)
        if (button && !button.hidden) button.addEventListener('click', () => {
          if (current()) close('Switch to the Memory tab to confirm. Keep this tab open until you confirm. No changes have been made here.', intent)
        }, options)
      }
      try {
        render(task, { current, close, options, byId })
        byId('view').hidden = false
        byId('title').focus()
      } catch { close() }
    }
    try {
      opener.postMessage('companion.activity.ready.v1', source, [port2])
      window.opener = null
    } catch { close() }
  }, options)
}
