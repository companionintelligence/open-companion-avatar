// Prepare a WebSpatial IPA. Uploading is deliberately separate from the build.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { checkReportEndpoint } from '../../../scripts/report-endpoint.mjs'
import { checkRelease } from '../../mobile/scripts/check-release.mjs'
import lock from '../../../scripts/pocket-assets/assets.lock.json' with { type: 'json' }

function publicUrl(value, key) {
  let url
  try { url = new URL(value) } catch { throw new Error(key + ' requires a public HTTPS URL') }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
    /^(?:localhost|127\.|\[::1\])/.test(url.hostname)) {
    throw new Error(key + ' requires a public HTTPS URL without credentials or parameters')
  }
  return url.href
}

export function plan(env, store, candidate = checkRelease()) {
  const { appleVersion } = candidate
  // Apple keeps a separate build train per platform. Let an updated visionOS
  // archive advance without changing the signed phone and tablet candidate.
  const requested = env.XR_BUILD_NUMBER || String(candidate.build)
  if (!/^[1-9]\d{0,8}$/.test(requested) || Number(requested) < candidate.build)
    throw new Error('XR_BUILD_NUMBER must be a positive integer at least as large as the release build')
  const build = Number(requested)
  const { XR_TEAM_ID: team, XR_BUNDLE_ID: id } = env
  if (!/^[A-Z0-9]{10}$/.test(team ?? '')) throw new Error('Set XR_TEAM_ID to the registered team')
  if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+){2,}$/.test(id ?? '') || id === 'com.webspatial.test') {
    throw new Error('Set XR_BUNDLE_ID to the existing visionOS app identifier')
  }
  if (env.XR_VERSION && env.XR_VERSION !== appleVersion) throw new Error('XR_VERSION differs from candidate')
  if (env.XR_DEV_PASSWORD || Object.entries(env).some(([key, value]) =>
    value && /^VITE_.*(?:TOKEN|PASSWORD|API_KEY|SECRET|DSN)$/i.test(key))) {
    throw new Error('Remove credentials from the WebSpatial build environment')
  }
  if (env.XR_SENTRY_DSN && !/^https:\/\/[a-f0-9]{32}@o\d+\.ingest(?:\.(?:us|de))?\.sentry\.io\/[1-9]\d*$/.test(env.XR_SENTRY_DSN)) {
    throw new Error('Invalid public XR project address')
  }
  const serverKey = store ? 'XR_PROD_SERVER' : 'XR_PRE_SERVER'
  const base = publicUrl(env[serverKey], serverKey)
  if (env.POCKET_PACK && !['text', 'full'].includes(env.POCKET_PACK))
    throw new Error('Use POCKET_PACK=text or POCKET_PACK=full')
  publicUrl(checkReportEndpoint(env.REPORT_ENDPOINT, { release: true }), 'REPORT_ENDPOINT')
  // In the pinned builder updateVersion() sets CURRENT_PROJECT_VERSION only.
  const args = ['build', '--platform', 'visionos', '--base', base, '--bundle-id', id, '--teamId', team,
    '--version', String(build)]
  if (store) args.push('--buildType', 'app-store-connect')
  return { id, build, appleVersion, args, base, pocket: Boolean(env.POCKET_PACK),
    settings: 'MARKETING_VERSION = ' + appleVersion + '\nCURRENT_PROJECT_VERSION = ' + build + '\n' }
}

export function verifyIdentity(info, expected) {
  if (info.CFBundleIdentifier !== expected.id || info.CFBundleShortVersionString !== expected.appleVersion ||
    info.CFBundleVersion !== String(expected.build) || !info.CFBundleSupportedPlatforms?.includes('XROS')) {
    throw new Error('Unexpected visionOS platform, identity, marketing version or build in exported IPA')
  }
}

// The pinned WebSpatial template omits a microphone usage message and permits
// arbitrary HTTP loads. Override just the application target during archiving.
export function writeVisionConfig(temp, expected) {
  const config = join(temp, 'Version.xcconfig')
  const plist = join(temp, 'Avatar.plist')
  copyFileSync(new URL('./Avatar.plist', import.meta.url), plist)
  writeFileSync(config, expected.settings +
    'JUNE_INFO_web_spatial = ' + plist + '\n' +
    'INFOPLIST_FILE = $(JUNE_INFO_$(TARGET_NAME:identifier))\n', { mode: 0o600 })
  return config
}

export function verifyPrivacy(info) {
  if (!info.NSMicrophoneUsageDescription?.trim() || Object.keys(info.NSAppTransportSecurity ?? {}).length) {
    throw new Error('Missing visionOS microphone purpose or unexpected network exceptions')
  }
}

// The window loads Pocket from the hosted origin, independently of the native
// room. Verify the entry module and probe large files without downloading them.
async function verifyPocket(get) {
  const entry = 'pocket-avatar.js'
  const [size, sha] = lock.bundled[entry]
  const sdk = await get('/pocket-sdk/' + entry)
  if (sdk.status !== 200 || !sdk.body || !/^(application|text)\/javascript\s*(;|$)/i.test(sdk.headers.get('content-type'))) {
    await sdk.body?.cancel()
    throw new Error('Expected Pocket JavaScript module')
  }
  const hash = createHash('sha256')
  let received = 0
  for await (const chunk of sdk.body) {
    received += chunk.length
    if (received > size) throw new Error('Oversized Pocket module')
    hash.update(chunk)
  }
  if (received !== size || hash.digest('hex') !== sha) throw new Error('Hosted Pocket SDK differs from candidate')

  const weights = Object.keys(lock.assets).filter(name => name.startsWith('makers/brain/') && name.endsWith('.onnx_data'))
  if (!weights.length) throw new Error('Missing Pocket model pins')
  const runtimes = ['asyncify', 'jspi'].map(type => 'photo/run/ort-wasm-simd-threaded.' + type + '.wasm')
  for (const name of [...runtimes, ...weights]) {
    const [total] = lock.assets[name]
    const response = await get('/pocket-sdk/' + name, { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' })
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (response.status !== 206 || response.headers.get('content-range') !== 'bytes 0-0/' + total ||
        !response.body || mime === 'text/html' || (name.endsWith('.wasm') && mime !== 'application/wasm')) {
      // A server ignoring Range may be sending the entire model.
      await response.body?.cancel()
      throw new Error('Invalid Pocket asset range or content type for ' + name)
    }
    let bytes = 0
    for await (const chunk of response.body) {
      bytes += chunk.length
      if (bytes > 1) break
    }
    if (bytes !== 1) throw new Error('Invalid Pocket range body for ' + name)
  }
}

// The WebSpatial CLI reads the local manifest even when the hosted origin
// serves an unrelated web app. Check the actual entry point before signing.
export async function verifyHost(base, request = fetch, pocket = false) {
  const page = publicUrl(base, 'WebSpatial host')
  const local = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'))
  const get = async (path, headers) => {
    const response = await request(new URL(path, page), {
      headers, credentials: 'omit', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000)
    })
    if (!response.ok || response.redirected) {
      await response.body?.cancel()
      throw new Error('WebSpatial host returned HTTP ' + response.status + ' for ' + path)
    }
    return response
  }
  const html = await (await get(page)).text()
  if (!/<html\b[^>]*\bclass=["'][^"']*\bis-spatial\b/i.test(html)) {
    throw new Error('Expected the XR_ENV=avp WebSpatial entry point')
  }
  const manifest = await (await get('/manifest.json')).json().catch(() => null)
  if (!isDeepStrictEqual(manifest, local)) throw new Error('Hosted WebSpatial manifest differs from candidate')
  if (pocket) await verifyPocket(get)
}

async function main(mode) {
  if (!['check', 'preview', 'store'].includes(mode)) throw new Error('Choose check, preview or store')
  const expected = plan(process.env, mode !== 'preview')
  if (mode === 'check') return console.log('visionOS candidate inputs OK', expected.appleVersion, expected.build)
  if (process.platform !== 'darwin') throw new Error('Building visionOS requires macOS with Xcode')
  process.chdir(fileURLToPath(new URL('../', import.meta.url)))
  const folder = 'build/' + mode + '-' + expected.build
  if (existsSync(folder)) throw new Error('Use a clean checkout or move the previous output first')
  await verifyHost(expected.base, fetch, expected.pocket)
  if (expected.pocket) console.log('Verified hosted Pocket SDK and text model range responses')
  const temp = mkdtempSync(join(tmpdir(), 'avatar-vision-'))
  try {
    const config = writeVisionConfig(temp, expected)
    execFileSync(process.execPath, ['scripts/vision-builder.mjs', ...expected.args, '--export', folder], {
      env: { ...process.env, XR_ENV: 'avp', XCODE_XCCONFIG_FILE: config,
        VITE_XR_SENTRY_DSN: process.env.XR_SENTRY_DSN || '', VITE_XR_PACKAGE: 'vision' }, stdio: 'inherit'
    })
    // This builder can swallow xcodebuild errors. Require one newly exported app.
    const files = readdirSync(folder).filter(file => file.endsWith('.ipa'))
    if (files.length !== 1) throw new Error('Expected one visionOS IPA')
    const ipa = join(folder, files[0])
    const entries = execFileSync('unzip', ['-Z1', ipa], { encoding: 'utf8', maxBuffer: 8 << 20 })
      .split('\n').filter(entry => /^Payload\/[^/]+\.app\/Info\.plist$/.test(entry))
    if (entries.length !== 1) throw new Error('Expected one app bundle')
    const input = execFileSync('unzip', ['-p', ipa, entries[0]])
    const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', '-'], { input }))
    verifyIdentity(info, expected)
    verifyPrivacy(info)
    console.log('Verified local visionOS IPA', ipa)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2])
