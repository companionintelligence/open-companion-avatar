import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { firstVoice } from '../../apps/proxy/src/upstreams/voiceRace.ts'
import { recognize, synthesize } from './voiceFailover.mjs'

/** One line out per line in. Always drain a submitted job, even after a
 * cancellation, so the next visitor cannot receive an older response. */
export function serialSpeech(read, write) {
  const ready = read().then((row) => {
    if (row?.ready !== true) throw Error('Speech startup failed')
  })
  let pending = Promise.resolve()
  let queued = 0
  return {
    ready,
    call(input, signal) {
      if (queued >= 8) return Promise.reject(Error('Speech worker busy'))
      queued++
      const run = pending
        .then(async () => {
          await ready
          signal.throwIfAborted()
          write(input)
          const row = await read()
          signal.throwIfAborted()
          if (!row || row.error) throw Error('Speech failed')
          return row
        })
        .finally(() => {
          queued--
        })
      pending = run.catch(() => {})
      return run
    }
  }
}

// A cancelled visitor still owns the next line until that line has been
// drained. Keep the watchdog alive for this read even if a spare wins.
export async function readWorkerLine(lines, terminate, deadlineMs) {
  if (!deadlineMs) return lines.next()
  const guard = setTimeout(terminate, deadlineMs)
  try {
    return await lines.next()
  } finally {
    clearTimeout(guard)
  }
}

export function startWorker(kind, stopped, env = process.env, guarded = false) {
  // On Windows Python 3 is called python, and python3 may only open the Microsoft Store.
  const python = process.platform === 'win32' ? 'python' : 'python3'
  const child = spawn(
    process.env['AVATAR_' + kind.toUpperCase() + '_PYTHON'] || python,
    [fileURLToPath(new URL('./speech.py', import.meta.url)), kind],
    { env, stdio: ['pipe', 'pipe', 'inherit'] }
  )
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  child.on('error', () => child.stdout.destroy())
  child.once('close', stopped)
  child.stdin.on('error', () => child.kill())
  process.on('exit', () => child.kill())
  let first = true
  return serialSpeech(
    async () => {
      const line = await readWorkerLine(
        lines,
        () => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        },
        guarded ? (first ? 60_000 : 20_000) : 0
      )
      first = false
      if (line.done) throw Error('Speech worker unavailable')
      return JSON.parse(line.value)
    },
    (input) => {
      if (!child.stdin.writable) throw Error('Speech worker stopped')
      child.stdin.write(JSON.stringify(input) + '\n')
    }
  )
}

/** The optional spare runs the same offline pipeline on this machine.
 * Wait for one usable model. Never duplicate an inference request. */
export function speechWorkers(
  kind,
  paired = process.env.AVATAR_VOICE_FAILOVER === '1',
  start = startWorker,
  hedgeMs
) {
  let active = paired ? 2 : 1
  const stopped = () => {
    console.error('Speech worker unavailable', kind)
    if (--active === 0) process.exit(1)
  }
  const primary = start(kind, stopped)
  const backup = paired ? start(kind, stopped) : undefined
  return {
    ready: backup ? Promise.any([primary.ready, backup.ready]) : primary.ready,
    call(input, signal) {
      const submit = (worker) => async (scoped) => {
        const result = await worker.call(input, scoped)
        if (kind === 'tts' && process.env.AVATAR_ROOM !== '1' && !result.ipa?.length)
          throw Error('Missing mouth timings')
        return result
      }
      const run = submit(primary)
      const spare = backup && submit(backup)
      if (input.prepare === true) return firstVoice(signal, run, spare, (row) => row.ready === true)
      return kind === 'asr' ? recognize(run, spare, signal) : synthesize(run, spare, signal, hedgeMs)
    }
  }
}
