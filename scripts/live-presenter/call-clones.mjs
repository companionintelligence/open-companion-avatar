// The phone can select a label. Model directories, reference recordings and
// permission to use them are controlled exclusively by the host operator.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export function cloneConfig({ python, models, voices }) {
  if (
    !isAbsolute(python) ||
    !isAbsolute(models) ||
    !Array.isArray(voices) ||
    !voices.length ||
    voices.length > 8
  )
    throw Error('Expected absolute local paths and 1–8 voices')
  const names = []
  const paths = []
  for (const { name, wav, consent } of voices) {
    if (consent !== true) throw Error('Missing voice consent')
    if (
      typeof name !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9 -]{0,31}$/.test(name) ||
      name !== name.trim() ||
      names.some((label) => label.toLowerCase() === name.toLowerCase())
    )
      throw Error('Expected a unique voice label')
    if (!isAbsolute(wav) || !/\.wav$/i.test(wav)) throw Error('Expected a local WAV file')
    names.push(name)
    paths.push(wav)
  }
  return { python, names, models, paths }
}

export function cloneVoices(names, worker, close) {
  return {
    names: Object.freeze([...names]),
    close,
    async speak(name, text, signal) {
      signal.throwIfAborted()
      const voice = names.indexOf(name)
      if (voice < 0 || typeof text !== 'string' || !text.trim() || text.length > 320)
        throw Error('Unknown voice or invalid speech')
      let cancel
      const interrupted = new Promise((_, reject) => {
        cancel = () => reject(signal.reason)
        signal.addEventListener('abort', cancel, { once: true })
      })
      try {
        const { pcm } = await Promise.race([worker.call({ voice, text }, signal), interrupted])
        signal.throwIfAborted()
        if (typeof pcm !== 'string' || !pcm || pcm.length > 1920000) throw Error('Invalid speech')
        const bytes = Buffer.from(pcm, 'base64')
        if (bytes.length < 480 || bytes.length % 2 || bytes.toString('base64') !== pcm)
          throw Error('Invalid speech')
        return { pcm }
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
  }
}

export async function loadClones(env = process.env) {
  if (!env.CALL_CLONES) return
  if (!isAbsolute(env.CALL_CLONES)) throw Error('Expected an absolute voice config path')
  let config
  try {
    config = JSON.parse(readFileSync(env.CALL_CLONES, 'utf8'))
  } catch {
    throw Error('Cannot read the local voice configuration')
  }
  const { names, models, python, paths } = cloneConfig(config)
  const { readWorkerLine, serialSpeech } = await import('../live-stories/speechWorkers.mjs')
  const script = fileURLToPath(new URL('./call-clones.py', import.meta.url))
  const child = spawn(python, ['-I', '-B', '-u', script], {
    env: {
      OMP_NUM_THREADS: '1',
      OPENBLAS_NUM_THREADS: '1',
      TOKENIZERS_PARALLELISM: 'false',
      HF_HUB_OFFLINE: '1',
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let stopped = false
  function close() {
    if (stopped) return
    stopped = true
    process.off('exit', close)
    child.kill('SIGKILL')
  }
  process.once('exit', close)
  child.once('error', close)
  child.once('close', close)
  child.stdin.on('error', close)
  function write(packet) {
    if (stopped || !child.stdin.writable) throw Error('Cloned voice unavailable')
    child.stdin.write(JSON.stringify(packet) + '\n')
  }
  let starting = true
  const worker = serialSpeech(async () => {
    try {
      if (starting) write({ models, paths })
      const line = await readWorkerLine(lines, close, starting ? 60000 : 18000)
      if (line.done || stopped) throw Error('Voice worker stopped')
      starting = false
      return JSON.parse(line.value)
    } catch {
      close()
      throw Error('Check the local voice configuration, reference WAVs and pinned model files')
    }
  }, write)
  try {
    await worker.ready
  } catch (error) {
    close()
    throw error
  }
  return cloneVoices(names, worker, close)
}
