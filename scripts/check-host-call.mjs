// Opt-in acceptance test. Uses the bundled Jane recording as a microphone.
// Requires a running private gateway and ffmpeg. Never opens real devices.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const url = new URL(process.argv[2])
assert.equal(url.origin, process.argv[2])
assert(
  (url.protocol === 'https:' && url.hostname.endsWith('.ts.net')) ||
    (url.protocol === 'http:' && url.hostname === '127.0.0.1')
)
const tmp = mkdtempSync(join(tmpdir(), 'host-call-'))
const mic = join(tmp, 'mic.wav')
const voice = fileURLToPath(new URL('../assets/voices/jane/4e04b031.mp3', import.meta.url))
let browser
try {
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    voice,
    '-af',
    'adelay=450:all=1,apad=pad_dur=30',
    '-ar',
    '48000',
    '-ac',
    '1',
    mic,
  ])
  browser = await chromium.launch({
    args: [
      '--disable-webgl',
      '--disable-features=WebGPU',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-audio-capture=' + mic,
    ],
  })
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  })
  const errors = []
  await page.route('**/*', (route) => {
    const req = route.request(),
      asset = new URL(req.url())
    if (
      asset.origin === url.origin &&
      req.method() === 'GET' &&
      !/^\/(pocket|assets\/(cast-|phonon-|voices))/.test(asset.pathname) &&
      !/\.(onnx|wasm|splat|face|bin)$/.test(asset.pathname)
    )
      return route.continue()
    errors.push(asset.pathname)
    return route.abort()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 120))
  })
  let sent, first, heard, pictures, until
  const pauses = []
  page.on('websocket', (ws) => {
    assert.equal(ws.url(), url.origin.replace(/^http/, 'ws') + '/session')
    ws.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string' || JSON.parse(payload).op === 'ask') sent = Date.now()
    })
    ws.on('framereceived', ({ payload }) => {
      const p = JSON.parse(payload)
      if (p.event === 'portrait') pictures.add(p.jpeg.slice(-1024))
      if (p.event === 'heard') heard = p.text
      if (p.event === 'speech') {
        if (!first) first = Date.now() - sent
        if (until && p.seq > 0) pauses.push(Math.round(Date.now() - until))
        until = Date.now() + Buffer.byteLength(p.pcm, 'base64') / 48
      }
      if (p.event === 'failure') console.error(p.code)
    })
  })
  await page.addInitScript(() => {
    const record = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.micTracks = []
    navigator.mediaDevices.getUserMedia = async (options) => {
      const stream = await record(options)
      window.micTracks.push(...stream.getTracks())
      return stream
    }
    window.seconds = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.getChannelData(0).some((x) => Math.abs(x) > 0.005))
        window.seconds += this.buffer.duration
      return start.apply(this, args)
    }
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const wait = async (phase) => {
    await page
      .locator('.phone-call[data-phase="' + phase + '"],.phone-call[data-phase="Offline"]')
      .first()
      .waitFor({ timeout: 35000 })
    assert.equal(
      await page.locator('.phone-call').getAttribute('data-phase'),
      phase,
      await page.locator('.pc-line').textContent()
    )
  }
  for (const actor of ['jane', 'mara', 'john', 'sasha', 'jack']) {
    pictures = new Set()
    first = heard = sent = undefined
    const began = Date.now()
    await page.goto(url.origin + '/call?presenter=' + actor)
    await wait('Ready')
    const ready = Date.now() - began
    assert(await page.evaluate(() => isSecureContext && document.documentElement.scrollWidth <= 390))
    if (actor === 'jane') await button('Hands free').click()
    else {
      await page.getByRole('textbox').fill('What is two plus three? Say one sentence.')
      await button('Send message').click()
    }
    await wait('Speaking')
    if (actor === 'jane') assert.match(heard, /designer/i)
    await page.waitForTimeout(580)
    assert(
      await page.evaluate(
        () =>
          window.seconds > 0 &&
          document
            .querySelector('canvas')
            .getContext('2d')
            .getImageData(0, 0, 384, 384)
            .data.some((n) => n > 0)
      )
    )
    if (process.env.CALL_PROOF)
      await page.screenshot({ path: join(process.env.CALL_PROOF, actor + '-call.png') })
    assert(pictures.size > 2)
    console.log(actor, { ready, firstSpeechPacketMs: first, distinctPictures: pictures.size })
    if (actor === 'jane') {
      await wait('Listening')
      console.log('Reply packet gap after each phrase (ms)', pauses)
      await button('Stop hands free').click()
      await wait('Ready')
      await page.getByRole('textbox').fill('What was I asking about?')
      await button('Send message').click()
      await wait('Speaking')
    }
    if (await button('Stop reply').isVisible()) await button('Stop reply').click()
    await wait('Ready')
    await button('End call').click()
    await wait('Offline')
    if (actor === 'jack') {
      await button('Reconnect').click()
      await wait('Ready')
      await button('Ask once').click()
      await wait('Listening')
      await page.waitForTimeout(3700)
      await button('Send').click()
      await wait('Speaking')
      assert.match(heard, /designer/i)
      await button('End call').click()
      await wait('Offline')
    }
    assert(await page.evaluate(() => window.micTracks.every((track) => track.readyState === 'ended')))
    assert.deepEqual(errors, [])
  }
} finally {
  await browser?.close()
  rmSync(tmp, { recursive: true, force: true })
}
