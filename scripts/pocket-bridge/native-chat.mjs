import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./native-chat.py', import.meta.url))

// Keep private conversation data off the command line. Only pass exchanges
// already committed by conversation() after successful audio playback.
function prompt(question, history) {
  const recent = history.slice(-4)
  while (recent.length) {
    const value = 'Previous conversation: ' + JSON.stringify(recent) + '\nCurrent question: ' + question
    if (Buffer.byteLength(value) <= 4096) return value
    recent.shift()
  }
  return question
}

export function nativeChat({ library, pack }, launch = spawn, timeout = 90000) {
  if (!library || !pack || !isAbsolute(library) || !isAbsolute(pack))
    throw Error('Native Pocket requires absolute library and pack paths.')
  let child,
    pending,
    closed = false

  function retire(proc) {
    if (!proc || child !== proc) return
    child = undefined
    proc.kill()
    pending?.finish()
  }
  function response(proc, kind) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => retire(proc), timeout)
      pending = {
        data: '',
        finish(value) {
          pending = undefined
          clearTimeout(timer)
          if (
            (kind === 'ready' && value === true) ||
            (kind === 'reply' && typeof value === 'string' && value.trim() && value.length <= 320)
          )
            resolve(value)
          else {
            retire(proc)
            reject(Error('Native Pocket ' + kind + ' failed'))
          }
        },
        kind
      }
    })
  }
  async function ready() {
    if (closed || pending) throw Error('Native Pocket unavailable')
    if (child) return true
    const proc = launch('python3', ['-I', '-B', '-u', script, library, pack], { stdio: ['pipe', 'pipe', 'ignore'] })
    child = proc
    const fail = () => retire(proc)
    proc.once('error', fail)
    proc.once('exit', fail)
    proc.stdout.on('error', fail)
    proc.stdin.on('error', fail)
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (part) => {
      if (child !== proc) return
      if (!pending || pending.data.length + part.length > 8192) return fail()
      pending.data += part
      const pos = pending.data.indexOf('\n')
      if (pos < 0) return
      if (pos !== pending.data.length - 1) return fail()
      try {
        const value = JSON.parse(pending.data)
        pending.finish(value[pending.kind])
      } catch {
        fail()
      }
    })
    return response(proc, 'ready')
  }
  let generation = 0
  function cancel() {
    generation++
    if (pending) retire(child)
  }
  return {
    ready,
    async answer(question, history, role) {
      const ticket = generation
      await ready()
      if (!child || pending || generation !== ticket) throw Error('Native Pocket interrupted')
      const line = JSON.stringify({ question: prompt(question, history), role: role + ' Reply in one short sentence.' })
      const reply = response(child, 'reply')
      child.stdin.write(line + '\n')
      return reply
    },
    cancel,
    close() {
      closed = true
      generation++
      if (pending) retire(child)
      else {
        child?.stdin.end()
        child = undefined
      }
    }
  }
}
