import { apiUrl } from '@ci-avatar/core/apiBase'
import { CATALOG, findBuild, type HostHardware } from '@ci-avatar/neural'
import { measureLips } from '../presenter/measureLips'
import { voice, warmVoices } from '../ensemble/voices'
import { CapabilityError, type Face, type SpeechClip } from './pocket'
import { voicesByHead, type Speech } from './voice'

/** scripts/neural-host listens here when it runs on the visitor's own computer. */
const LOCAL = 'http://127.0.0.1:18970/neural/'
/** The host that answered last. The app's own server can pass a request on to one (apps/proxy/src/routes/neural.ts). */
let base = LOCAL
const RATE = 24_000
const PICTURE_MS = 40
/** FlashHead produces pictures in blocks. Give it the next part of a line while the Gaussian
 * head speaks the opening. Keep offsets on the same 25 Hz grid as the returned pictures. */
const LEAD_MS = 1200
const MIN_JOIN_MS = 520
/** After starvation, wait for most of a 24-frame render block before switching back. */
const RECOVERY_MS = 800
const SAMPLES_PER_FRAME = (RATE * PICTURE_MS) / 1000
/** A non-progressive renderer (Ditto) may still ask for a buffered start. */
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
  for (
    let index = Math.floor(elapsedMs / PICTURE_MS);
    index >= 0 && elapsedMs - index * PICTURE_MS <= STALE_MS;
    index--
  )
    if (pictures.has(index)) return index
  return undefined
}

/** Drop the past on the way out, too. A worker which becomes ready mid-line must not
 * spend the whole turn drawing words the visitor has already heard. */
export function flashStart(elapsedMs: number, length: number, leadMs: number): number | undefined {
  const offset = Math.ceil((elapsedMs + leadMs) / PICTURE_MS)
  // Don't flash a new face for only a fraction of a word, or exceed the host's 30s limit.
  const remaining = length - offset * SAMPLES_PER_FRAME
  return remaining >= (MIN_JOIN_MS / PICTURE_MS) * SAMPLES_PER_FRAME && remaining <= RATE * 30 ? offset : undefined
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
  appendable?: boolean
}

interface Turn {
  id: string
  offset: number
  pictures: Map<number, ImageBitmap>
  changed(): void
  recovering?: boolean
  next?: { audio: ArrayBuffer; buffer: AudioBuffer; startSample: number; more: boolean }
}

export type Renderer = 'Gaussian · connecting' | 'Gaussian · FlashHead ready' | 'Gaussian · offline' | 'FlashHead'

export interface HostedOptions {
  renderer?(state: Renderer): void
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
  private leadMs = LEAD_MS
  private appendable = false
  private displayed?: ImageBitmap
  readonly usesPhonon = true
  readonly automatic: boolean
  readonly loaded: Promise<void>

  constructor(element: HTMLElement, options: HostedOptions, signal: AbortSignal) {
    this.options = options
    this.automatic = findBuild(CATALOG, options.build)?.plugin.id === 'flashhead'
    this.canvas.hidden = true
    if (this.automatic) this.canvas.classList.add('nw-flash')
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
        if (!this.online) return
        this.online = false
        this.clearTurn()
        this.show(undefined)
        if (this.automatic) options.renderer?.('Gaussian · offline')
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
        if (op === 'ready') {
          this.appendable = this.automatic && this.header?.appendable === true
          void decode(data).then(
            (still) => {
              window.clearTimeout(timer)
              if (!this.online || signal.aborted) return still.close()
              this.canvas.width = this.canvas.height = side ?? still.width
              this.still = still
              if (this.automatic) options.renderer?.('Gaussian · FlashHead ready')
              else this.show(still)
              resolve()
            },
            () => fail('The render host sent a portrait this browser can’t read.')
          )
        }
      }
    })
  }

  private show(image: ImageBitmap | undefined) {
    // Display refresh can run at 120 Hz. Paint a 25 Hz picture only once.
    if (this.displayed === image) return
    this.displayed = image
    if (this.automatic && this.online && this.canvas.hidden === !!image)
      this.options.renderer?.(image ? 'FlashHead' : 'Gaussian · FlashHead ready')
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
    index += turn.offset
    turn.pictures.get(index)?.close()
    turn.pictures.set(index, picture)
    turn.changed()
  }

  private clearTurn() {
    const turn = this.turn
    if (!turn) return
    this.turn = undefined
    for (const picture of turn.pictures.values()) picture.close()
    turn.changed()
  }

  private flash(id: string, buffer: AudioBuffer, elapsedMs: number, following?: SpeechClip) {
    if (!this.online || !this.still || this.turn || this.socket.readyState !== WebSocket.OPEN) return
    const offset = flashStart(elapsedMs, buffer.length, this.leadMs)
    if (offset === undefined) return
    const samples = pcm16(buffer.getChannelData(0).subarray(offset * SAMPLES_PER_FRAME))
    const asked = performance.now()
    const pictures = new Map<number, ImageBitmap>()
    // A fast first block doesn't guarantee an uninterrupted stream. Leave a small
    // buffer for the next block and retain the measured lead when a turn stalls.
    let measured = false
    const changed = () => {
      if (measured || !pictures.size) return
      measured = true
      // The four-step 24-frame ROCm worker needs one block of lead, even after a fast first batch.
      const floor = this.options.build === 'flashhead-rocm-384' ? 25 * PICTURE_MS : 640
      this.leadMs = Math.min(2400, Math.max(floor, performance.now() - asked + 5 * PICTURE_MS))
    }
    const turn = (this.turn = { id, offset, pictures, changed })
    try {
      this.socket.send(JSON.stringify({ op: 'speech', id, samples: samples.length, more: !!following }))
      this.socket.send(samples)
      return turn
    } catch {
      // The local source is already playing. Never restart it on a lost connection.
      this.socket.close()
    }
  }

  /** Append only the next generated clip, while this clip plays. An interrupted
   * turn can finish decoding, but must neither send nor display another frame. */
  private async append(turn: Turn, clip: SpeechClip, context: AudioContext, startSample: number) {
    const audio = await clip.wav
    if (!audio || this.turn !== turn) return
    // Keep the original available for ordinary playback if the host disconnects.
    const buffer = await context.decodeAudioData(audio.slice(0))
    const total = startSample + buffer.length - turn.offset * SAMPLES_PER_FRAME
    if (this.turn !== turn || !buffer.length || total > 30 * RATE || this.socket.readyState !== WebSocket.OPEN) return
    const samples = pcm16(buffer.getChannelData(0))
    const more = !!clip.next
    this.socket.send(JSON.stringify({ op: 'append', id: turn.id, samples: samples.length, more }))
    this.socket.send(samples)
    turn.next = { audio, buffer, startSample, more }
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
      this.turn = { id, offset: 0, pictures, changed }
      this.socket.send(JSON.stringify({ op: 'speech', id, samples: samples.length }))
      this.socket.send(samples)
    })
  }

  async speak(text: string, prepared?: ArrayBuffer, following?: SpeechClip) {
    // Identity, not text equality, joins a prepared clip to the preceding voice.
    const next = prepared && this.turn?.next?.audio === prepared ? this.turn.next : undefined
    if (next && this.turn) this.turn.next = undefined
    else this.stop()
    const controller = (this.job = new AbortController())
    const { signal } = controller
    const { head, animate } = this.options
    const context = new AudioContext({ sampleRate: RATE })
    const id = crypto.randomUUID()
    let frame = 0
    let finished = false
    try {
      await context.resume()
      const audio = prepared ?? await voice({ people: [{ voice: voicesByHead[head] }] }, 0, text, signal)
      const buffer = next?.buffer ?? await context.decodeAudioData(audio)
      signal.throwIfAborted()
      if (!this.automatic && this.online) await this.lead(id, pcm16(buffer.getChannelData(0)), signal)
      signal.throwIfAborted()
      const lips = this.automatic ? measureLips(text, buffer) : undefined
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      const ended = new Promise<void>((resolve, reject) => {
        source.onended = () => resolve()
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      const begun = context.currentTime
      source.start(begun)
      animate({ text, start: performance.now(), duration: buffer.duration, lips })
      const startSample = next?.startSample ?? 0
      const endSample = startSample + buffer.length
      const more = !next || next.more ? following : undefined
      const prepare = (turn: Turn) => {
        // Lookahead is optional. Playback must never wait for it or depend on its success.
        if (more && this.appendable) void this.append(turn, more, context, endSample).catch(() => {})
      }
      if (next && this.turn) prepare(this.turn)
      const draw = () => {
        frame = requestAnimationFrame(draw)
        const local = (context.currentTime - begun) * 1000
        const elapsed = (startSample * 1000) / RATE + local
        if (this.automatic && !next && !(following && !this.appendable && buffer.duration < 4)) {
          const started = this.flash(id, buffer, local, this.appendable ? more : undefined)
          if (started) prepare(started)
        }
        const turn = this.turn
        if (!turn) return
        const { pictures } = turn
        const index = pictureFor(pictures, elapsed)
        const remaining = (buffer.duration + (turn.next?.buffer.duration ?? 0)) * 1000 - local
        let ready = index !== undefined
        if (this.automatic && !this.canvas.hidden && !ready) turn.recovering = true
        if (this.automatic && this.canvas.hidden && index !== undefined) {
          // Enter quickly on the first three pictures. After a stall, a partial block
          // would flash the face briefly before starving again. Check for holes even
          // when JPEG decoding finishes out of order, including across appended clips.
          ready = remaining >= MIN_JOIN_MS
          const until = turn.recovering
            ? Math.ceil((elapsed + Math.min(RECOVERY_MS, remaining)) / PICTURE_MS)
            : index + 3
          for (let i = index + 1; ready && i < until; i++) ready = pictures.has(i)
          if (ready) turn.recovering = false
        }
        if (this.automatic && ready)
          this.canvas.style.opacity = remaining < 80 ? String(Math.max(0, remaining / 80)) : ''
        this.show(ready && index !== undefined ? pictures.get(index) : undefined)
        for (const [old, picture] of pictures)
          if (old * PICTURE_MS < elapsed - STALE_MS || (index !== undefined && old < index)) {
            picture.close()
            pictures.delete(old)
          }
      }
      draw()
      await ended
      finished = true
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      cancelAnimationFrame(frame)
      void context.close()
      // A newer line may already own the canvas.
      if (this.job === controller) {
        if (finished && this.turn?.next) {
          // Normally consumed in the next microtask. Do not leave a paused
          // queue holding an abandoned frame or an open server request.
          window.setTimeout(() => {
            if (this.job === controller) this.rest()
          }, PICTURE_MS)
        } else this.rest()
      }
    }
  }

  private rest() {
    this.job = undefined
    if (this.turn) {
      if (this.online && this.socket.readyState === WebSocket.OPEN)
        this.socket.send(JSON.stringify({ op: 'stop', id: this.turn.id }))
      this.clearTurn()
    }
    this.options.animate(null)
    this.show(this.online && !this.automatic ? this.still : undefined)
  }

  stop() {
    if (!this.job) return
    this.job.abort()
    this.rest()
  }

  /** Resolves once the host knows, because it serves one portrait at a time. */
  readonly gone: Promise<void>

  disconnect() {
    this.socket.close()
  }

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
  if (face.automatic) {
    // This portrait always uses local synthesis. Overlap its static model load
    // with the host connection rather than charging the first spoken answer.
    void warmVoices({ people: [{ voice: voicesByHead[options.head] }] }).catch(() => {})
    // The matching local head is usable even if the host is still warming up or busy.
    options.renderer?.('Gaussian · connecting')
    void face.loaded.catch(() => face.disconnect())
    return face
  }
  try {
    await face.loaded
  } catch (error) {
    face.destroy()
    throw error
  }
  return face
}
