// Opt-in acceptance test. Uses the bundled Jane recording as a microphone.
// Requires a running private gateway and ffmpeg. Never opens real devices.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

function unpackPortrait(payload) {
  const end = payload.indexOf(10)
  assert(end > 0 && end < 128)
  const image = payload.subarray(end + 1)
  assert.equal(image.readUInt16BE(), 0xffd8)
  return { event: 'portrait', ...JSON.parse(payload.subarray(0, end)), jpeg: image.toString('base64') }
}

function checkMouth({ visemes, vtimes, vdurations }, durationMs) {
  assert(
    visemes.some((shape) => shape !== 'sil'),
    'No spoken mouth shapes'
  )
  assert.equal(vtimes.length, visemes.length)
  assert.equal(vdurations.length, visemes.length)
  for (const [i, shape] of visemes.entries()) {
    assert.match(shape, /^(sil|PP|FF|TH|DD|kk|CH|SS|nn|RR|aa|E|I|O|U)$/)
    assert(Number.isFinite(vtimes[i]) && vtimes[i] >= 0)
    if (i) assert(vtimes[i] >= vtimes[i - 1] + vdurations[i - 1] - 0.001)
    assert(vdurations[i] > 0 && vtimes[i] + vdurations[i] <= durationMs + 1)
  }
}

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
  let sent, first, onset, heard, pictures, tagged, confirmed, previews
  const pauses = []
  page.on('websocket', (ws) => {
    assert.equal(ws.url(), url.origin.replace(/^http/, 'ws') + '/session')
    let actor, turn, end, previous, until
    ws.on('framesent', ({ payload }) => {
      const packet = typeof payload === 'string' ? JSON.parse(payload) : null
      if (packet?.op === 'boot') actor = packet.name
      if (packet?.op === 'preview') previews++
      if (packet?.op === 'confirm') confirmed = true
      if (!packet || packet.op === 'ask' || packet.op === 'confirm') sent = Date.now()
    })
    ws.on('framereceived', ({ payload }) => {
      const p = Buffer.isBuffer(payload) ? unpackPortrait(payload) : JSON.parse(payload)
      if (p.event === 'ready') {
        turn = p.id
        end = 0
        previous = -1
        until = undefined
      }
      if (p.event === 'portrait') {
        pictures.add(p.jpeg.slice(-1024))
        if (p.id !== undefined || p.sample !== undefined) {
          assert.equal(p.id, turn)
          assert(Number.isSafeInteger(p.sample) && p.sample > previous, 'Portrait clock moved backwards')
          assert(p.sample >= 0 && p.sample < end, 'Portrait outside the queued speech')
          previous = p.sample
          tagged++
        }
      }
      if (p.event === 'heard') heard = p.text
      if (p.event === 'speech') {
        const received = Date.now()
        if (first === undefined) {
          first = received - sent
          const audio = Buffer.from(p.pcm, 'base64')
          let i = 0
          while (i < audio.length && Math.abs(audio.readInt16LE(i)) <= 160) i += 2
          assert(i < audio.length, 'First phrase was silent')
          onset = first + Math.round(i / 48)
        }
        if (until && p.seq > 0) pauses.push(Math.round(received - until))
        assert.equal(p.id, turn)
        assert.equal(p.rate, 24000)
        assert.equal(p.offset, end)
        const start = p.offset
        end += Buffer.byteLength(p.pcm, 'base64') / 2
        const duration = ((end - start) * 1000) / p.rate
        if (actor !== 'mara' || p.timings?.visemes?.length) checkMouth(p.timings, duration)
        until = Math.max(received, until ?? 0) + duration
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
    confirmed = false
    previews = 0
    tagged = 0
    first = onset = heard = sent = undefined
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
    if (actor === 'jane') {
      assert.match(heard, /designer/i)
      assert.match(heard, /begin/i)
      assert(confirmed && previews > 0 && previews <= 3, 'Expected recognition during hands-free pause')
    }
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
    assert(tagged > 2, actor + ' did not stream enough timed portraits')
    console.log(actor, {
      ready,
      firstSpeechPacketMs: first,
      estimatedSpeechOnsetMs: onset,
      distinctPictures: pictures.size,
      tagged,
    })
    if (actor === 'jane') {
      await wait('Listening')
      console.log('Reply packet arrival relative to previous end (ms)', pauses)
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
