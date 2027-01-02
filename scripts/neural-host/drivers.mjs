// One way to talk to every portrait worker. A worker is a program that reads speech on stdin and
// writes pictures on stdout. Each driver turns one worker dialect into the same events:
//   ready {side, still?}   frame {id, index, jpeg}   done {id, frames}   exit
import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'

/** Speech is 24 kHz mono PCM16, and a picture covers 40 ms of it. */
export const RATE = 24_000
export const FPS = 25
const MAX_LINE = 4_000_000
const MAX_PICTURE = 2_000_000
/** Long enough to finish a picture and give the graphics memory back. */
const CLOSE_MS = 8000

class Worker extends EventEmitter {
  #child
  #buffer = Buffer.alloc(0)
  current
  next = 0
  /** Resolves when the program has ended, and its memory is free for another model. */
  closed = new Promise((resolve) => this.once('exit', resolve))

  constructor(command, args) {
    super()
    this.#child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] })
    this.#child.stdout.on('data', (chunk) => {
      this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, chunk]) : chunk
      try {
        let rest
        while ((rest = this.read(this.#buffer)) !== undefined) this.#buffer = rest
      } catch (error) {
        console.error('Portrait worker sent something unexpected:', error.message)
        this.close()
      }
    })
    this.#child.stdin.on('error', () => {})
    this.#child.on('error', (error) => console.error('Portrait worker didn’t start:', error.message))
    this.#child.once('close', () => this.emit('exit'))
  }

  /** Splits off one JSON line, or returns undefined until a whole one has arrived. */
  line(buffer) {
    const end = buffer.indexOf(10)
    if (end < 0) {
      if (buffer.length > MAX_LINE) throw Error('a line without an end')
      return undefined
    }
    return [JSON.parse(buffer.subarray(0, end).toString()), buffer.subarray(end + 1)]
  }

  begin(id) {
    this.current = id
    this.next = 0
  }

  /** Only the turn being spoken may draw, and only in order. */
  picture(id, index, jpeg) {
    if (id !== this.current) return
    if (index !== this.next) throw Error('a picture out of order')
    this.next++
    this.emit('frame', { id, index, jpeg })
  }

  finish(id) {
    if (id !== this.current) return
    this.current = undefined
    this.emit('done', { id, frames: this.next })
  }

  write(data) {
    if (this.#child.stdin.writable) this.#child.stdin.write(data)
  }

  close() {
    this.current = undefined
    // Workers leave when their input ends. Killing SSH first would leave one behind on the other computer.
    this.#child.stdin.end()
    const timer = setTimeout(() => this.#child.kill(), CLOSE_MS)
    this.once('exit', () => clearTimeout(timer))
    return this.closed
  }
}

/** A JSON line with a byte count, then that many bytes. workers/*.py speak this. */
export class FramedWorker extends Worker {
  read(buffer) {
    const parsed = this.line(buffer)
    if (!parsed) return undefined
    const [header, rest] = parsed
    const size = header.bytes ?? 0
    if (!Number.isInteger(size) || size < 0 || size > MAX_PICTURE) throw Error('a bad picture size')
    if (rest.length < size) return undefined
    const payload = rest.subarray(0, size)
    if (header.op === 'ready') this.emit('ready', { side: header.side, still: size ? Buffer.from(payload) : undefined })
    else if (header.op === 'frame') this.picture(header.id, header.index, Buffer.from(payload))
    else if (header.op === 'done') this.finish(header.id)
    return rest.subarray(size)
  }

  speak(id, pcm) {
    this.begin(id)
    this.write(JSON.stringify({ op: 'speech', id, rate: RATE, samples: pcm.length / 2 }) + '\n')
    this.write(pcm)
  }

  stop(id) {
    if (this.current === id) this.current = undefined
    this.write(JSON.stringify({ op: 'stop', id }) + '\n')
  }
}

/** One JSON object a line with base64 inside. The ROCm worker, rocm/stream.py, speaks this. */
export class LinesWorker extends Worker {
  #serial = 0
  #job

  constructor(command, args, { side }) {
    super(command, args)
    this.side = side
  }

  read(buffer) {
    const parsed = this.line(buffer)
    if (!parsed) return undefined
    const [event, rest] = parsed
    const jpeg = () => Buffer.from(event.jpeg, 'base64')
    if (event.event === 'warm') this.emit('ready', { side: this.side, still: jpeg() })
    else if (this.current !== undefined && event.id === this.#job) {
      if (event.event === 'frame') this.picture(this.current, event.seq, jpeg())
      else if (event.event === 'end') this.finish(this.current)
    }
    return rest
  }

  #send(packet) {
    this.write(JSON.stringify(packet) + '\n')
  }

  speak(turn, pcm, more = false) {
    // A persistent GPU can serve consecutive windows that both start at turn 1.
    // Give the worker a fresh key even when a cancelled picture is still in the pipe.
    this.begin(turn)
    this.#job = turn + '.' + (++this.#serial).toString(36)
    this.#send({ op: 'start', id: this.#job })
    this.append(turn, pcm, more)
  }

  append(turn, pcm, more) {
    if (this.current !== turn) throw Error('inactive speech')
    const id = this.#job
    // The worker starts drawing after the first few pictures' worth, and takes at most 4 MB a line.
    for (let at = 0; at < pcm.length; at += 2 * RATE) this.#send({ op: 'audio', id, pcm: pcm.subarray(at, at + 2 * RATE).toString('base64') })
    if (!more) this.#send({ op: 'end', id })
  }

  stop(id) {
    if (this.current !== id) return
    this.current = undefined
    this.#send({ op: 'cancel', id: this.#job })
  }
}

const framed = (command, args) => new FramedWorker(command, args)
const lines = (side) => (command, args) => new LinesWorker(command, args, { side })

/** Every build in the catalog marked `host` with the role `live` has an entry, and a test checks that. */
export const DRIVERS = {
  'flashhead-cuda-512': framed,
  'flashhead-rdna3-384': lines(384),
  'flashhead-rocm-384': lines(384),
  'flashhead-rocm-512': lines(512),
  'ditto-cuda': framed,
}

/** Runs the owner's own command line, here or on the machine they named. */
export function start(build, { command, ssh }) {
  return ssh
    ? DRIVERS[build]('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', ssh, command])
    : DRIVERS[build]('sh', ['-c', 'exec ' + command])
}
