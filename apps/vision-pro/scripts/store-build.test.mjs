import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { plan, verifyHost, verifyPrivacy, writeVisionConfig } from './store-build.mjs'
import lock from '../../../scripts/pocket-assets/assets.lock.json' with { type: 'json' }

test('the app target receives its own plist and retains the candidate versions', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vision-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const settings = 'MARKETING_VERSION = 1.2\nCURRENT_PROJECT_VERSION = 504004\n'
  const config = readFileSync(writeVisionConfig(dir, { settings }), 'utf8')
  assert.ok(config.startsWith(settings))
  assert.ok(config.includes('JUNE_INFO_web_spatial = ' + join(dir, 'Avatar.plist')))
  assert.ok(config.includes('INFOPLIST_FILE = $(JUNE_INFO_$(TARGET_NAME:identifier))'))
  const plist = readFileSync(join(dir, 'Avatar.plist'), 'utf8')
  assert.match(plist, /NSMicrophoneUsageDescription/)
  assert.match(plist, /UIApplicationSceneManifest/)
  assert.doesNotMatch(plist, /NSAppTransportSecurity|NSAllowsArbitraryLoads/)
})

test('an exported application must disclose microphone use and keep transport defaults', () => {
  const valid = { NSMicrophoneUsageDescription: 'Ask a question by voice' }
  verifyPrivacy(valid)
  for (const bad of [{}, { NSMicrophoneUsageDescription: ' ' },
    { ...valid, NSAppTransportSecurity: { NSAllowsArbitraryLoads: true } },
    { ...valid, NSAppTransportSecurity: { NSExceptionDomains: {} } }]) {
    assert.throws(() => verifyPrivacy(bad), /microphone/)
  }
})

test('the hosted origin must serve this spatial build before signing', async () => {
  const base = 'https://spatial.example/'
  const html = '<!doctype html><html lang="en" class="is-spatial dark">'
  const manifest = readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8')
  const site = (page, data) => async (url, options) => {
    assert.equal(options.redirect, 'error')
    assert.equal(url.origin + '/', base)
    assert.ok(['/', '/manifest.json'].includes(url.pathname))
    return new Response(url.pathname === '/' ? page : data)
  }
  await verifyHost(base, site(html, manifest))
  await assert.rejects(verifyHost(base, site('<html class="dark">', manifest)), /entry point/)
  await assert.rejects(verifyHost(base, site(html, html)), /manifest/)
  await assert.rejects(verifyHost(base, site(html, '{}')), /manifest/)
  await assert.rejects(verifyHost(base, async () => new Response('', { status: 403 })), /403/)
})

test('only explicit Pocket candidates require the hosted text model on their selected origin', () => {
  const env = { XR_TEAM_ID: 'ABCDE12345', XR_BUNDLE_ID: 'com.example.vision',
    XR_PRE_SERVER: 'https://preview.example/', XR_PROD_SERVER: 'https://store.example/',
    REPORT_ENDPOINT: 'https://store.example/report' }
  const candidate = { appleVersion: '1.2', build: 504004 }
  assert.equal(plan(env, false, candidate).pocket, false)
  const preview = plan({ ...env, POCKET_PACK: 'text' }, false, candidate)
  const store = plan({ ...env, POCKET_PACK: 'full' }, true, candidate)
  assert.equal(preview.pocket, true)
  assert.equal(preview.base, env.XR_PRE_SERVER)
  assert.equal(store.pocket, true)
  assert.equal(store.base, env.XR_PROD_SERVER)
  assert.throws(() => plan({ ...env, POCKET_PACK: 'typo' }, true, candidate), /POCKET_PACK/)
})

test('Pocket preflight pins the module and checks the origin’s WASM and model range responses', async () => {
  const base = 'https://spatial.example/app/'
  const sdk = readFileSync(new URL('../../web/public/pocket-sdk/pocket-avatar.js', import.meta.url))
  const manifest = readFileSync(new URL('../public/manifest.json', import.meta.url))
  const js = { 'content-type': 'text/javascript; charset=utf-8' }
  const ranges = []
  const host = (override = () => undefined) => async (url, options) => {
    assert.equal(url.origin, 'https://spatial.example')
    assert.equal(url.username + url.password + url.search + url.hash, '')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    if (url.pathname === '/app/') return new Response('<html class="is-spatial">')
    if (url.pathname === '/manifest.json') return new Response(manifest)
    assert.match(url.pathname, /^\/pocket-sdk\//)
    const name = url.pathname.slice('/pocket-sdk/'.length)
    if (name === 'pocket-avatar.js') return override(name) ?? new Response(sdk, { headers: js })
    assert.deepEqual(options.headers, { Range: 'bytes=0-0', 'Accept-Encoding': 'identity' })
    ranges.push(name)
    const headers = { 'content-range': 'bytes 0-0/' + lock.assets[name][0],
      'content-type': name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' }
    return override(name, headers) ?? new Response('x', { status: 206, headers })
  }
  await verifyHost(base, host(), true)
  assert.equal(ranges.filter(name => name.endsWith('.wasm')).length, 2)
  assert.equal(ranges.filter(name => name.endsWith('.onnx_data')).length, 3)
  assert.ok(ranges.some(name => name.includes('decoder_model_merged')))
  for (const url of ['http://spatial.example', 'https://id@spatial.example', base + '?key=abc', base + '#fragment'])
    await assert.rejects(verifyHost(url, () => assert.fail('unexpected request'), true), /public HTTPS/)

  for (const [response, error] of [
    [new Response('<html>'), /JavaScript/],
    [new Response('another build', { headers: js }), /differs/],
    [new Response('', { status: 302, headers: { location: 'https://unrelated.example' } }), /302/]
  ]) await assert.rejects(verifyHost(base, host(() => response), true), error)

  for (const bad of [
    () => new Response('whole file'),
    headers => new Response('x', { status: 206, headers: { ...headers, 'content-range': 'bytes 0-0/1' } }),
    headers => new Response('x', { status: 206, headers: { ...headers, 'content-type': 'text/html' } }),
    headers => new Response('xx', { status: 206, headers })
  ]) {
    const wrongModel = host((name, headers) => name.includes('decoder_model_merged') ? bad(headers) : undefined)
    await assert.rejects(verifyHost(base, wrongModel, true), /decoder_model_merged/)
  }
  const wrongMime = host((name, headers) => name.endsWith('.wasm')
    ? new Response('x', { status: 206, headers: { ...headers, 'content-type': 'application/octet-stream' } })
    : undefined)
  await assert.rejects(verifyHost(base, wrongMime, true), /\.wasm/)
})

test('Deno and pnpm package locally through the same validated WebSpatial tasks', () => {
  const read = name => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
  const { tasks } = read('deno.json')
  const { scripts } = read('package.json')
  for (const commands of [tasks, scripts]) {
    assert.doesNotMatch(JSON.stringify(commands), /publish:avp|webspatial-builder publish|XR_DEV_PASSWORD|--p=/)
  }
  for (const [task, mode] of [['check:avp', 'check'], ['build:avp', 'preview'], ['build:avp:store', 'store']]) {
    assert.equal(tasks[task], 'pnpm run ' + task)
    assert.equal(scripts[task], 'dotenv -e .env.local -- node scripts/store-build.mjs ' + mode)
  }
})

test('a visionOS update can advance independently of the mobile version', () => {
  const env = { XR_TEAM_ID: 'ABCDE12345', XR_BUNDLE_ID: 'com.example.vision',
    XR_PROD_SERVER: 'https://spatial.example.com', REPORT_ENDPOINT: 'https://spatial.example.com/report' }
  const candidate = { appleVersion: '1.2', build: 504004 }
  const result = plan({ ...env, XR_BUILD_NUMBER: '504005' }, true, candidate)
  assert.equal(result.appleVersion, '1.2')
  assert.equal(result.build, 504005)
  assert.equal(result.args[result.args.indexOf('--version') + 1], '504005')
  assert.match(result.settings, /CURRENT_PROJECT_VERSION = 504005/)
  assert.equal(plan(env, true, candidate).build, candidate.build)
  for (const supplied of ['0','0504005','-1','500004','1.2','1e9','504005\nA=1','1000000000'])
    assert.throws(() => plan({ ...env, XR_BUILD_NUMBER: supplied }, true, candidate), /XR_BUILD_NUMBER/)
})

test('restores stale visionOS scene IDs and retains panel geometry', async () => {
  const { restoreWindow } = await import('./vision-builder.mjs')
  const sdk = '            let spatialScene = SpatialApp.Instance.getScene(windowData)\n' +
    '            SpatialSceneView(spatialScene: spatialScene!)'
  const window = sdk + '\n        }\n        .windowStyle(.plain)\n'
  const volume = sdk + '\n            .frame(minWidth: 5)\n        }\n        .windowStyle(.volumetric)'
  const result = restoreWindow(window + volume)
  assert.doesNotMatch(result, /spatialScene!/)
  assert.match(result, /if let scene = app.getScene\(windowData\)/)
  assert.match(result, /windowData = app.createScene\(startURL, .window,/)
  assert.match(result, /windowData = app.createScene\(startURL, .volume,/)
  assert.match(result, /\.frame\(minWidth: 5\)/)
  for (const invalid of [result, window, volume + window, '']) {
    assert.throws(() => restoreWindow(invalid), /scene template/)
  }
})
