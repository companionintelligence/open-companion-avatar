// Real host and call UI, with the microphone replaced by the bundled question.
// The Web Audio schedule is measurable in CI. Actual speaker latency is not.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

// Record only sample metadata. A rendered frame can precede the audio packet
// establishing its phrase's 24 kHz origin, so match both streams at turn end.
export function measurePictures() {
  const audio = []
  const pictures = []
  function receive(p) {
    if (!p.id) return
    if (p.event === 'portrait') pictures.push({ id: p.id, sample: p.sample, flash: p.source === 'flash' })
    if (p.event === 'speech') {
      assert.equal(p.rate, 24000)
      audio.push({ id: p.id, seq: p.seq, offset: p.offset, samples: Buffer.byteLength(p.pcm, 'base64') / 2 })
    }
  }
  function report(id, starts, onset) {
    const frames = pictures.filter((p) => p.id === id)
    const flash = frames.filter((p) => p.flash).length
    const phrases = audio
      .filter((p) => p.id === id)
      .map(({ seq, offset, samples }) => ({
        seq,
        offset,
        samples,
        expected: Math.ceil(samples / 960),
        flash: 0,
        pocket: 0,
        exact: 0,
      }))
    const grid = {
      expected: phrases.reduce((n, phrase) => n + phrase.expected, 0),
      exact: 0,
      offGrid: 0,
      outside: 0,
      maxErrorSamples: 0,
      steps: 0,
      steps960: 0,
      phrases,
    }
    let firstFlashSample = null
    let firstFlashMs = null
    const previous = new Map()
    for (const { sample, flash } of frames) {
      const phrase =
        Number.isSafeInteger(sample) &&
        phrases.find((p) => sample >= p.offset && sample < p.offset + p.samples)
      if (!phrase) {
        if (flash) grid.outside++
        continue
      }
      if (!flash) {
        phrase.pocket++
        continue
      }
      phrase.flash++
      const local = sample - phrase.offset
      // Only compare against actual positions in this clip. The last 40 ms
      // block can be partial, and the next clip restarts at local sample 0.
      const nearest = Math.min(Math.round(local / 960), phrase.expected - 1) * 960
      const error = Math.abs(local - nearest)
      if (error) {
        grid.offGrid++
        grid.maxErrorSamples = Math.max(grid.maxErrorSamples, error)
      } else {
        grid.exact++
        phrase.exact++
      }
      if (previous.has(phrase.seq)) {
        grid.steps++
        if (local - previous.get(phrase.seq) === 960) grid.steps960++
      }
      previous.set(phrase.seq, local)
      if (firstFlashSample === null) {
        firstFlashSample = sample
        // Signed distance from the first audible output sample on the
        // scheduled Web Audio timeline, not the JPEG's network arrival.
        firstFlashMs = Math.round(starts[phrase.seq] + local / 24 - onset)
      }
    }
    return {
      frames: frames.length,
      flash,
      pocket: frames.length - flash,
      firstFlashSample,
      firstFlashMs,
      flashGrid: grid,
    }
  }
  function paint(id, starts, drawn) {
    const errors = []
    for (const frame of drawn) {
      if (frame.id !== id) continue
      const phrase = audio.find(
        (p) => p.id === id && p.offset <= frame.sample && frame.sample < p.offset + p.samples
      )
      assert(phrase && Number.isFinite(starts[phrase.seq]), 'No matching Web Audio phrase')
      const scheduled = starts[phrase.seq] + (frame.sample - phrase.offset) / 24000
      errors.push(Math.round(Math.abs(frame.at - scheduled) * 1000))
    }
    const count = errors.length
    assert(count > 0, 'No timestamped canvas draws')
    errors.sort((a, b) => a - b)
    return {
      count,
      medianMs: (errors[Math.floor((count - 1) / 2)] + errors[Math.floor(count / 2)]) / 2,
      p95Ms: errors[Math.ceil(count * 0.95) - 1],
      maxMs: errors.at(-1),
    }
  }
  return { receive, report, paint }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await run()

// Optional instrumentation inside the test tab. Carry the binary portrait
// header through Blob and bitmap decode to the canvas, without copying JPEGs.
// Use the output device timestamp, independent of the app's display clock.
function observePaint() {
  const metadata = new WeakMap()
  let speaker
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (at, ...args) {
    if (this.buffer?.sampleRate === 24000 && window.measurements?.end) {
      speaker = this.context
      window.measurements.scheduled.push(at)
    }
    return start.call(this, at, ...args)
  }
  window.Blob = new Proxy(Blob, {
    construct(target, args, receiver) {
      const blob = Reflect.construct(target, args, receiver)
      const jpeg = args[0]?.[0]
      if (
        blob.type === 'image/jpeg' &&
        jpeg instanceof Uint8Array &&
        jpeg.byteOffset > 1 &&
        jpeg.byteOffset <= 128
      ) {
        const header = new Uint8Array(jpeg.buffer, 0, jpeg.byteOffset - 1)
        const frame = JSON.parse(new TextDecoder().decode(header))
        if (frame.id && Number.isSafeInteger(frame.sample)) metadata.set(blob, frame)
      }
      return blob
    },
  })
  const decode = window.createImageBitmap.bind(window)
  window.createImageBitmap = async (blob, ...args) => {
    const image = await decode(blob, ...args)
    if (metadata.has(blob)) metadata.set(image, metadata.get(blob))
    return image
  }
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
    const result = draw.call(this, image, ...args)
    const frame = metadata.get(image)
    if (frame && speaker) {
      const stamp = speaker.getOutputTimestamp()
      const age = (performance.now() - stamp.performanceTime) / 1000
      if (stamp.performanceTime > 0 && age >= -0.1 && age < 0.2)
        window.measurements.drawn.push({ id: frame.id, sample: frame.sample, at: stamp.contextTime + age })
    }
    return result
  }
}

async function run() {
  const paint = process.argv.includes('--paint')
  const delayFlag = process.argv.find((arg) => arg.startsWith('--delay-ms='))
  const oneWay = delayFlag ? Number(delayFlag.slice('--delay-ms='.length)) : 0
  assert(Number.isInteger(oneWay) && oneWay >= 0 && oneWay <= 1000, 'Expected 0–1000 ms per direction')
  const origin = process.argv[2]
  const url = new URL(origin)
  assert.equal(url.origin, origin)
  assert(
    (url.protocol === 'https:' && url.hostname.endsWith('.ts.net')) ||
      (url.protocol === 'http:' && url.hostname === '127.0.0.1')
  )
  const actors = process.argv.includes('--cast') ? ['jane', 'jack', 'john', 'sasha', 'mara'] : ['mara']
  const conversation = process.argv.includes('--conversation')
  const runs = Number(process.argv.slice(3).find((x) => !x.startsWith('--')) ?? (conversation ? 1 : 5))
  assert(Number.isInteger(runs) && runs > 0 && runs <= 30)
  const questions = [
    ['4e04b031', /designer.*begin/i],
    ['59679ba3', /sketch.*colors?/i],
    ['b9408672', /orange sky/i],
    ['5b163b97', /click/i],
    ['a3d803f3', /opening night/i],
  ].slice(0, conversation ? 5 : 1)
  const results = []
  const clip = questions.map(([id]) =>
    readFileSync(new URL('../assets/voices/jane/' + id + '.mp3', import.meta.url)).toString('base64')
  )
  const browser = await chromium.launch({
    args: [
      '--disable-webgl',
      '--disable-features=WebGPU',
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-device-for-media-stream',
    ],
  })
  try {
    for (let i = 0; i < runs * actors.length; i++) {
      const actor = actors[i % actors.length]
      const flash = actor === 'mara' && process.argv.includes('--flash')
      if (i && i % actors.length === 0) await delay(8000)
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        serviceWorkers: 'block',
      })
      if (paint) await page.addInitScript(observePaint)
      // Apply extra delay to both directions, including preview PCM, endpoint
      // hints and every JPEG. Keep the microphone and output clocks untouched.
      await page.addInitScript(({ clip, ms }) => {
        if (ms) {
          const proto = WebSocket.prototype
          const send = proto.send
          const inbound = Object.getOwnPropertyDescriptor(proto, 'onmessage')
          Object.defineProperty(proto, 'onmessage', {
            ...inbound,
            set(handle) {
              inbound.set.call(this, handle && ((event) => setTimeout(() => {
                if (this.readyState === WebSocket.OPEN) handle.call(this, event)
              }, ms)))
            },
          })
          proto.send = function (data) {
            const copy = typeof data === 'string' ? data : structuredClone(data)
            setTimeout(() => {
              if (this.readyState === WebSocket.OPEN) send.call(this, copy)
            }, ms)
          }
        }
        const now = () => performance.now()
        const marks = (window.measurements = { previews: 0 })
        const send = WebSocket.prototype.send
        WebSocket.prototype.send = function (data) {
          if (typeof data === 'string') {
            const { op } = JSON.parse(data)
            if (op === 'preview') marks.previews++
            if (op === 'confirm') marks.confirm = now()
          }
          return send.call(this, data)
        }
        const start = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function (at, ...args) {
          const samples = this.buffer?.getChannelData(0)
          const onset = samples?.findIndex((x) => Math.abs(x) > 160 / 32768)
          if (this.buffer?.sampleRate === 24000 && marks.end) {
            const scheduled = now() + Math.max(0, at - this.context.currentTime) * 1000
            marks.starts.push(scheduled)
            if (onset >= 0) marks.onset ??= scheduled + onset / 24
          }
          return start.call(this, at, ...args)
        }
        navigator.mediaDevices.getUserMedia = async () => {
          const ctx = new AudioContext({ sampleRate: 48000 })
          await ctx.resume()
          const dest = ctx.createMediaStreamDestination()
          const sounds = await Promise.all(
            clip.map((c) => ctx.decodeAudioData(Uint8Array.from(atob(c), (x) => x.charCodeAt(0)).buffer))
          )
          window.ask = (i) => {
            const sound = sounds[i]
            Object.assign(marks, {
              previews: 0,
              confirm: null,
              onset: null,
              starts: [],
              scheduled: [],
              drawn: [],
            })
            const source = ctx.createBufferSource()
            source.buffer = sound
            source.connect(dest)
            const last = sound.getChannelData(0).findLastIndex((x) => Math.abs(x) > 0.01)
            marks.end = now() + 200 + last / 48
            source.start(ctx.currentTime + 0.2)
          }
          return dest.stream
        }
      }, { clip, ms: oneWay })
      let heard, pictures
      page.on('websocket', (ws) => {
        assert.equal(ws.url(), origin.replace(/^http/, 'ws') + '/session')
        ws.on('framereceived', ({ payload }) => {
          const p = Buffer.isBuffer(payload)
            ? { event: 'portrait', ...JSON.parse(payload.subarray(0, payload.indexOf(10))) }
            : JSON.parse(payload)
          if (p.event === 'heard') heard = p
          pictures?.receive(p)
        })
      })
      const wait = (phase) =>
        page.locator('.phone-call[data-phase="' + phase + '"]').waitFor({ timeout: 30000 })
      await page.goto(origin + '/call?presenter=' + actor + (flash ? '&renderer=flash' : ''))
      await wait('Ready')
      const ready = Math.round(await page.evaluate(() => performance.now()))
      await page.getByRole('button', { name: 'Hands free', exact: true }).click()
      await wait('Listening')
      for (let idx = 0; idx < clip.length; idx++) {
        pictures = measurePictures()
        heard = undefined
        await page.evaluate((i) => window.ask(i), idx)
        await wait('Speaking')
        await page.waitForTimeout(380)
        await wait('Listening')
        const { previews, confirm, end, onset, starts, scheduled, drawn } = await page.evaluate(
          () => window.measurements
        )
        assert.match(heard?.text, questions[idx][1])
        assert(confirm > end && onset > confirm)
        const { frames, flash: sources, ...timing } = pictures.report(heard.id, starts, onset)
        assert(frames > 2)
        if (flash) assert(sources > 2, 'FlashHead did not contribute enough frames')
        results.push(Math.round(onset - end))
        console.log(
          JSON.stringify({
            actor,
            ...(oneWay && { addedDelayMsEachWay: oneWay }),
            turn: idx + 1,
            ready,
            frames,
            flash: sources,
            ...(flash && timing),
            ...(paint && { paint: pictures.paint(heard.id, scheduled, drawn) }),
            previews,
            confirm: Math.round(confirm - end),
            afterConfirm: Math.round(onset - confirm),
            total: Math.round(onset - end),
          })
        )
        if (idx + 1 < clip.length) await page.waitForTimeout(330)
      }
      await page.getByRole('button', { name: 'End call' }).click()
      await page.close()
    }
    results.sort((a, b) => a - b)
    const n = results.length
    console.log(
      JSON.stringify({
        n,
        ...(oneWay && { addedDelayMsEachWay: oneWay }),
        median: (results[Math.floor((n - 1) / 2)] + results[Math.floor(n / 2)]) / 2,
        p95: results[Math.ceil(0.95 * n) - 1],
        max: results.at(-1),
        under500: results.filter((ms) => ms < 500).length,
        under600: results.filter((ms) => ms < 600).length,
        under800: results.filter((ms) => ms < 800).length,
      })
    )
  } finally {
    await browser.close()
  }
}
