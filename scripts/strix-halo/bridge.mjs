// One optional renderer per service. Only generated voice samples enter this
// pipe. Its readiness, flow control and lifetime never gate voice playback.
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

const maxLine = 512 * 1024
const maxInput = 2 * 1024 * 1024
const maxFrames = 60 * 25

function jpeg(value) {
  if (typeof value !== 'string' || value.length % 4 || !value.startsWith('/9j/')) return false
  const bytes = Buffer.from(value, 'base64')
  return (
    bytes.length >= 4 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9 && bytes.toString('base64') === value
  )
}

export function rendererBridge(path = process.env.HALO_RENDERER, launch = spawn, onClose = () => {}) {
  if (!path || !isAbsolute(path)) return
  let child
  try {
    child = launch(path, [], { shell: false, stdio: ['pipe', 'pipe', 'ignore'] })
  } catch {
    return
  }
  const listeners = new Set()
  let warm = false
  let closed = false
  let turn, portrait
  let partial = ''
  const startup = setTimeout(close, 180000).unref()

  function close() {
    if (closed) return
    closed = true
    warm = false
    listeners.clear()
    portrait = undefined
    clearTimeout(startup)
    process.off('exit', close)
    child.stdin.destroy()
    child.stdout.destroy()
    if (child.exitCode == null && child.signalCode == null) {
      child.kill()
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000).unref()
      child.once('exit', () => clearTimeout(timer))
    }
    turn?.finish()
    onClose()
  }

  function write(packet) {
    if (closed || !child.stdin.writable) return false
    const line = JSON.stringify(packet) + '\n'
    // Node returns false even for one ordinary long phrase. Bound the actual
    // queued bytes, including the next write, rather than blocking on drain.
    if (line.length + child.stdin.writableLength > maxInput) return false
    try {
      child.stdin.write(line)
      return true
    } catch {
      return false
    }
  }

  function start(id, frame, done) {
    if (!warm || turn) return
    let count = 0
    let samples = 0
    let until = 0
    let ended = false
    let progressed = 0
    let timer
    function finish(cancel = false, notify = true) {
      if (turn !== ticket) return
      turn = undefined
      clearTimeout(timer)
      if (cancel && !write({ op: 'cancel', id })) close()
      if (notify) done(count)
    }
    function arm(ms, tail = false) {
      clearTimeout(timer)
      timer = setTimeout(() => {
        // A renderer can be one block behind and still finish inside the
        // client's buffered lead. Give a penultimate block the same single
        // grace period only if pictures have advanced since speech ended.
        const missing = Math.ceil(samples / 960) - count
        // An in-flight 16-frame tail has a 640 ms compute budget plus
        // one 160 ms transport margin. Never extend a missing first frame.
        if (tail && count > 0 && missing > 0 &&
            (missing <= 16 || (missing <= 32 && count >= 16 && count > progressed))) return arm(800)
        finish(true)
      }, ms).unref()
    }
    const ticket = {
      finish,
      receive(p) {
        if (p.id !== id) return // cancelled job, potentially one blocked GPU call behind
        if (p.event === 'end' && ended && p.frames === count) return finish()
        if (
          p.event !== 'frame' ||
          p.seq !== count ||
          p.pts_ms !== count * 40 ||
          count >= Math.ceil(samples / 960) ||
          !jpeg(p.jpeg)
        )
          return finish(true)
        if (!frame({ event: 'frame', id, seq: count, pts_ms: count * 40, jpeg: p.jpeg })) return finish(true)
        count++
      },
      audio(pcm, length) {
        if (turn !== ticket || ended) return
        samples += length
        if (samples > maxFrames * 960 || !write({ op: 'audio', id, pcm })) return finish(true)
        until = Math.max(until, performance.now()) + length / 24
        arm(25000)
      },
      end() {
        if (turn !== ticket || ended) return
        ended = true
        progressed = count
        if (!write({ op: 'end', id })) return finish(true)
        // The client may already be listening by playback end. Free it to
        // reserve its next microphone even if the GPU never finishes.
        arm(Math.max(1, Math.ceil(until - performance.now()) + 50), true)
      },
      cancel() {
        finish(true, false)
      }
    }
    if (!write({ op: 'start', id })) return
    turn = ticket
    arm(25000)
    return ticket
  }

  function read(line) {
    if (!line.length || line.length > maxLine) return close()
    let packet
    try {
      packet = JSON.parse(line)
    } catch {
      return close()
    }
    if (packet?.event === 'warm' && !warm) {
      clearTimeout(startup)
      if (jpeg(packet.jpeg)) portrait = packet.jpeg
      warm = true
      for (const notify of listeners) notify()
      listeners.clear()
      return
    }
    if (!warm || typeof packet?.id !== 'string') return close()
    turn?.receive(packet)
  }
  child.stdout.on('data', (chunk) => {
    if (closed) return
    const lines = (partial + chunk.toString('utf8')).split('\n')
    partial = lines.pop()
    if (partial.length > maxLine) return close()
    for (const line of lines) {
      if (closed) return
      read(line)
    }
  })
  child.on('error', close)
  child.stdin.on('error', close)
  child.stdout.on('error', close)
  child.stdout.on('end', close)
  child.once('exit', close)
  process.once('exit', close)
  return {
    get ready() {
      return warm && !turn
    },
    onWarm(notify) {
      if (!closed && !warm) listeners.add(notify)
      return () => listeners.delete(notify)
    },
    get idle() {
      return portrait
    },
    start,
    close
  }
}
