// Offline renderer trace -> real Chromium H.264 -> visible portrait canvas.
// Endpoints use local ICE only. A deterministic delay model precedes capture.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [dir, timings, out] = process.argv.slice(2)
if (!dir || !timings || !out)
  throw Error('Provide approved frames directory, trace JSON and a fresh output directory')
const releases = JSON.parse(readFileSync(timings, 'utf8'))
if (
  !Array.isArray(releases) ||
  releases.length < 120 ||
  releases.length > 250 ||
  releases.some((x, i) => !Number.isFinite(x) || x < 0 || x > 15000 || (i && x < releases[i - 1]))
)
  throw Error('Expected 120–250 monotonic release times in ms')
process.umask(0o077)
mkdirSync(out, { mode: 0o700 })

async function measure({ releases, fault }) {
  const { openLocalLink } = window.rtc
  const { attachPortrait, writePortrait, nextCaptureAt } = window.remote
  const make = (width, height) => Object.assign(document.createElement('canvas'), { width, height })
  const input = make(448, 480),
    output = make(448, 448)
  const src = input.getContext('2d')
  const ac = new AudioContext({
    sampleRate: 48000,
    latencyHint: 'interactive',
  })
  await ac.resume()
  const at = performance.now()
  const link = await openLocalLink(input, 'H264', 2500000, 60)
  const connectMs = performance.now() - at
  const { video } = link
  // Only the output canvas is visible. Priming plates stay off-screen.
  document.body.replaceChildren(output)
  const wait = (ms) => new Promise((res) => setTimeout(res, ms))
  const events = [],
    sent = [],
    received = [],
    drawn = [],
    late = [],
    lost = []
  const tag = 23
  let t0,
    raf,
    state = 'local',
    callbackCount = 0
  const now = () => Math.round((ac.currentTime - t0) * 1000)
  const layer = attachPortrait(video, output, tag, (meta, accepted) => {
    if (meta.index !== undefined && t0 !== undefined) received.push({ index: meta.index, t: now(), accepted })
  })
  try {
    for (let i = 0; i < 60 && !layer.ready && !layer.closed; i++) {
      writePortrait(src, tag, i)
      link.capture()
      await wait(40)
    }
    if (!layer.ready || !output.hidden) throw Error('Missing hidden preflight')
    const setupMs = performance.now() - at
    // The silent source advances the browser's real speech clock. Nothing in
    // the test reads or sends audio clips, credentials or visitor questions.
    const audio = ac.createBufferSource()
    audio.buffer = ac.createBuffer(1, (releases.length + 10) * 1920, 48000)
    audio.connect(ac.destination)
    t0 = ac.currentTime
    audio.start(t0)
    const tick = () => {
      const t = now()
      const index = layer.tick(t)
      const mode = output.hidden ? 'local' : 'remote'
      if (state !== mode) events.push({ t, mode })
      state = mode
      if (index !== null) drawn.push({ t, index, lag: t - 40 * index })
      callbackCount++
      raf = requestAnimationFrame(tick)
    }
    tick()
    for (let i = 0; i < releases.length; i++) {
      const pts = i * 40
      // Reproduce warm generation bursts. Pace pictures toward their source
      // PTS instead of playing the late opening at the start of an answer.
      if (fault && i >= 72 && i < 82) {
        lost.push(i)
        continue
      }
      const delay = 20 + ((i * 37) % 25)
      const sendAt = nextCaptureAt(i, releases[i] + delay, sent.at(-1)?.t ?? null)
      if (sendAt === null) {
        late.push(i)
        continue
      }
      const pause = sendAt - now()
      if (pause > 0) await wait(pause)
      if (now() > pts - 36) {
        late.push(i)
        continue
      }
      writePortrait(src, tag, i, window.images[i])
      link.capture()
      sent.push({ index: i, t: now() })
    }
    await wait(Math.max(0, 40 * releases.length - now()))
    cancelAnimationFrame(raf)
    layer.close()
    if (!output.hidden) throw Error('Last face remained after interruption')
    const report = await link.rx.getStats()
    const inbound = Array.from(report.values()).find((x) => x.type === 'inbound-rtp' && x.kind === 'video')
    const codec = report.get(inbound?.codecId)?.mimeType
    if (codec !== 'video/H264') throw Error('Wrong codec')
    const uniq = new Set(received.map((e) => e.index))
    const percentiles = (arr) => {
      const sorted = arr.sort((a, b) => a - b)
      return [0.5, 0.95, 1].map((p) => sorted[Math.ceil(p * arr.length) - 1] ?? null)
    }
    const restored =
      events.some((e) => e.mode === 'local' && e.t >= 72 * 40 && e.t <= 82 * 40) &&
      events.some((e) => e.mode === 'remote' && e.t >= 82 * 40)
    const live = new Set(drawn.map((e) => e.index))
    const missed = releases
      .map((_, i) => i)
      .filter((i) => i > drawn[0]?.index && !lost.includes(i) && !live.has(i))
    const valid =
      drawn.length > releases.length / 2 &&
      drawn.every((e, i) => e.lag >= 0 && e.lag < 80 && (!i || e.index > drawn[i - 1].index)) &&
      (!fault || restored)
    return {
      stats: {
        codec,
        connectMs,
        setupMs,
        fromAudioStartMs: drawn[0]?.t ?? null,
        received: uniq.size,
        source: releases.length,
        submitted: sent.length,
        displayed: drawn.length,
        preCaptureExpired: late.length,
        firstIndex: drawn[0]?.index ?? null,
        missedAfterJoin: missed,
        simulatedLoss: lost.length,
        transitions: events.length,
        callbackCount,
        restored: fault ? restored : null,
        valid,
        lagMs: percentiles(drawn.map((e) => e.lag)),
        width: inbound.frameWidth,
        height: inbound.frameHeight,
        bytes: inbound.bytesReceived,
        decode: inbound.decoderImplementation ?? 'unreported',
      },
      sent,
      received,
      drawn,
      events,
      late,
      lost,
    }
  } finally {
    cancelAnimationFrame(raf)
    layer.close()
    link.close()
    await ac.close()
  }
}
const browser = await chromium.launch({
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--disable-background-networking',
    '--disable-background-timer-throttling',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
  ],
})
try {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width: 480, height: 480 },
  })
  await page.route('**/*', (route) => route.abort())
  const moduleUrl = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
  const loopback = moduleUrl(read('./loopback.mjs'))
  const adapter = moduleUrl(read('./remote-portrait.mjs').replace('./loopback.mjs', loopback))
  await page.evaluate(
    async ([a, b]) => {
      window.rtc = await import(a)
      window.remote = await import(b)
      window.images = []
    },
    [loopback, adapter],
  )
  for (let n = 0; n < releases.length; n += 10) {
    const chunk = releases
      .slice(n, n + 10)
      .map((_, i) => readFileSync(join(dir, i + n + '.jpg')).toString('base64'))
    await page.evaluate(async (chunk) => {
      const images = await Promise.all(
        chunk.map((data) =>
          createImageBitmap(
            new Blob([Uint8Array.from(atob(data), (x) => x.charCodeAt(0))], {
              type: 'image/jpeg',
            }),
          ),
        ),
      )
      if (images.some((frame) => frame.width !== 448 || frame.height !== 448))
        throw Error('Expected raw 448 px JPEG frames')
      window.images.push(...images)
    }, chunk)
  }
  for (const fault of [false, true]) {
    const result = await page.evaluate(measure, { releases, fault })
    const row = { engine: browser.version(), fault, ...result }
    console.log(JSON.stringify(row.stats))
    writeFileSync(join(out, fault ? 'outage.json' : 'steady.json'), JSON.stringify(row, null, 2) + '\n')
    if (!result.stats.valid) process.exitCode = 1
  }
} finally {
  await browser.close()
}
