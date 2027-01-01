// Opt in with node scripts/check-call-switch.mjs ORIGIN [switch-budget-ms] [--rapid] [--during-fit].
// --rapid isolates two-preset revisits and connection churn.
// --during-fit leaves and rejoins the same guest during its first fit.
// One phone tab, no microphone or chat. Uses the bundled fictional Ari portrait.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const rapidOnly = args.includes('--rapid')
const duringFit = args.includes('--during-fit')
const [origin, limit] = args.filter((arg) => arg !== '--rapid' && arg !== '--during-fit')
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
  let visit
  window.connectionLog = []
  function start(started) {
    const old = document.querySelector('.pc-picture canvas')
    const result = { started, boots: 0 }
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
      if (
        event.target.closest('nav.pc-grid button:not(.pc-edit, [aria-current=true]), .pc-apply .pc-primary')
      )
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
      this.attempt = { boots: 0, parks: 0, stale: false }
      window.connectionLog.push(this.attempt)
      this.addEventListener('message', ({ data }) => {
        if (data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(data)
          const i = bytes.indexOf(10)
          if (i > 0 && i < 128 && bytes[i + 1] === 255 && bytes[i + 2] === 216) {
            current.jpegMs ??= Math.round(performance.now() - current.started)
            const header = JSON.parse(new TextDecoder().decode(bytes.subarray(0, i)))
            if (header.source !== 'mesh') current.full = true
          }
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
        if (packet.op === 'park') this.attempt.parks++
        if (packet.op === 'boot') {
          visit ??= packet.visit
          if (!visit || visit !== packet.visit)
            this.measurement.failure = 'Lost private visit during a switch'
          this.attempt.boots++
          this.attempt.stale ||= this.measurement !== window.currentSwitch
          this.measurement.boots++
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
    const guest = name === 'Guest'
    if (mode === 'open') await page.goto(origin + '/call?presenter=jane')
    else if (guest) {
      await button(page, 'All avatars and settings').tap()
      const dialog = page.getByRole('dialog')
      await dialog
        .locator('input[type=file]')
        .setInputFiles(fileURLToPath(new URL('../apps/web/src/presenter/cast/ari.jpg', import.meta.url)))
      await dialog.getByRole('checkbox', { name: /This is my face/ }).check()
      await dialog.locator('input[type=text]').fill(name)
      await button(dialog, 'Start call').tap()
      assert(!page.url().includes(name))
    } else if (mode !== 'spam') await button(page.getByRole('navigation'), name).tap()
    await page.waitForFunction(
      (step) => {
        const result = window.currentSwitch
        return (
          result.failure ||
          (step === 'interrupted'
            ? result.visibleMs !== undefined
            : result.readyMs !== undefined && (step === 'fitting' || result.opaqueMs !== undefined))
        )
      },
      mode,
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
    rows.push({ mode, name, boots: result.boots, visibleMs, readyMs, jpegMs, liveMs, opaqueMs })
    if (interrupted) return
    assert.equal(result.boots, 1, 'Expected one boot for ' + name)
    assert.equal(actor, guest ? 'mara' : name.toLowerCase())
    assert.equal(custom, guest)
    if (mode === 'fitting') {
      assert(reserved && visibleMs !== undefined && !result.full, 'Expected the guest to be fitting')
      return
    }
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
  if (!rapidOnly) {
    for (const name of ['Jack', 'John', 'Sasha', 'Mara']) await measure(name, 'switch')
    if (duringFit) {
      await measure('Guest', 'fitting')
      await measure('Mara', 'return')
    }
    await measure('Guest', 'photo')
    await measure('Mara', 'return')
    await measure('Guest', 'return')
    for (const name of ['Jack', 'John', 'Sasha', 'Jane']) await measure(name, 'return')
    // Real taps, abandoning in-flight connections as soon as a face is visible.
    for (const name of ['Mara', 'John', 'Jane']) await measure(name, 'interrupted')
    await measure('Jack', 'burst')
  }

  // Exhaust any two-spare pool. Each completed selection must get its own boot.
  for (let i = 0; i < 4; i++) {
    await measure('Mara', 'repeat')
    await measure('Jane', 'repeat')
  }

  // Exercise taps within one network turn, regardless of how fast a parked
  // renderer answers. Let each React update commit before the next click.
  const before = await page.evaluate(async () => {
    const count = window.connectionLog.length
    const presets = [...document.querySelectorAll('nav.pc-grid button:not(.pc-edit)')]
    for (const name of ['Mara', 'Mara', 'Jane', 'Mara', 'Jane', 'Mara', 'Jane', 'Jane']) {
      const selected = presets.find((b) => b.textContent.trim() === name)
      const same = selected.hasAttribute('aria-current')
      const previous = document.querySelector('.pc-picture canvas')
      selected.click()
      await Promise.resolve()
      const poster = document.querySelector('.pc-picture img:not([hidden])')
      if (!poster?.complete || !poster.naturalWidth || poster.src !== selected.querySelector('img').src)
        throw Error('Expected immediate poster for ' + name)
      if ((previous === document.querySelector('.pc-picture canvas')) !== same)
        throw Error('Unexpected canvas reuse or replacement for ' + name)
    }
    return count
  })
  await measure('Jane', 'spam')
  const log = await page.evaluate(() => window.connectionLog)
  const rapid = log.slice(before)
  assert(rapid.length >= 1 && rapid.length <= 2, 'Intermediate taps created superfluous sessions')
  assert(
    log.every((entry) => !entry.stale && entry.boots <= 1),
    'Stale or duplicate session boot',
  )
  assert(
    log.slice(0, -1).every((entry) => entry.boots === entry.parks),
    'A booted presenter was not parked on selection',
  )
  const boots = rapid.reduce((n, entry) => n + entry.boots, 0)
  assert.equal(boots, 1, 'Only the final same-turn selection should boot')
  console.log('Rapid sequence', { taps: 8, sockets: rapid.length, boots })
  assert.equal(navigations, 1, 'The picker reloaded the phone page')
  await button(page, 'End call').tap()
  assert.deepEqual(issues, [])
  if (limit !== undefined) {
    for (const row of rows.filter((r) => ['switch', 'return', 'burst', 'repeat', 'spam'].includes(r.mode))) {
      assert(Math.max(row.liveMs, row.readyMs) < Number(limit), row.mode + ' ' + row.name + ' over budget')
    }
  }
} finally {
  console.table(rows)
  await browser.close()
}
