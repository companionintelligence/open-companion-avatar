// Optional private CPU worker. No user paths, model selection or network I/O.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

function weights(root, file, sha, maxOutputLength) {
  const bytes = readFileSync(join(root, file))
  if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('Unexpected TinyASR assets')
  return gunzipSync(bytes, { maxOutputLength })
}

export function transcript(row) {
  if (!row.startsWith('words ') || row.length > 4102 || /[\r\n]/.test(row)) throw Error('Bad ASR reply')
  return row
    .slice(6)
    .replace(/\s*(\.\.\.|…)/g, '…')
    .trim()
    .replace(/…(?!$)/g, '.')
}

export async function loadCallAsr(env = process.env) {
  if (!env.CALL_TINYASR) return
  if (!isAbsolute(env.CALL_TINYASR)) throw Error('Expected an absolute TinyASR executable path')
  const { serialSpeech, readWorkerLine } = await import('../live-stories/speechWorkers.mjs')
  const html = env.CALL_HTML || fileURLToPath(new URL('../../apps/web/dist/presenter.html', import.meta.url))
  const root = join(dirname(html), 'pocket/files/makers/ears')
  const child = spawn(env.CALL_TINYASR, [], { env: {}, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let stopped = false
  function close() {
    if (!stopped) child.kill('SIGKILL')
    stopped = true
    process.off('exit', close)
  }
  child.once('error', close)
  child.once('close', close)
  child.stdin.on('error', close)
  process.once('exit', close)
  function write(bytes) {
    if (stopped || !child.stdin.writable) throw Error('ASR stopped')
    const size = Buffer.alloc(4)
    size.writeUInt32LE(bytes.length)
    child.stdin.write(size)
    child.stdin.write(bytes)
  }

  // Even after a disconnect, drain that job before reading the next caller's
  // result. A framing failure permanently retires this worker.
  let starting = true
  const worker = serialSpeech(async () => {
    try {
      if (starting) {
        write(
          weights(
            root,
            'en-es-it-pt.tzf.gz.bin',
            '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20',
            40000000
          )
        )
        write(
          weights(
            root,
            'silero_vad.onnx.gz.bin',
            '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
            3000000
          )
        )
      }
      const line = await readWorkerLine(lines, close, starting ? 15000 : 3000)
      if (line.done || stopped) throw Error('ASR unavailable')
      if (!starting) return { text: transcript(line.value) }
      starting = false
      if (line.value !== 'ready') throw Error('ASR startup failed')
      return { ready: true }
    } catch (error) {
      close()
      throw error
    }
  }, write)
  await worker.ready
  async function recognize(pcm, signal) {
    if (!Buffer.isBuffer(pcm) || pcm.length % 2 || pcm.length < 8000 || pcm.length > 640000)
      throw Error('Invalid ASR input')
    return (await worker.call(pcm, signal)).text
  }
  recognize.close = close
  return recognize
}
