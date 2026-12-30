// Local Vite QA only. Supply an approved GLB and a directory containing dialogue.json
// and mono PCM16 WAV clips. Both inputs and recordings stay outside the checkout.
import assert from 'node:assert/strict'
import { readFile, realpath, mkdir, writeFile, stat } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const { PORT, MODEL, INPUT, OUTPUT, MOBILE, SPEAK = 'both', TURNS } = process.env
assert(PORT && MODEL && INPUT && OUTPUT, 'Set PORT, MODEL, INPUT and OUTPUT')
const origin = 'http://127.0.0.1:' + Number(PORT)
const input = await realpath(INPUT)
const privatePath = (path) =>
  assert(path !== root && !path.startsWith(root + sep), 'Use a private directory outside this checkout')
privatePath(input)
privatePath(await realpath(MODEL))
await mkdir(OUTPUT, { mode: 0o700, recursive: true })
privatePath(await realpath(OUTPUT))
async function readPrivate(name) {
  const path = await realpath(join(input, name))
  assert(path.startsWith(input + sep))
  const file = await stat(path)
  assert(file.isFile() && file.size > 0 && file.size <= 8 * 1024 * 1024, 'Expected a small local fixture')
  return readFile(path)
}
assert(['both', 'visitor', 'answer'].includes(SPEAK), 'Select visitor, answer or both')
const dialogue = JSON.parse(await readPrivate(process.env.MANIFEST || 'dialogue.json'))
const items = []
for (const [i, d] of dialogue.entries()) {
  if (TURNS && !TURNS.split(',').includes(String(i))) continue
  if (SPEAK !== 'answer') items.push({ name: 'voice-' + i, text: d.question, file: d.userWav, timings: d.userTimings })
  if (SPEAK !== 'visitor') items.push({ name: 'answer-' + i, text: d.answer, file: d.replyWav, timings: d.timings })
}
assert(items.length > 0)
function streamOf(wav, timings) {
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE')
  let rate, pcm
  for (let at = 12; at + 8 <= wav.length; ) {
    const t = wav.toString('ascii', at, at + 4),
      size = wav.readUInt32LE(at + 4)
    assert(at + 8 + size <= wav.length)
    if (t === 'fmt ') {
      assert.equal(wav.readUInt16LE(at + 8), 1)
      assert.equal(wav.readUInt16LE(at + 10), 1)
      rate = wav.readUInt32LE(at + 12)
      assert.equal(wav.readUInt16LE(at + 22), 16)
    }
    if (t === 'data') pcm = wav.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  assert(rate >= 8000 && rate <= 48000 && pcm?.length && !(pcm.length % 2))
  const frames = pcm.length / 2
  assert(frames / rate <= 60 && timings)
  return {
    body: Buffer.concat([Buffer.from(JSON.stringify({ rate, frames, timings }) + '\n'), pcm]),
    seconds: frames / rate
  }
}

const browser = await chromium.launch({
  args: [
    '--enable-gpu',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--mute-audio',
    '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required'
  ]
})
const page = await browser.newPage({
  viewport: MOBILE ? { width: 450, height: 900 } : { width: 1360, height: 820 },
  serviceWorkers: 'block',
  permissions: []
})
const errors = []
let task
const btn = (name) => page.getByRole('button', { name, exact: true })
page.on('pageerror', (e) => errors.push(e.name))
page.setDefaultTimeout(90000)
try {
  await page.route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.origin !== origin) return r.abort()
    if (u.pathname === '/config.json')
      return r.fulfill({ json: { tts: { mode: 'remote', url: '/api/tts', speed: 1, volume: 1 } } })
    if (u.pathname === '/api/tts' && r.request().method() === 'POST' && task) {
      task.requests++
      return r.fulfill({ contentType: 'audio/vnd.ci.timed-pcm', body: task.body })
    }
    if (u.pathname.startsWith('/api/') || r.request().method() !== 'GET') return r.abort()
    return r.continue()
  })
  await page.goto(origin + '/?studio=1', { waitUntil: 'domcontentloaded' })
  const intro = page.getByRole('button', { name: /^Continue/ }).first()
  await intro.or(page.locator('#studio-name')).first().waitFor()
  if (await intro.isVisible()) await intro.click()
  await btn('Create yourself').click()
  await page.locator('.tt-progress button').last().click()
  await page.locator('.tt-workflow input[type=file]').setInputFiles(MODEL)
  await page.locator('.as-review').filter({ hasText: '67 channels' }).waitFor()
  await btn('Face').click()
  // Let the entrance gesture finish before the first measured sentence.
  await page.waitForTimeout(4050)
  console.log(
    'Studio ready',
    await page.evaluate(async (root) => {
      const base = '/@fs' + root + '/packages/core/src/services/'
      const { getAudioGraph } = await import(base + 'tts/audioGraph.ts')
      const { hearVoice } = await import(base + 'tts/hearVoice.ts')
      const { getFaceCompositorTrace, getFaceSpeechDebug } = await import(base + 'face/faceCompositorRegistry.ts')
      const { context, analyser } = getAudioGraph()
      await context.resume()
      const output = context.createMediaStreamDestination()
      analyser.connect(output)
      const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
      const stream = canvas.captureStream(30)
      stream.addTrack(output.stream.getAudioTracks()[0])
      const log = []
      const original = context.createBufferSource.bind(context)
      context.createBufferSource = () => {
        const node = original()
        const start = node.start.bind(node)
        node.start = (...args) => {
          log.push([args[0] || context.currentTime, node.buffer.duration])
          return start(...args)
        }
        return node
      }
      window.runVoice = async (text, seconds) => {
        log.length = 0
        const frames = [],
          parts = []
        const recorder = new MediaRecorder(stream, {
          mimeType: 'video/webm;codecs=vp8,opus',
          videoBitsPerSecond: 5500000
        })
        recorder.ondataavailable = (e) => parts.push(e.data)
        const finished = new Promise((resolve) => {
          recorder.onstop = resolve
        })
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
        let raf, last
        const poll = () => {
          const debug = getFaceSpeechDebug()
          if (debug && last !== debug.frame) {
            last = debug.frame
            const written = getFaceCompositorTrace()?.written ?? {}
            const mouth = Object.entries(written).filter(([k]) => /viseme|mouth|jaw/i.test(k))
            frames.push([context.currentTime, debug.kind, debug.energy, debug.claimed, Object.fromEntries(mouth)])
          }
          raf = requestAnimationFrame(poll)
        }
        const begin = context.currentTime
        recorder.start(250)
        poll()
        await wait(560)
        const ok = await hearVoice(text)
        if (!ok) {
          cancelAnimationFrame(raf)
          recorder.stop()
          throw Error('Studio did not begin speech')
        }
        await wait(seconds * 1000 + 950)
        cancelAnimationFrame(raf)
        recorder.stop()
        await finished
        window.take = await new Blob(parts).arrayBuffer()
        return { frames, log, begin, size: window.take.byteLength }
      }
      return [canvas.width, canvas.height, context.state]
    }, root)
  )
  for (const item of items) {
    task = { ...streamOf(await readPrivate(item.file), item.timings), requests: 0 }
    assert(item.text?.trim())
    const data = await page.evaluate(([text, seconds]) => window.runVoice(text, seconds), [item.text, task.seconds])
    const path = join(OUTPUT, item.name)
    await writeFile(path + '.json', JSON.stringify({ ...data, seconds: task.seconds, requests: task.requests }), {
      mode: 0o600
    })
    const parts = []
    for (let at = 0; at < data.size; at += 262144) {
      const b64 = await page.evaluate((at) => {
        let value = ''
        const bytes = new Uint8Array(window.take.slice(at, at + 262144))
        for (let i = 0; i < bytes.length; i += 8192) value += String.fromCharCode(...bytes.subarray(i, i + 8192))
        return btoa(value)
      }, at)
      parts.push(Buffer.from(b64, 'base64'))
    }
    await writeFile(path + '.webm', Buffer.concat(parts), { mode: 0o600 })
    const speaking = data.frames.filter((f) => f[3])
    console.log(
      item.name,
      task.requests,
      'requests',
      data.log.length,
      'blocks',
      speaking.length,
      'active frames',
      data.size,
      'bytes'
    )
    assert.equal(task.requests, 1)
    assert(data.log.length && speaking.length && data.size > 1024)
    assert(!data.frames.at(-1)[3], 'Mouth still claimed after audio ended')
    if (item.timings.visemes?.length) {
      const peak = Math.max(
        ...data.frames.map((frame) =>
          Object.entries(frame[4]).reduce((sum, [name, value]) => (name.startsWith('viseme:') ? sum + value : sum), 0)
        )
      )
      assert(peak > 0 && peak <= 1.0001, 'Missing or excessive simultaneous speech shapes')
      assert(
        speaking.some((frame) => frame[1] === 'scheduled'),
        'Exact speech timings were not used'
      )
    }
    const first = data.log[0][0]
    const [last, duration] = data.log.at(-1)
    assert(Math.abs(last + duration - first - task.seconds) < 0.08, 'Speech audio clock stalled')
    // During a closed-lip P/B/M, even a decaying vowel on the same mesh can
    // pull the lips apart. Only assess closures sampled by the render loop.
    const cues = item.timings
    for (const [i, label] of (cues.visemes ?? []).entries()) {
      if (label !== 'PP') continue
      const start = first + cues.vtimes[i] / 1000
      const end = start + cues.vdurations[i] / 1000
      for (const [time, kind, , , weights] of data.frames) {
        // Scheduling and reading the graph can straddle adjacent frames.
        if (kind !== 'scheduled' || time < start + 0.016 || time >= end - 0.016) continue
        const leak = Object.entries(weights).some(
          ([name, value]) => name.startsWith('viseme:') && name !== 'viseme:PP' && value > 0.01
        )
        assert(!leak, 'A competing shape kept the lips open during a closure')
      }
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
