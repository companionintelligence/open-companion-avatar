// Opt in with node scripts/check-call-switch.mjs ORIGIN [switch-budget-ms].
// One phone tab, no microphone or chat. Uses the bundled fictional Ari portrait.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const [origin, limit] = process.argv.slice(2)
const url = new URL(origin)
assert.equal(url.origin, origin)
assert(
  (url.hostname === '127.0.0.1' && url.protocol === 'http:') ||
    (url.hostname.endsWith('.ts.net') && url.protocol === 'https:'),
)
if (limit !== undefined) assert(Number.isFinite(Number(limit)) && Number(limit) > 0)

// Measure in the tab from the actual tap (or initial navigation), without
// Playwright round trips. Neither a poster nor a ready packet counts as a
// live picture. Wait for a decoded, visible and nonblank canvas as well.
function observe() {
  function start(started) {
    const old = document.querySelector('.pc-picture canvas')
    const result = { started }
    window.currentSwitch = result
    function frame() {
      if (window.currentSwitch !== result) return
      const ms = Math.round(performance.now() - started)
      const canvas = document.querySelector('.pc-picture canvas')
      const phase = document.querySelector('.phone-call')?.dataset.phase
      if (canvas && canvas !== old) {
        if (phase === 'Offline') result.failure = document.querySelector('.pc-line').textContent
        if (phase === 'Ready') result.readyMs ??= ms
        const poster = document.querySelector('.pc-picture img:not([hidden])')
        const thumb = document.querySelector('nav [aria-current=true] img')
        if (poster?.complete && poster.naturalWidth && poster.clientWidth) {
          if (poster.src !== thumb?.src) result.failure = 'Wrong portrait for the selected avatar'
          result.visibleMs ??= ms
        } else if (started > 0 && !thumb?.src.startsWith('data:')) {
          result.failure = 'Blank preview while switching presets'
        }
        const opacity = Number(getComputedStyle(canvas).opacity)
        if (opacity > 0 && canvas.clientWidth && canvas.parentElement.dataset.live === 'true') {
          if (!result.pixels) {
            // Sample the face region, excluding badges and footer credits.
            const probe = document.createElement('canvas')
            probe.width = probe.height = 16
            const ctx = probe.getContext('2d')
            const w = canvas.width,
              h = canvas.height
            ctx.drawImage(canvas, w / 5, h / 5, w * 0.6, h * 0.6, 0, 0, 16, 16)
            const rgb = [...ctx.getImageData(0, 0, 16, 16).data].filter((_, i) => i % 4 !== 3)
            if (Math.max(...rgb) - Math.min(...rgb) < 20) result.failure = 'Blank live canvas'
            result.pixels = rgb
            result.liveMs = ms
            result.visibleMs ??= ms
          }
          if (opacity === 1) result.opaqueMs ??= ms
        }
      }
      if (!result.failure && !(result.readyMs !== undefined && result.opaqueMs !== undefined))
        requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
  start(0)
  document.addEventListener(
    'click',
    (event) => {
      if (event.target.closest('nav.pc-grid button:not(.pc-edit), .pc-apply .pc-primary'))
        start(performance.now())
    },
    true,
  )

  // Bind packets to the selection that opened the socket. A trailing frame
  // from an aborted switch must never satisfy the next switch.
  window.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args)
      this.measurement = window.currentSwitch
      const current = this.measurement
      this.addEventListener('message', ({ data }) => {
        if (data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(data)
          const i = bytes.indexOf(10)
          if (i > 0 && i < 128 && bytes[i + 1] === 255 && bytes[i + 2] === 216)
            current.jpegMs ??= Math.round(performance.now() - current.started)
        } else {
          const packet = JSON.parse(data)
          if (packet.event === 'ready') current.reserved = true
          if (packet.event === 'failure') current.failure = packet.code
        }
      })
    }
    send(data) {
      if (typeof data === 'string') {
        const packet = JSON.parse(data)
        if (packet.op === 'boot') {
          this.measurement.actor = packet.name
          this.measurement.custom = !!packet.profile?.photo
        }
      }
      super.send(data)
    }
  }
}

const browser = await chromium.launch({ args: ['--disable-webgl', '--disable-features=WebGPU'] })
const issues = []
const baseline = new Map()
const rows = []
const button = (page, name) => page.getByRole('button', { name, exact: true })
try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  })
  let navigations = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest()) navigations++
  })
  page.on('pageerror', (error) => issues.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) issues.push(response.status() + ' ' + new URL(response.url()).pathname)
  })
  page.on('websocket', (socket) => {
    if (socket.url() !== origin.replace(/^http/, 'ws') + '/session') issues.push('Unexpected socket')
  })
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (
      target.origin === origin &&
      request.method() === 'GET' &&
      !/^\/pocket|\.(bin|onnx|wasm|face)$/.test(target.pathname)
    )
      return route.continue()
    issues.push('Unexpected phone fetch')
    return route.abort()
  })
  await page.addInitScript(observe)

  async function measure(name, mode) {
    const interrupted = mode === 'interrupted'
    if (mode === 'open') await page.goto(origin + '/call?presenter=jane')
    else if (mode === 'photo') await button(page.getByRole('dialog'), 'Start call').tap()
    else await button(page.getByRole('navigation'), name).tap()
    await page.waitForFunction(
      (partial) => {
        const result = window.currentSwitch
        return (
          result.failure ||
          (partial
            ? result.visibleMs !== undefined
            : result.readyMs !== undefined && result.opaqueMs !== undefined)
        )
      },
      interrupted,
      { timeout: 35000 },
    )
    const result = await page.evaluate(() => {
      const label = document.querySelector('.pc-picture strong').textContent
      return { ...window.currentSwitch, label }
    })
    const { failure, label, actor, custom, reserved, pixels, visibleMs, readyMs, jpegMs, liveMs, opaqueMs } =
      result
    assert(!failure, name + ' ' + failure)
    assert.equal(label, name)
    rows.push({ mode, name, visibleMs, readyMs, jpegMs, liveMs, opaqueMs })
    if (interrupted) return
    assert.equal(actor, mode === 'photo' ? 'mara' : name.toLowerCase())
    assert.equal(custom, mode === 'photo')
    assert(
      reserved && jpegMs !== undefined && jpegMs <= liveMs,
      'Missing current host picture or reservation',
    )
    // Compare a revisit to the first five faces and the custom photo. This
    // catches reusing the wrong renderer even when the name and URL changed.
    if (baseline.has(name)) {
      const distance = (ref) => pixels.reduce((sum, v, i) => sum + (v - ref[i]) ** 2, 0)
      const nearest = [...baseline].sort((a, b) => distance(a[1]) - distance(b[1]))[0][0]
      assert.equal(nearest, name, 'Unexpected first live face on return to ' + name)
    } else baseline.set(name, pixels)
  }

  await measure('Jane', 'open')
  for (const name of ['Jack', 'John', 'Sasha', 'Mara']) await measure(name, 'switch')
  await button(page, 'All avatars and settings').tap()
  const dialog = page.getByRole('dialog')
  await dialog
    .locator('input[type=file]')
    .setInputFiles(fileURLToPath(new URL('../apps/web/src/presenter/cast/ari.jpg', import.meta.url)))
  await dialog.getByRole('checkbox', { name: /This is my face/ }).check()
  await dialog.locator('input[type=text]').fill('Guest')
  await measure('Guest', 'photo')
  assert(!page.url().includes('Guest'))
  for (const name of ['Mara', 'Jack', 'John', 'Sasha', 'Jane']) await measure(name, 'return')
  // Deliberately abandon in-flight connections as soon as a face is visible.
  for (const name of ['Mara', 'John', 'Jane']) await measure(name, 'interrupted')
  await measure('Jack', 'burst')
  assert.equal(navigations, 1, 'The picker reloaded the phone page')
  await button(page, 'End call').tap()
  assert.deepEqual(issues, [])
  if (limit !== undefined) {
    for (const row of rows.filter((r) => ['switch', 'return', 'burst'].includes(r.mode))) {
      assert(Math.max(row.liveMs, row.readyMs) < Number(limit), row.mode + ' ' + row.name + ' over budget')
    }
  }
} finally {
  console.table(rows)
  await browser.close()
}
