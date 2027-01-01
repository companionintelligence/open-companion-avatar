import { apiUrl } from '@ci-avatar/core/apiBase'
import { CATALOG, findBuild, type HostHardware } from '@ci-avatar/neural'
import { voice } from '../ensemble/voices'
import { CapabilityError, type Face } from './pocket'
import { voicesByHead, type Speech } from './voice'

/** scripts/neural-host listens here when it runs on the visitor's own computer. */
const LOCAL = 'http://127.0.0.1:18970/neural/'
/** The host that answered last. The app's own server can pass a request on to one (apps/proxy/src/routes/neural.ts). */
let base = LOCAL
const RATE = 24_000
const PICTURE_MS = 40
/** After this the voice starts anyway, and the head in the page does the talking. */
const WAIT_MS = 3000
/** Later than this, a picture shows a mouth shape that has already passed. */
const STALE_MS = 85
/** A model can take most of a minute to load from a cold disk. */
const LOAD_MS = 90_000

export type Head = keyof typeof voicesByHead
export interface HostStatus {
  hardware: HostHardware
  installed: { id: string; head: Head }[]
}

/** Asks the render host what it has. Call it from a click: some browsers ask the visitor first. */
export async function findHost(signal: AbortSignal): Promise<HostStatus> {
  // The app's server first, because asking for this computer can bring up a browser prompt.
  let broken = false
  for (const at of [new URL(apiUrl('/api/neural/'), location.href).href, LOCAL]) {
    try {
      const answer = await fetch(at + 'status', { credentials: 'omit', signal })
      broken ||= answer.status === 503
      // A server with files only may answer every address with its page.
      if (!answer.ok || !answer.headers.get('Content-Type')?.startsWith('application/json')) continue
      const { hardware, installed } = (await answer.json()) as HostStatus
      base = at
      return {
        hardware,
        installed: installed.filter(({ id, head }) => findBuild(CATALOG, id) && Object.hasOwn(voicesByHead, head))
      }
    } catch {
      signal.throwIfAborted()
      // A browser reports a refused page and a missing host in the same way.
    }
  }
  throw new CapabilityError(
    broken
      ? 'The render host couldn’t check its hardware. Its terminal says why.'
      : 'No render host answered. Start one with “pnpm neural serve”, and list this page in its “origins”.'
  )
}

/**
 * Whether the voice can start. Pictures keep arriving while it plays, so a fast worker needs only a
 * few in hand, and a slow one needs enough of a lead to finish in time.
 */
export function enough(have: number, total: number, sinceAskedMs: number) {
  if (have >= total) return true
  if (have < 6) return false
  return ((total - have) * sinceAskedMs) / have < total * PICTURE_MS
}

/** The picture for this moment of the voice, or none if the right one never came. */
export function pictureFor(pictures: ReadonlyMap<number, unknown>, elapsedMs: number): number | undefined {
  for (let index = Math.floor(elapsedMs / PICTURE_MS); index >= 0 && elapsedMs - index * PICTURE_MS <= STALE_MS; index--)
    if (pictures.has(index)) return index
  return undefined
}

function pcm16(samples: Float32Array) {
  return Int16Array.from(samples, (sample) => Math.max(-32768, Math.min(32767, sample * 32768)))
}
const decode = (jpeg: ArrayBuffer) => createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }))

interface Header {
  op: string
  id?: string
  index?: number
  side?: number
  code?: string
}

interface Turn {
  id: string
  pictures: Map<number, ImageBitmap>
  changed(): void
}

export interface HostedOptions {
  build: string
  head: Head
  status(text: string): void
  /** Moves the head in the page, which shows whenever the host has no picture ready. */
  animate(speech: Speech | null): void
}

/** A portrait drawn by the render host, used through the same interface as one drawn in the page. */
class HostedFace implements Face {
  private readonly canvas = document.createElement('canvas')
  private readonly socket: WebSocket
  private readonly options: HostedOptions
  private header?: Header
  private still?: ImageBitmap
  private turn?: Turn
  private job?: AbortController
  private online = true
  readonly loaded: Promise<void>

  constructor(element: HTMLElement, options: HostedOptions, signal: AbortSignal) {
    this.options = options
    this.canvas.hidden = true
    element.append(this.canvas)
    this.socket = new WebSocket(base.replace(/^http/, 'ws') + 'live?build=' + encodeURIComponent(options.build))
    this.socket.binaryType = 'arraybuffer'
    this.gone = new Promise((resolve) => this.socket.addEventListener('close', () => resolve(), { once: true }))
    this.loaded = new Promise((resolve, reject) => {
      const fail = (problem: string) => reject(new CapabilityError(problem))
      const timer = window.setTimeout(() => fail('The render host took too long to load this portrait.'), LOAD_MS)
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      this.socket.onclose = () => {
        window.clearTimeout(timer)
        fail('The render host couldn’t start this portrait. Its terminal says why.')
        // From here on the head in the page carries the conversation alone.
        this.online = false
        this.show(undefined)
        this.turn?.changed()
      }
      this.socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        if (typeof data === 'string') {
          this.header = JSON.parse(data) as Header
          if (this.header.op === 'failed' && this.header.code === 'busy')
            fail('Another window is using the render host. Close it and try again.')
          return
        }
        const { op, id, index = 0, side } = this.header ?? { op: '' }
        if (op === 'frame') void this.receive(id, index, data)
        if (op === 'ready')
          void decode(data).then(
            (still) => {
              window.clearTimeout(timer)
              this.canvas.width = this.canvas.height = side ?? still.width
              this.still = still
              this.show(still)
              resolve()
            },
            () => fail('The render host sent a portrait this browser can’t read.')
          )
      }
    })
  }

  private show(image: ImageBitmap | undefined) {
    this.canvas.hidden = !image
    if (image) this.canvas.getContext('2d')?.drawImage(image, 0, 0, this.canvas.width, this.canvas.height)
  }

  private async receive(id: string | undefined, index: number, jpeg: ArrayBuffer) {
    const { turn } = this
    if (!turn || turn.id !== id) return
    const picture = await decode(jpeg).catch(() => undefined)
    if (!picture) return
    // The line can end or be stopped while a picture decodes.
    if (this.turn !== turn) return picture.close()
    turn.pictures.set(index, picture)
    turn.changed()
  }

  /** Waits for a safe lead, the deadline, or the host going away. The voice plays in every case. */
  private lead(id: string, samples: Int16Array<ArrayBuffer>, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      const total = Math.ceil((samples.length * 1000) / (RATE * PICTURE_MS))
      const asked = performance.now()
      const pictures = new Map<number, ImageBitmap>()
      const timer = window.setTimeout(resolve, WAIT_MS)
      const changed = () => {
        if (this.online && !enough(pictures.size, total, performance.now() - asked)) return
        window.clearTimeout(timer)
        resolve()
      }
      signal.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer)
          reject(signal.reason)
        },
        { once: true }
      )
      this.turn = { id, pictures, changed }
      this.socket.send(JSON.stringify({ op: 'speech', id, samples: samples.length }))
      this.socket.send(samples)
    })
  }

  async speak(text: string) {
    this.stop()
    const controller = (this.job = new AbortController())
    const { signal } = controller
    const { head, animate } = this.options
    const context = new AudioContext({ sampleRate: RATE })
    const id = crypto.randomUUID()
    let frame = 0
    try {
      await context.resume()
      const audio = await voice({ people: [{ voice: voicesByHead[head] }] }, 0, text, signal)
      const buffer = await context.decodeAudioData(audio)
      signal.throwIfAborted()
      if (this.online) await this.lead(id, pcm16(buffer.getChannelData(0)), signal)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      const ended = new Promise<void>((resolve, reject) => {
        source.onended = () => resolve()
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      const begun = context.currentTime
      source.start(begun)
      animate({ text, start: performance.now(), duration: buffer.duration })
      const draw = () => {
        frame = requestAnimationFrame(draw)
        const pictures = this.turn?.pictures ?? new Map<number, ImageBitmap>()
        const index = pictureFor(pictures, (context.currentTime - begun) * 1000)
        this.show(index === undefined ? undefined : pictures.get(index))
        if (index === undefined) return
        for (const [old, picture] of pictures)
          if (old < index) {
            picture.close()
            pictures.delete(old)
          }
      }
      draw()
      await ended
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      cancelAnimationFrame(frame)
      void context.close()
      // A newer line may already own the canvas.
      if (this.job === controller) this.rest()
    }
  }

  private rest() {
    this.job = undefined
    if (this.turn) {
      if (this.online) this.socket.send(JSON.stringify({ op: 'stop', id: this.turn.id }))
      for (const picture of this.turn.pictures.values()) picture.close()
      this.turn = undefined
    }
    this.options.animate(null)
    this.show(this.online ? this.still : undefined)
  }

  stop() {
    if (!this.job) return
    this.job.abort()
    this.rest()
  }

  /** Resolves once the host knows, because it serves one portrait at a time. */
  readonly gone: Promise<void>

  destroy() {
    this.stop()
    this.online = false
    this.socket.close()
    this.still?.close()
    this.still = undefined
    this.canvas.remove()
  }
}

let current: HostedFace | undefined

export async function openHosted(element: HTMLElement, options: HostedOptions, signal: AbortSignal): Promise<Face> {
  options.status('Loading the model on the render host…')
  // If the new portrait fails, the old one still speaks through the head in the page.
  current?.destroy()
  await current?.gone
  signal.throwIfAborted()
  const face = (current = new HostedFace(element, options, signal))
  try {
    await face.loaded
  } catch (error) {
    face.destroy()
    throw error
  }
  return face
}
