/** Usage: node benchmark.mjs approved-motion.mp4 /new/results [H264 JPEG VP8] */
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { summarize } from './loopback.mjs'

async function sample({ format, prime }) {
  const { openLocalLink, readStamp, stamp } = window.bench
  const frames = window.frameset
  const make = () => {
    const c = document.createElement('canvas')
    c.width = c.height = 448
    return c
  }
  const source = make(),
    target = make()
  const src = source.getContext('2d'),
    dest = target.getContext('2d', { willReadFrequently: true })
  const start = performance.now()
  const link = await openLocalLink(source, format)
  const connectMs = Math.round(performance.now() - start)
  const { video, tx, rx, sink, channel } = link
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  document.body.replaceChildren(video, target)
  let ended = false,
    presented = 0,
    submitted = 0,
    bytes = 0
  const samples = [],
    times = new Map(),
    errors = [],
    quality = []
  let echo = 0
  function consume(image) {
    dest.drawImage(image, 0, 0, 448, 448)
    const index = readStamp(dest)
    const received = performance.now()
    if (index === 255 && prime) {
      echo++
      return
    }
    if (!index && !samples.length) return // Unstamped negotiation black.
    samples.push({ index, sent: times.get(index), received })
    if (index && times.has(index)) {
      presented = Math.max(presented, index)
      if (index % 10 === 0) quality.push({ index, rgb: dest.getImageData(80, 80, 288, 288).data })
    }
  }
  try {
    if (channel) {
      sink.onmessage = async ({ data }) => {
        try {
          const frame = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }))
          requestAnimationFrame(() => {
            if (!ended) consume(frame)
            frame.close()
          })
        } catch {
          errors.push('JPEG decode')
        }
      }
    } else {
      const tick = () => {
        if (ended) return
        consume(video)
        video.requestVideoFrameCallback(tick)
      }
      video.requestVideoFrameCallback(tick)
      video.play().catch(() => {})
    }
    // Prime the encoder, jitter buffer and video element only with synthetic
    // color plates. No source picture is submitted before the measurement.
    let primerBytes = 0,
      primerPictures = 0
    const setup = performance.now()
    if (prime) {
      for (let n = 0; n < 40 && echo < 2; n++) {
        src.fillStyle = n % 2 === 0 ? '#1a3942' : '#307989'
        src.fillRect(0, 0, 448, 448)
        stamp(src, 255)
        if (channel) {
          const jpeg = await new Promise((resolve) => source.toBlob(resolve, 'image/jpeg', 0.87))
          channel.send(await jpeg.arrayBuffer())
          primerBytes += jpeg.size
          primerPictures++
        } else link.capture()
        await wait(40)
      }
      if (echo < 2) throw Error('Priming pictures failed to arrive')
    }
    const t0 = performance.now()
    for (let i = 1; i <= frames.length; i++) {
      const delay = t0 + (i - 1) * 40 - performance.now()
      if (delay > 0) await wait(delay)
      src.drawImage(frames[i - 1], 0, 0)
      stamp(src, i)
      times.set(i, performance.now())
      if (channel) {
        source.toBlob(
          async (blob) => {
            if (!blob || ended) return errors.push('JPEG encode')
            try {
              const buffer = await blob.arrayBuffer()
              channel.send(buffer)
              bytes += buffer.byteLength
              submitted++
            } catch {
              errors.push('JPEG send')
            }
          },
          'image/jpeg',
          0.87,
        )
      } else link.capture()
    }
    for (let n = 0; n < 100 && presented !== frames.length; n++) await wait(20)
    await wait(150)
    ended = true
    const sourceMs = [...times.values()].at(-1) - t0
    const report = async (peer, type) => {
      const stats = await peer.getStats()
      const row = Array.from(stats.values()).find((x) => x.type === type && x.kind === 'video')
      return { ...row, mime: stats.get(row?.codecId)?.mimeType }
    }
    const out = await report(tx, 'outbound-rtp'),
      inside = await report(rx, 'inbound-rtp')
    if (errors.length) throw Error('Transport errors: ' + errors.join(', '))
    if (!channel && out.mime !== 'video/' + format) throw Error('Unexpected negotiated video codec')
    const scores = []
    for (const { index, rgb } of quality) {
      dest.drawImage(frames[index - 1], 0, 0)
      const ref = dest.getImageData(80, 80, 288, 288).data
      let err = 0
      for (let i = 0; i < rgb.length; i++) if (i % 4 !== 3) err += (ref[i] - rgb[i]) ** 2
      scores.push(10 * Math.log10(255 ** 2 / Math.max(err / (288 * 288 * 3), 1e-10)))
    }
    return {
      format,
      primeMs: Math.round(t0 - setup),
      connectMs,
      firstVerifiedMs: Math.round(samples.find((x) => times.has(x.index))?.received - start),
      width: inside.frameWidth ?? 448,
      height: inside.frameHeight ?? 448,
      sourceMs: Math.round(sourceMs),
      samples,
      frames: frames.length,
      payloadBytes: channel ? bytes + primerBytes : out.bytesSent,
      encoded: channel ? submitted + primerPictures : out.framesEncoded,
      decoded: inside.framesDecoded,
      droppedByDecoder: inside.framesDropped,
      encoder: out.encoderImplementation,
      decoder: inside.decoderImplementation,
      efficientDecode: inside.powerEfficientDecoder,
      efficientEncode: out.powerEfficientEncoder,
      sampledPsnrDb: scores.length
        ? +(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2)
        : null,
      psnrSamples: scores.length,
    }
  } finally {
    ended = true
    link.close()
    document.body.replaceChildren()
  }
}

const [movie, folder, ...requested] = process.argv.slice(2)
if (!movie || !folder) throw Error('Expected an approved motion clip and a new results directory')
const prime = process.env.RTC_PRIME === '1'
const formats = requested.length ? requested : ['JPEG', 'H264', 'VP8']
if (!formats.every((x) => ['JPEG', 'H264', 'VP8'].includes(x))) throw Error('Invalid codec')
process.umask(0o077)
mkdirSync(folder, { mode: 0o700 })
const tmp = mkdtempSync(join(tmpdir(), 'presenter-rtc-'))
let browser
try {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-nostdin',
    '-protocol_whitelist',
    'file',
    '-f',
    'mov',
    '-i',
    resolve(movie),
    '-an',
    '-vf',
    'fps=25,scale=448:448:flags=lanczos',
    '-frames:v',
    '125',
    '-threads',
    '2',
    '-compression_level',
    '2',
    join(tmp, '%03d.png'),
  ])
  const files = readdirSync(tmp)
    .filter((x) => x.endsWith('.png'))
    .sort()
  if (files.length < 25) throw Error('Supply at least one second of motion')
  browser = await chromium.launch({
    args: [
      '--disable-background-networking',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
      '--enable-gpu',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
    ],
  })
  const page = await browser.newPage({
    viewport: { width: 1060, height: 650 },
    serviceWorkers: 'block',
  })
  await page.route('**/*', (route) => route.abort())
  await page.evaluate(
    async (moduleCode) => {
      window.bench = await import('data:text/javascript;base64,' + moduleCode)
      window.frameset = []
    },
    readFileSync(new URL('./loopback.mjs', import.meta.url)).toString('base64'),
  )
  for (let n = 0; n < files.length; n += 8) {
    await page.evaluate(
      async (chunk) => {
        const frames = await Promise.all(
          chunk.map((x) =>
            createImageBitmap(
              new Blob([Uint8Array.from(atob(x), (c) => c.charCodeAt(0))], { type: 'image/png' }),
            ),
          ),
        )
        window.frameset.push(...frames)
      },
      files.slice(n, n + 8).map((name) => readFileSync(join(tmp, name)).toString('base64')),
    )
  }
  const results = []
  for (const format of formats) {
    const { samples, frames, ...stats } = await page.evaluate(sample, { format, prime })
    const row = { ...stats, ...summarize(frames, samples) }
    console.log(JSON.stringify(row))
    results.push(row)
    const metadata = {
      engine: browser.version(),
      prime,
      fps: 25,
      counters: 'payload and codec counts include any priming',
      ms: 'source submission through receiver stamp readback; firstVerifiedMs includes handshake and priming',
      results,
    }
    writeFileSync(join(folder, 'results.json'), JSON.stringify(metadata, null, 2) + '\n')
    writeFileSync(join(folder, results.length + '-' + format + '.json'), JSON.stringify(samples) + '\n')
  }
} finally {
  await browser?.close()
  rmSync(tmp, { recursive: true, force: true })
}
