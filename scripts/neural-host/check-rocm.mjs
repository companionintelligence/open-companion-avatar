// Opt-in, local-only acceptance check for two installed Navi 31 workers.
// Usage: node scripts/neural-host/check-rocm.mjs /absolute/launch /absolute/portrait.jpg [8|16]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LinesWorker } from './drivers.mjs'

const [launch, portrait, block = '16'] = process.argv.slice(2)
assert(launch && portrait && isAbsolute(launch) && isAbsolute(portrait))
assert(['8', '16'].includes(block))
const clip = fileURLToPath(new URL('../../assets/voices/jane/4e04b031.mp3', import.meta.url))
const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', clip, '-ar', '24000', '-ac', '1', '-f', 's16le', '-'])
const frames = Math.ceil(pcm.length / 1920)

function wait(worker, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(), 120_000)
    function fail() {
      clearTimeout(timer)
      worker.off(event, done)
      reject(Error('Worker unavailable before ' + event))
    }
    function done(message) {
      clearTimeout(timer)
      worker.off('exit', fail)
      resolve(message)
    }
    worker.once('exit', fail).once(event, done)
  })
}

async function benchmark(worker, device, turn) {
  const images = new Set()
  const marks = []
  const start = performance.now()
  const record = ({ id, index, jpeg }) => {
    assert.equal(id, String(turn))
    assert.equal(index, marks.length)
    assert.equal(jpeg.readUInt16BE(), 0xffd8)
    marks.push(performance.now() - start)
    images.add(createHash('sha256').update(jpeg).digest('hex'))
  }
  worker.on('frame', record)
  try {
    worker.speak(String(turn), pcm)
    assert.deepEqual(await wait(worker, 'done'), { id: String(turn), frames })
    const ms = performance.now() - start
    assert.equal(marks.length, frames)
    assert(images.size > frames / 2, 'Expected changing portrait images')
    console.log({ device, turn, frames, firstMs: Math.round(marks[0]), fps: Math.round(frames * 10000 / ms) / 10 })
  } finally {
    worker.off('frame', record)
  }
}

const workers = [0, 1].map((device) =>
  new LinesWorker(launch, [String(device), portrait, '--crop', '100', '--block', block], { side: 384 })
)
try {
  await Promise.all(workers.map((worker) => wait(worker, 'ready')))
  for (let turn = 0; turn < 3; turn++)
    await Promise.all(workers.map((worker, device) => benchmark(worker, device, turn)))
} finally {
  await Promise.all(workers.map((worker) => worker.close()))
}
