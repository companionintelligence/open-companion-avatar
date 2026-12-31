// The executable is supplied by the local operator, never by an HTTP request.
// One outstanding request matches the portrait bridge's single-turn contract.
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

const maxBytes = 24_000 * 2 * 60

export function macSpeechWorker(executable, launch = spawn, timeoutMs = 45000) {
  if (!isAbsolute(executable)) throw Error('Use an absolute path to the speech executable.')
  let active,
    pending,
    closed = false

  function retire(child) {
    if (!child || active !== child) return
    active = undefined
    child.kill()
    pending?.finish()
  }

  function open() {
    const child = launch(executable, [], { stdio: ['pipe', 'pipe', 'ignore'] })
    active = child
    const stop = () => retire(child)
    child.once('error', stop)
    child.once('exit', stop)
    child.stdin.on('error', stop)
    child.stdout.on('error', stop)
    child.stdout.setEncoding('ascii')
    child.stdout.on('data', (part) => {
      if (active !== child) return
      if (!pending || pending.buffer.length + part.length > (maxBytes * 4) / 3 + 1) return stop()
      pending.buffer += part
      const pos = pending.buffer.indexOf('\n')
      if (pos < 0) return
      if (!pos || pos !== pending.buffer.length - 1) return stop()
      const pcm = Buffer.from(pending.buffer.slice(0, pos), 'base64')
      if (
        !pcm.length ||
        pcm.length % 2 ||
        pcm.length > maxBytes ||
        pcm.toString('base64') !== pending.buffer.slice(0, pos)
      )
        return stop()
      pending.finish(pcm)
    })
    return child
  }

  function synthesize(line, voice, signal) {
    return new Promise((resolve, reject) => {
      if (closed || pending || signal?.aborted || !line.trim() || line.length > 2048)
        return reject(Error('Local speech unavailable'))
      const child = active ?? open()
      const abort = () => retire(child)
      const timer = setTimeout(abort, timeoutMs)
      pending = {
        buffer: '',
        finish(pcm) {
          pending = undefined
          signal?.removeEventListener('abort', abort)
          clearTimeout(timer)
          if (pcm) resolve(pcm)
          else reject(Error('Local speech failed'))
        }
      }
      signal?.addEventListener('abort', abort, { once: true })
      child.stdin.write(
        JSON.stringify({
          voice: voice?.[1] === 'm' ? 'Daniel' : 'Samantha',
          text: line
        }) + '\n'
      )
    })
  }

  open()
  return {
    synthesize,
    close() {
      closed = true
      retire(active)
    }
  }
}
