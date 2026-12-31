#!/usr/bin/env node
/**
 * Run after node scripts/pocket-avatar.mjs --vision and starting dev/preview.
 * node scripts/check-neural-window.mjs http://127.0.0.1:5173 [--executable-path /path/to/chromium]
 * Requires ffmpeg and a Chromium WebGPU adapter with shader-f16. Uses a
 * temporary fake camera of Pocket Avatar's invented Mara and a fake microphone
 * playing a bundled Jane line. No physical input devices are used.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium, expect } from '@playwright/test'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'executable-path': { type: 'string' } }
})
assert.equal(positionals.length, 1, 'Supply a single loopback origin')
const url = new URL(positionals[0])
assert(
  ['http:', 'https:'].includes(url.protocol) &&
    ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) &&
    !url.username &&
    !url.password &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash,
  'Supply a loopback HTTP(S) origin only'
)
const sample = fileURLToPath(new URL('../apps/web/public/pocket/files/people/mara-big.jpg', import.meta.url))
const spoken = fileURLToPath(new URL('../assets/voices/jane/4e04b031.mp3', import.meta.url))
const modelTimeout = 120_000

// Observe actual stream lifetimes, including a pending grant after the user
// dismisses the dialog. Only the denial and the timing of one grant are simulated.
function observeMedia() {
  const qa = (window.neuralQA = { calls: [], tracks: [], pending: 0, mode: '', spoken: 0 })
  const devices = navigator.mediaDevices
  const get = devices.getUserMedia.bind(devices)
  devices.getUserMedia = async (constraints) => {
    qa.calls.push(constraints)
    if (qa.mode === 'dictate') {
      if (!constraints.audio || constraints.video !== false) throw Error('Audio only')
    } else if (constraints.audio !== false || !constraints.video) throw Error('Video only')
    if (qa.mode === 'deny') throw new DOMException('Test denial', 'NotAllowedError')
    qa.pending++
    try {
      const stream = await get(constraints)
      qa.tracks.push(...stream.getTracks())
      if (qa.mode === 'hold')
        await new Promise((resolve) => {
          qa.release = resolve
        })
      return stream
    } finally {
      qa.pending--
    }
  }
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args)
    if (this.buffer?.getChannelData(0).some((sample) => Math.abs(sample) > 0.005)) qa.spoken += this.buffer.duration
    return result
  }
}

async function test(browser) {
  const context = await browser.newContext({
    viewport: { width: 410, height: 680 },
    serviceWorkers: 'block',
    hasTouch: true
  })
  const violations = []
  const resources = new Set()
  await context.route('**/*', (route) => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin !== url.origin || request.method() !== 'GET' || /^\/(api|config\.json)(\/|$)/.test(pathname)) {
      violations.push(request.method() + ' ' + origin + pathname)
      return route.abort()
    }
    resources.add(pathname)
    return route.continue()
  })
  await context.routeWebSocket('**/*', (socket) => {
    const endpoint = new URL(socket.url())
    if (endpoint.host === url.host && endpoint.pathname === '/')
      socket.connectToServer() // Vite HMR
    else {
      violations.push('Unexpected socket to ' + endpoint.origin)
      void socket.close()
    }
  })
  await context.addInitScript(observeMedia)
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => violations.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) violations.push(response.status() + ' ' + new URL(response.url()).pathname)
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const dialog = page.getByRole('dialog')
  const stage = page.locator('.nw-stage')
  const line = page.locator('.nw-line p')
  const portraits = () => page.locator('.nw-controls button').first().click()
  const open = () => click('Camera')
  const released = async () => {
    await page.waitForFunction(
      () => !window.neuralQA.pending && window.neuralQA.tracks.every((t) => t.readyState === 'ended')
    )
    assert.equal(await page.locator('video').evaluateAll((videos) => videos.some((v) => v.srcObject)), false)
  }
  const preview = async (lens) => {
    await expect(button('Take photo')).toBeEnabled()
    assert.deepEqual(
      await page.evaluate(() => {
        const qa = window.neuralQA
        return [qa.calls.at(-1).video.facingMode.ideal, qa.tracks.filter((t) => t.readyState === 'live').length]
      }),
      [lens, 1]
    )
  }
  const snap = async () => {
    await click('Take photo')
    await expect(page.getByLabel('Snapshot for review')).toBeVisible()
    await released()
    await expect(button('Use as portrait')).toBeDisabled()
  }
  const checkLayout = async () => {
    const overflow = await page.evaluate(() => {
      const host = document.querySelector('dialog[open]') ?? document.querySelector('main')
      const rect = host.getBoundingClientRect()
      return (
        rect.left < -1 ||
        rect.right > innerWidth + 1 ||
        rect.bottom > innerHeight + 1 ||
        host.scrollWidth > host.clientWidth + 1
      )
    })
    assert.equal(overflow, false, 'Controls must fit the viewport')
  }
  async function speak(pocket) {
    const face = stage.locator('canvas')
    if (pocket) {
      await expect(face).toHaveCSS('opacity', '1')
      await expect(stage.getByText('Made with AI')).toBeVisible()
    }
    const before = await face.screenshot()
    const previous = await page.evaluate(() => window.neuralQA.spoken)
    await click(pocket ? 'Play line' : 'Speak line')
    await page.waitForFunction((t) => window.neuralQA.spoken > t + 0.25, previous, { timeout: modelTimeout })
    assert(!(await face.screenshot()).equals(before), 'The portrait should animate during speech')
    await expect(button('Play line')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.nw-line small')).toHaveCount(0)
  }

  try {
    await page.goto(url.origin + '/?mini=neural', { waitUntil: 'domcontentloaded' })
    await expect(stage).toHaveAttribute('aria-label', 'Jane portrait', { timeout: 30_000 })
    await expect(stage.locator('canvas')).toBeVisible()
    for (const [width, height] of [
      [320, 568],
      [667, 375],
      [820, 1180],
      [1280, 800],
      [410, 680]
    ]) {
      await page.setViewportSize({ width, height })
      await checkLayout()
      await expect(button('Camera')).toBeInViewport()
      await expect(button('Speak line')).toBeInViewport()
    }
    assert.deepEqual(await page.evaluate(() => [window.neuralQA.calls.length, window.neuralQA.spoken]), [0, 0])
    assert.equal(
      [...resources].some((p) => /^\/(pocket\/|assets\/(phonon-|cast-))/.test(p)),
      false
    )
    assert.deepEqual(violations, [])

    for (const [head, voice] of Object.entries({ Jack: 'Easton', John: 'Hugh', Sasha: 'Imogen', Jane: 'Everly' })) {
      await portraits()
      await dialog.getByRole('checkbox', { name: /Use neural voices/i }).check()
      await click(head)
      await expect(stage).toHaveAttribute('aria-label', head + ' portrait')
      await page.getByLabel('Line to say').fill('Hello, I am ' + head + '.')
      await speak(false)
      assert(
        [...resources].some((p) => p.endsWith('/' + voice + '.safetensors')),
        'Missing ' + voice
      )
      assert(
        [...resources].some((p) => p.endsWith('/' + head.toLowerCase() + '.face')),
        'Missing ' + head
      )
    }
    assert.equal(await page.evaluate(() => window.neuralQA.calls.length), 0)
    console.log('PASS four Gaussian portraits and local Phonon voices')

    await page.evaluate(() => {
      window.neuralQA.mode = 'deny'
    })
    await open()
    await expect(dialog.getByRole('alert')).toContainText(/denied/i)
    await page.evaluate(() => {
      window.neuralQA.mode = 'hold'
    })
    await click('Retry camera')
    await page.waitForFunction(() => !!window.neuralQA.release)
    await click('Close')
    await page.evaluate(() => {
      window.neuralQA.mode = ''
      window.neuralQA.release()
    })
    await released()
    await open()
    await preview('user')
    await click('Flip')
    await preview('environment')
    await click('Close')
    await released()
    await open()
    await preview('user')
    await snap()
    await checkLayout()
    await page.getByRole('checkbox').check()
    await click('Retake')
    await preview('user')
    await snap()
    await expect(page.getByRole('checkbox')).not.toBeChecked()
    assert.equal(
      [...resources].some((p) => p.startsWith('/pocket/')),
      false
    )
    console.log('PASS layout, permission denial, late grant, lens flip, close, retake, consent and track release')

    await click('Ask about photo')
    await expect(line).toContainText(/woman|girl|female|lady/i, { timeout: modelTimeout })
    const answer = await line.innerText()
    assert.match(answer, /dark|black|brown|teal|blue|green|gray|grey/i)
    assert.match(answer, /hair|shirt|sweater|background|top/i)
    assert([...resources].some((p) => p.includes('vision_encoder_q4f16.onnx_data')))
    await expect(button('Local chat')).toHaveAttribute('aria-pressed', 'true')
    console.log('PASS local camera answer', answer)

    await portraits()
    await click('Load Mara')
    await expect(stage).toHaveAttribute('aria-label', 'Mara portrait', { timeout: modelTimeout })
    assert([...resources].some((p) => /\/mara-\w+\.data$/.test(p)))
    await expect(button('Read aloud')).toHaveAttribute('aria-pressed', 'true')
    await speak(true)
    console.log('PASS Mara rendering, animation and non-silent speech')

    await open()
    await preview('user')
    await snap()
    await page.getByRole('checkbox').check()
    await click('Use as portrait')
    await expect(stage).toHaveAttribute('aria-label', /^My portrait/, { timeout: modelTimeout })
    assert([...resources].some((p) => /\/reader-\w+\.onnx$/.test(p)))
    await speak(true)
    await released()
    assert(await page.evaluate(() => window.neuralQA.calls.every((c) => c.audio === false && c.video)))
    assert.deepEqual(violations, [])
    console.log('PASS photo portrait, animation, speech and private network boundary')
    const count = await page.evaluate(() => window.neuralQA.calls.length)
    await click('Dictate in English')
    assert.equal(await page.evaluate(() => window.neuralQA.calls.length), count)
    await page.evaluate(() => {
      window.neuralQA.mode = 'dictate'
    })
    await click('Load 34 MB and record')
    await expect(button('Finish recording')).toBeVisible({ timeout: modelTimeout })
    // The complete spoken sentence from neural-jane.json lasts about four seconds.
    await page.waitForTimeout(5000)
    await click('Finish recording')
    await expect(page.getByLabel('Line to say')).toHaveValue(/designer|tomorrow|where should we begin/i, {
      timeout: 25_000
    })
    assert.equal(await page.evaluate(() => window.neuralQA.calls.length), count + 1)
    await released()
    await expect(button('Play line')).toBeVisible()
    assert.deepEqual(violations, [])
    console.log('PASS opt-in local speech recognition and editable draft')
  } catch (error) {
    console.error(
      'Window status',
      await page
        .locator('.nw-line')
        .textContent({ timeout: 1500 })
        .catch(() => ''),
      violations
    )
    throw error
  }
}

const folder = await mkdtemp(join(tmpdir(), 'neural-window-'))
const file = join(folder, 'mara.y4m')
const microphone = join(folder, 'jane.wav')
try {
  execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-i', spoken, '-ar', '48000', '-ac', '1', microphone])
  execFileSync('ffmpeg', [
    '-nostdin',
    '-loglevel',
    'error',
    '-loop',
    '1',
    '-framerate',
    '8',
    '-i',
    sample,
    '-t',
    '1',
    '-vf',
    'scale=640:640',
    '-pix_fmt',
    'yuv420p',
    file
  ])
  const browser = await chromium.launch({
    executablePath: values['executable-path'],
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-video-capture=' + file,
      '--use-file-for-fake-audio-capture=' + microphone,
      '--autoplay-policy=no-user-gesture-required',
      '--enable-unsafe-webgpu',
      ...(process.platform === 'linux'
        ? ['--enable-features=Vulkan', '--use-angle=vulkan', '--disable-vulkan-surface', '--ignore-gpu-blocklist']
        : [])
    ]
  })
  try {
    await test(browser)
  } finally {
    await browser.close()
  }
} finally {
  await rm(folder, { recursive: true, force: true })
}
