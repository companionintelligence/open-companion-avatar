import type { LineTimings } from '@ci-avatar/core/components/duet'
import gateURL from './handsFree.worklet.ts?worker&url'
import { createJohnEnhancer } from './johnEnhancer'
import { audibleTime, PhonePortrait } from './phonePortrait'
import { ENDPOINT_MS } from './voiceGate'
import { opening, pictureAt } from './clock'
import { MAX_WAIT, PictureTurn, openingExtension, videoLead, type ActorName } from './turn'

export type Phase = 'Connecting' | 'Ready' | 'Opening mic' | 'Listening' | 'Thinking' | 'Speaking' | 'Offline'
export type State = {
  replyMs?: number
  engine?: 'flash' | 'pocket'
  handsFree?: boolean
  phase: Phase
  caption: string
  video: boolean
  idle: boolean
  error: string
}
type Speech = {
  text: string
  rate: number
  seq: number
  pcm: string
  offset: number
  timings: Required<LineTimings>
}
type Line = {
  text: string
  start: number
  offset: number
  duration: number
  timings: Required<LineTimings> & { revision: number }
}
type Packet = Speech & {
  event: string
  engine?: 'flash' | 'pocket'
  code?: string
  id: string
  canInterrupt?: boolean
  pauseRecognition?: boolean
  localDraft?: boolean
  question?: boolean
  renderer?: string
  via?: string
  jpeg: string
  sample?: number
  pts_ms: number
  aperture: number
  frames: number
}

function bytes(data: string) {
  if (!data || data.length > 3000000) throw Error('Invalid media')
  const raw = atob(data),
    result = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i)
  return result
}
const message = 'Connect to the presenter service to start a new conversation.'
// Only the private loopback host may select a dedicated inference worker.
// A query string, a service packet or browser storage cannot change routes.
export function presenterRoute(): 'pool' | 'dedicated' {
  return location.hostname === '127.0.0.1' &&
    document.head.querySelector('meta[name="avatar-live-presenter"][content="enabled"]') &&
    document.head.querySelector('meta[name="avatar-inference"][content="dedicated"]')
    ? 'dedicated'
    : 'pool'
}

// The phone page gets its own private entry marker. A presenter link on the
// normal site must never turn a pool connection into a dedicated one.
export function isPhoneCall() {
  return (
    location.pathname === '/call' &&
    (location.protocol === 'https:' || location.hostname === '127.0.0.1') &&
    !!document.head.querySelector('meta[name="avatar-phone-call"][content="enabled"]')
  )
}

function callProblem(code?: string) {
  switch (code) {
    case 'idle': return 'Call closed after inactivity. Reconnect to start again.'
    case 'busy': return 'The host is busy. Close any other call and reconnect.'
    case 'audio': return 'The host’s voice service is unavailable. Try reconnecting.'
    case 'renderer': return 'The portrait couldn’t load. Try another presenter.'
    case 'model': return 'The host’s local chat model is unavailable. Try reconnecting.'
    default: return 'The call disconnected. Check your private connection and reconnect.'
  }
}

export type CallActor = ActorName | 'mara'
export type CallPreferences = {
  displayName?: string
  voice?: CallActor
  style?: 'warm' | 'bright' | 'calm' | 'direct'
  memory?: string
  photo?: string
  flash?: boolean
  body?: boolean
  clone?: string
}

// A private page can reuse a sleeping, silent renderer during a switch.
// Never persist this capability in a profile, storage, history or the URL.
let phoneVisit: string | undefined

// A rapid switch can leave the page between sockets when the caller hangs up.
export function endPhoneVisit() {
  phoneVisit = undefined
}

export class PresenterSession<A extends CallActor = ActorName> {
  private readonly phone = isPhoneCall()
  private readonly visit = this.phone ? (phoneVisit ??= crypto.randomUUID()) : undefined
  private switching = false
  private readonly route = this.phone ? 'dedicated' : presenterRoute()
  private socket: WebSocket
  private context: AudioContext
  private analyser: AnalyserNode
  private current: State = { phase: 'Connecting', caption: '', video: false, idle: false, error: '' }
  private sink: (s: State) => void
  private actor: A
  private image: HTMLCanvasElement
  private portrait?: HTMLCanvasElement
  private live?: PhonePortrait
  private id = ''
  private primed = false
  private sent = false
  private waiting = false
  private drain?: { id: string; frames: number }
  private disposed = false
  private complete = false
  private rendered = false
  private revision = 0
  private video = new PictureTurn(false)
  private frames: ImageBitmap[] = []
  private gaps: number[] = []
  private buffered = 0
  private line: Line[] = []
  private queue: Speech[] = []
  private framesIn = 0
  private samples = 0
  private previous = -1
  private paintedAt = 0
  private animate = 0
  private backup = 0
  private retired = 0
  private until = 0
  private readonly sources = new Set<AudioBufferSourceNode>()
  private enhancer?: ReturnType<typeof createJohnEnhancer>
  private interruptible = false
  private pauseRecognition = false
  private localDraft = false
  private readonly measure = this.phone && new URLSearchParams(location.search).get('timing') === '1'
  private voiceEnded?: number
  private previews = 0
  private preview?: Int16Array
  private interrupted?: { id: string; frames: number; ack: boolean; spoken: boolean; ended: boolean }
  private lastRetired = ''
  private release = 0
  private readonly voiceFirst: boolean
  private videoCutoff = 0
  private deadline = 0
  private micTimer = 0
  private mic?: MediaStream
  private meter?: AnalyserNode
  private readonly levelData = new Float32Array(512)
  visitorLevel() {
    if (!this.meter || this.current.phase !== 'Listening') return 0
    this.meter.getFloatTimeDomainData(this.levelData)
    let sum = 0
    for (const f of this.levelData) sum += f * f
    this.levelData.fill(0)
    return Math.sqrt(sum / this.levelData.length)
  }
  private recorder?: AudioContext
  private node?: AudioWorkletNode

  constructor(
    actor: A,
    image: HTMLCanvasElement,
    sink: (s: State) => void,
    portrait?: HTMLCanvasElement,
    voiceFirst = false,
    preferences?: CallPreferences,
  ) {
    this.voiceFirst = voiceFirst
    this.actor = actor
    if (!this.phone) this.enhancer = createJohnEnhancer(actor)
    this.image = image
    this.portrait = portrait
    if (this.phone) {
      this.live = new PhonePortrait(
        (jpeg) => createImageBitmap(new Blob([typeof jpeg === 'string' ? bytes(jpeg) : jpeg], { type: 'image/jpeg' })),
        (bitmap) => {
          const ctx = image.getContext('2d')
          if (!ctx) return
          if (image.width !== bitmap.width) image.width = bitmap.width
          if (image.height !== bitmap.height) image.height = bitmap.height
          ctx.drawImage(bitmap, 0, 0)
          if (!this.current.idle) this.update({ idle: true })
        },
      )
    }
    this.sink = sink
    this.context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    this.analyser = this.context.createAnalyser()
    this.analyser.connect(this.context.destination)
    try {
      this.socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/session',
      )
    } catch (error) {
      void this.context.close()
      throw error
    }
    if (this.live) this.socket.binaryType = 'arraybuffer'
    this.socket.onopen = () => {
      if (this.disposed) return
      this.socket.send(
        JSON.stringify({
          op: 'boot',
          visit: this.visit,
          endpointHints: this.phone || undefined,
          binaryPortraits: this.phone || undefined,
          profile: this.phone ? preferences : undefined,
          reducedMotion: this.phone
            ? window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            : undefined,
          name: actor,
          run: 'private-' + crypto.randomUUID(),
          flash: true,
          progressive: true,
        }),
      )
    }
    this.socket.onmessage = (e) => {
      try {
        if (this.live && e.data instanceof ArrayBuffer) {
          if (!this.disposed)
            this.live.binary(e.data, this.sent ? this.id : undefined, this.context.currentTime - this.playbackTime())
          return
        }
        this.receive(JSON.parse(e.data))
      } catch {
        this.fail()
      }
    }
    this.socket.onclose = this.socket.onerror = () => this.fail()
    this.arm()
  }
  get phase() {
    return this.current.phase
  }
  get character() {
    return this.actor
  }
  private arm() {
    clearTimeout(this.deadline)
    this.deadline = window.setTimeout(() => this.fail(), 30000)
  }
  private update(fields: Partial<State>) {
    if (this.disposed) return
    this.current = { ...this.current, ...fields }
    this.sink(this.current)
  }
  private playbackTime() {
    return this.phone ? audibleTime(this.context) : this.context.currentTime
  }
  private cue(t = this.playbackTime()) {
    return this.line.find((row) => row.start <= t && t < row.start + row.duration)
  }
  get active(): 0 | undefined {
    return this.cue() ? 0 : undefined
  }
  speech() {
    return {
      actions: {
        getAnalyser: () => this.analyser,
        getCurrentSpeechInfo: () => {
          const c = this.cue()
          return {
            text: c?.text ?? '',
            duration: c?.duration ?? 0,
            startTime: c?.start ?? 0,
            audioContext: this.context,
          }
        },
        getSpeechTimings: () => this.cue()?.timings ?? null,
      },
    }
  }
  private ready() {
    if (this.current.phase === 'Connecting' && this.primed && this.id) {
      clearTimeout(this.deadline)
      this.update({ phase: 'Ready' })
    }
  }
  private async cachePortrait(p: Packet) {
    // The worker seeds silent and spoken inference from the same reference.
    // Hold that first neutral image instead of looping a short motion clip.
    const target = this.portrait
    if (
      !target ||
      this.current.idle ||
      !this.id ||
      p.id !== this.id ||
      this.video.mode !== 'pending' ||
      p.seq !== 0 ||
      p.pts_ms !== 0
    )
      return
    let bitmap: ImageBitmap | undefined
    try {
      bitmap = await createImageBitmap(new Blob([bytes(p.jpeg)], { type: 'image/jpeg' }))
      if (this.disposed || this.id !== p.id || this.video.mode !== 'pending' || this.current.idle) return
      if (!bitmap.width || !bitmap.height || bitmap.width > 2048 || bitmap.height > 2048) return
      const context = target.getContext('2d')
      if (!context) return
      target.width = bitmap.width
      target.height = bitmap.height
      context.drawImage(bitmap, 0, 0)
      this.update({ idle: true })
    } catch {
      // Optional artwork has no effect on the voice or the live decoder.
    } finally {
      bitmap?.close()
    }
  }
  private validateFrame(p: Packet, index: number) {
    if (p.seq !== index || p.pts_ms !== 40 * p.seq || p.seq > 1500) throw Error()
  }
  private receive(p: Packet) {
    if (this.disposed) return
    if (p.event === 'endpoint') {
      if (
        this.localDraft &&
        !this.sent &&
        p.id === this.id &&
        p.seq === this.previews &&
        this.current.phase === 'Listening' &&
        this.preview
      ) {
        this.node?.port.postMessage({
          completed: this.preview.length,
          ...(p.question === true && { question: true }),
        })
      }
      return
    }
    if (p.event === 'failure') return this.fail(p.code)
    if (this.live && p.event === 'portrait') {
      if (p.id === undefined && p.sample === undefined) this.live.push(p.jpeg)
      else if (this.sent && p.id === this.id && p.sample !== undefined)
        this.live.push(p.jpeg, p.sample, this.context.currentTime - this.playbackTime())
      return
    }
    if (p.event === 'intro') {
      if (this.primed || p.via !== this.route) throw Error()
      if (this.phone && (p.engine === 'flash' || p.engine === 'pocket')) this.update({ engine: p.engine })
      this.interruptible = p.canInterrupt === true
      this.pauseRecognition = this.phone && p.pauseRecognition === true
      this.localDraft = this.pauseRecognition && p.localDraft === true
      this.primed = true
      this.ready()
      return
    }
    if (p.id && p.id === this.lastRetired) return
    const old = this.interrupted
    if (old) {
      // Never play the tail of an interrupted utterance. A legacy server
      // serializes turns, so drain its remaining media without decoding.
      if (p.event !== 'spoken' && p.id && p.id !== old.id) return
      if (old.ack) {
        if (p.event !== 'interrupted' || p.id !== old.id) return
      } else {
        if (p.event === 'spoken') old.spoken = true
        if (p.event === 'frame') this.validateFrame(p, old.frames++)
        if (p.event === 'end') {
          if (old.frames !== p.frames) throw Error()
          old.ended = true
        }
        if (!old.spoken || !old.ended) return
      }
      this.interrupted = undefined
      this.lastRetired = old.id
      if (this.current.phase !== 'Thinking') clearTimeout(this.deadline)
      if (this.current.phase === 'Listening' || this.current.phase === 'Thinking') this.reserve()
      return
    }
    if (p.event === 'ready') {
      if (!p.id || this.id || this.waiting || (this.phone && p.renderer !== 'gaussian')) throw Error()
      this.previews = 0
      this.id = p.id
      this.video = new PictureTurn(p.renderer !== 'gaussian', this.voiceFirst)
      if (this.pending) {
        const question = this.pending
        this.pending = undefined
        this.send(question)
      } else this.ready()
      return
    }
    if (p.event === 'idle') {
      void this.cachePortrait(p)
      return
    }
    if (p.event === 'frame' || p.event === 'end') {
      if (this.drain) {
        // Still count late packets so a truncated stream fails closed. They
        // cannot enter the decoder or own the next microphone.
        if (p.id && p.id !== this.drain.id) return
        if (p.event === 'frame') {
          this.validateFrame(p, this.drain.frames++)
          return
        }
        if (p.frames !== this.drain.frames) throw Error()
        this.drain = undefined
        if (this.current.phase !== 'Thinking') clearTimeout(this.deadline)
        if (this.current.phase === 'Listening' || this.current.phase === 'Thinking') this.reserve()
        return
      }
      if (p.id && p.id !== this.id) return
    }
    // Older servers put the Hub receipt ID on spoken. Only the frame stream
    // and interruption acknowledgement are keyed by the renderer reservation.
    if (p.event !== 'spoken' && p.id && p.id !== this.id) return
    if (!this.sent) throw Error()
    if (this.phone && p.event === 'unheard' && p.id === this.id && !this.samples) {
      this.reset()
      if (this.current.handsFree && this.node) {
        this.node.port.postMessage('clear')
        this.beginListening()
      } else this.update({ phase: 'Ready', error: 'I couldn’t hear that. Try speaking again or type a message.' })
      return
    }
    if (p.event === 'heard') {
      this.update({ caption: p.text })
      return
    }
    if (p.event === 'frame') {
      this.validateFrame(p, this.framesIn++)
      if (this.video.mode === 'gaussian' || p.seq < this.retired) return
      const frames = this.frames
      this.gaps[p.seq] = opening(p.aperture, this.actor)
      void createImageBitmap(new Blob([bytes(p.jpeg)], { type: 'image/jpeg' }))
        .then((bitmap) => {
          if (
            this.disposed ||
            this.frames !== frames ||
            this.video.mode === 'gaussian' ||
            p.seq < this.retired
          ) {
            bitmap.close()
            return
          }
          frames[p.seq] = bitmap
          while (frames[this.buffered]) this.buffered++
          if (this.video.mode === 'pending') this.play()
        })
        .catch(() => {
          if (this.frames === frames && !this.disposed && p.seq >= this.retired) {
            this.video.mode = 'gaussian'
            this.play()
          }
        })
      return
    }
    if (p.event === 'end') {
      if (p.frames !== this.framesIn) throw Error()
      this.rendered = true
      this.play()
      return
    }
    if (p.event === 'speech') {
      if (
        this.complete ||
        p.seq !== this.line.length + this.queue.length ||
        p.rate !== 24000 ||
        !Array.isArray(p.timings?.visemes)
      )
        throw Error()
      this.queue.push(p)
      if (!p.seq && this.video.mode === 'pending') {
        // With speech priority, start on the local face at the first PCM.
        // If video is ready already, retain frame zero without an extra wait.
        if (this.voiceFirst) return this.play(true)
        // A slow speech response has already spent part of the turn budget.
        // Count from Send, including time spent waiting for a pending ID.
        const remaining = () => Math.max(0, this.videoCutoff - performance.now())
        if (!remaining()) return this.play(true)
        const ctx = this.context
        this.videoCutoff += openingExtension(remaining(), (ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0))
        this.release = window.setTimeout(() => {
          // A split burst can get one extension, within the same deadline.
          const grace = this.buffered ? Math.min(200, remaining()) : 0
          if (grace) this.release = window.setTimeout(() => this.play(true), grace)
          else this.play(true)
        }, Math.min(MAX_WAIT, remaining()))
      }
      this.play()
      return
    }
    if (p.event === 'spoken') {
      this.complete = true
      return
    }
    throw Error()
  }
  private play(expired = false) {
    if (this.disposed) return
    // Playback can run from a timer or an image decoder as well as the socket.
    // All three must fail closed on invalid PCM or a rejected audio schedule.
    try {
      this.schedule(expired)
    } catch {
      this.fail()
    }
  }
  private draw(index: number) {
    const frame = this.frames[index]
    if (!frame || this.previous === index) return
    const source = this.enhancer?.render(frame, index) ?? frame
    if (this.image.width !== source.width) this.image.width = source.width
    if (this.image.height !== source.height) this.image.height = source.height
    const canvas = this.image.getContext('2d')
    if (!canvas) {
      this.video.mode = 'gaussian'
      return
    }
    canvas.drawImage(source, 0, 0)
    this.previous = index
    this.paintedAt = this.context.currentTime
  }
  private finishedPainting() {
    // The last source frame can overlap the voice by a single sample. Give
    // the final one or two frames a paint interval without stretching audio
    // or replaying a stale backlog after a stall.
    const now = this.context.currentTime
    const remaining = this.framesIn - 1 - this.previous
    if (
      !this.current.video ||
      this.video.mode !== 'video' ||
      this.previous < 0 ||
      remaining > 2 ||
      now - this.until >= 0.08
    )
      return true
    if (now - this.paintedAt < 0.024) return false
    if (!remaining) return true
    this.draw(this.previous + 1)
    return false
  }
  private schedule(expired: boolean) {
    const ctx = this.context
    const decoded = this.rendered && this.buffered === this.framesIn
    // A contiguous pair establishes a real, moving opening. Near the
    // deadline use that pair immediately, even if a third JPEG is delayed.
    const pairReady = this.buffered >= 2 && this.videoCutoff - performance.now() <= 150
    if (!this.queue.length || this.video.choose(this.buffered, expired || pairReady, decoded) === 'pending') return
    clearTimeout(this.release)
    while (this.queue.length) {
      const p = this.queue.shift()!
      const raw = new Int16Array(bytes(p.pcm).buffer)
      if (p.offset !== this.samples || !raw.length || this.samples + raw.length > 24000 * 60) throw Error()
      const audio = ctx.createBuffer(1, raw.length, 24000)
      const channel = audio.getChannelData(0)
      for (let i = 0; i < raw.length; i++) channel[i] = raw[i] / 32768
      const source = ctx.createBufferSource()
      source.buffer = audio
      source.connect(this.analyser)
      if (!this.line.length) {
        // Paint frame zero and expose the canvas before setting the audio
        // clock. A delayed first animation callback must not skip the opening.
        if (this.video.mode === 'video') this.draw(0)
        if (this.video.mode === 'video') {
          this.update({ video: true })
          if (this.disposed) return
          const lead = videoLead(raw.length, !this.complete && !this.queue.length)
          // A short first phrase must not spend its 150 ms reserve twice.
          // Retain at least one frame of visible preroll before speech.
          const available = 0.045 + Math.max(0, this.videoCutoff - performance.now()) / 1000
          this.until = ctx.currentTime + Math.min(lead, available)
        } else {
          // Gaussian renderers start on the audio callback itself. Pocket
          // can instead be up to 18 ms ahead of the planned capture.
          const direct = this.localDraft && this.actor !== 'mara'
          this.until = ctx.currentTime + (direct ? 0.012 : 0.025)
        }
        this.requestPaint()
      }
      const start = Math.max(this.until, ctx.currentTime + 0.012)
      this.line.push({
        text: p.text,
        start,
        duration: audio.duration,
        offset: this.samples / 24000,
        timings: { ...p.timings, revision: ++this.revision },
      })
      this.sources.add(source)
      source.onended = () => this.sources.delete(source)
      source.start(start)
      if (this.voiceEnded !== undefined && !p.offset) {
        const onset = raw.findIndex((sample) => Math.abs(sample) > 160)
        if (onset >= 0) {
          const ms = performance.now() - this.voiceEnded + (start - ctx.currentTime) * 1000 + onset / 24
          this.update({ replyMs: Math.round(ms) })
        }
        this.voiceEnded = undefined
      }
      this.samples += raw.length
      this.until = start + audio.duration
      this.arm()
    }
  }
  private requestPaint() {
    this.animate = requestAnimationFrame(this.tick)
    // A busy 3D view can slow rAF below the stream's 25 Hz. Give each
    // foreground paint one deadline. The audio clock still selects the
    // image and draw() suppresses repeats.
    if (this.video.mode === 'gaussian' || document.hidden) return
    this.backup = window.setTimeout(() => {
      if (this.disposed || document.hidden) return
      cancelAnimationFrame(this.animate)
      this.tick()
    }, 20)
  }
  // Number of source samples played by this point on the device clock.
  // Pauses between separately scheduled phrases consume no source samples.
  private heardSamples(now: number) {
    for (let i = this.line.length - 1; i >= 0; i--) {
      const line = this.line[i]
      if (now < line.start) continue
      const seconds = line.offset + Math.min(now - line.start, line.duration)
      return Math.min(this.samples, Math.round(seconds * 24000))
    }
    return 0
  }
  private tick = () => {
    clearTimeout(this.backup)
    if (this.disposed) return
    const now = this.playbackTime()
    const c = this.cue(now)
    if (this.live) {
      // Allow a late closing pose during a gap, but never borrow the next
      // phrase's opening. Age pictures by real playback time, including gaps.
      const heard = this.heardSamples(now)
      const end = c ? Math.round((c.offset + c.duration) * 24000) : heard
      this.live.paint(Math.min(heard, end - 1), this.heardSamples(now - 0.12))
    }
    if (c) {
      const elapsed = 1000 * (c.offset + now - c.start)
      const i = Math.floor(elapsed / 40)
      // Release images older than the two-frame correction window even if
      // some decodes are still pending. A late decoder closes its own bitmap.
      // Count contiguous images only from the live window, so a stale promise
      // cannot block the entire remaining stream.
      while (this.retired < i - 2) this.frames[this.retired++]?.close()
      this.buffered = Math.max(this.buffered, Math.min(this.retired, this.framesIn))
      while (this.frames[this.buffered]) this.buffered++
      let show = this.video.tick(i, this.buffered, this.rendered && this.buffered === this.framesIn)
      if (show) {
        const j = pictureAt(elapsed, this.buffered, this.gaps, this.line, this.previous)
        this.draw(j)
        show = this.video.mode === 'video'
      }
      if (this.current.handsFree && this.current.phase !== 'Speaking') this.node?.port.postMessage('playing')
      if (this.current.caption !== c.text || this.current.phase !== 'Speaking' || this.current.video !== show)
        this.update({ phase: 'Speaking', caption: c.text, video: show })
    }
    const pastEnd = now - this.until
    if (this.complete && pastEnd >= 0 && (this.rendered ? this.finishedPainting() : pastEnd >= 0.08)) {
      // Never leave the visitor stuck in Speaking while old JPEGs arrive.
      // Keep the existing transport deadline and wait for end before asking
      // the single-stream worker for another ID.
      if (!this.rendered) this.drain = { id: this.id, frames: this.framesIn }
      this.reset()
      if (this.current.handsFree && this.node) {
        this.node.port.postMessage('clear')
        this.beginListening()
      } else this.update({ phase: 'Ready', video: false })
      return
    }
    this.requestPaint()
  }
  private stopAudio() {
    clearTimeout(this.release)
    clearTimeout(this.backup)
    cancelAnimationFrame(this.animate)
    for (const source of this.sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    this.sources.clear()
  }
  private cancelReply() {
    this.stopAudio()
    this.pending = undefined
    if (!this.sent) return
    const heardSamples = this.heardSamples(this.playbackTime())
    const id = this.id
    const ack = this.interruptible
    if (ack || !this.complete || !this.rendered)
      this.interrupted = { id, frames: this.framesIn, ack, spoken: this.complete, ended: this.rendered }
    else this.lastRetired = id
    this.reset()
    if (this.interrupted) this.arm()
    if (ack) this.socket.send(JSON.stringify({ op: 'interrupt', id, heardSamples }))
  }
  interrupt() {
    if (this.disposed || !['Speaking', 'Thinking'].includes(this.current.phase)) return
    this.releaseMic()
    try {
      this.cancelReply()
      if (!this.drain && !this.interrupted) clearTimeout(this.deadline)
      this.update({ phase: 'Ready', caption: '', video: false, handsFree: false })
    } catch {
      this.fail()
    }
  }
  private reset() {
    this.live?.reset(this.disposed || !!this.interrupted)
    this.enhancer?.reset()
    this.frames.slice(this.retired).forEach((f) => f?.close())
    this.retired = 0
    this.frames = []
    this.gaps = []
    this.framesIn = this.samples = this.buffered = 0
    this.line = []
    this.queue = []
    this.sent = this.complete = this.rendered = false
    this.previous = -1
    this.id = ''
    this.waiting = true
    if (!this.drain && !this.interrupted) clearTimeout(this.deadline)
  }
  private beginListening() {
    this.reserve()
    this.voiceEnded = undefined
    this.update({ phase: 'Listening', caption: '', video: false })
    clearTimeout(this.micTimer)
    // VoiceGate bounds each utterance to 19 s. Silence does not consume
    // that budget. The private gateway closes idle calls after 3 minutes.
    if (this.phone && this.current.handsFree) return
    this.micTimer = window.setTimeout(() => {
      this.discard()
      this.update({ error: 'Recording discarded after 19 seconds. Ask a shorter question.' })
    }, 19000)
  }
  async listen(handsFree = false) {
    if (this.current.phase !== 'Ready' || this.disposed) return
    this.update({ phase: 'Opening mic', error: '', caption: '', handsFree })
    let capture: AudioContext | undefined
    try {
      capture = this.recorder = new AudioContext({ sampleRate: 16000 })
      const permission = navigator.mediaDevices.getUserMedia({
        audio: handsFree ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : true,
      })
      const init = Promise.all([
        this.context.resume(),
        capture.resume(),
        capture.audioWorklet.addModule(handsFree ? gateURL : '/story-mic.js'),
      ])
      const [stream] = await Promise.all([
        permission.then((s) => {
          if (this.disposed || this.recorder !== capture) s.getTracks().forEach((t) => t.stop())
          else this.mic = s
          return s
        }),
        init,
      ])
      if (this.disposed || this.recorder !== capture) return
      const node = (this.node = new AudioWorkletNode(
        capture,
        handsFree ? 'presenter-hands-free' : 'story-mic',
      ))
      const input = capture.createMediaStreamSource(stream)
      input.connect(node)
      this.meter = capture.createAnalyser()
      this.meter.fftSize = this.levelData.length
      input.connect(this.meter)
      node.connect(capture.destination)
      const stop = () => {
        if (!this.disposed && this.node === node) {
          this.discard()
          this.update({ error: 'Microphone stopped. Reopen it to continue.' })
        }
      }
      node.onprocessorerror = stop
      for (const t of stream.getTracks()) t.addEventListener?.('ended', stop, { once: true })
      if (handsFree && this.pauseRecognition) node.port.postMessage(this.localDraft ? 'draft' : 'preview')
      if (handsFree && this.measure) node.port.postMessage('measure')
      node.port.onmessage = ({ data }) => {
        if (this.disposed || this.node !== node) return
        if (handsFree && data === 'resume') {
          try {
            this.forgetPreview()
          } catch {
            this.fail()
          }
          return
        }
        if (data?.preview instanceof Int16Array) {
          const clip = data.preview
          if (
            !handsFree ||
            !this.pauseRecognition ||
            this.current.phase !== 'Listening' ||
            !this.id ||
            this.sent ||
            this.previews >= 3 ||
            clip.length < 4000 ||
            clip.length > 160000 ||
            this.socket.bufferedAmount > 0
          )
            return
          try {
            this.forgetPreview()
            this.preview = clip
            this.socket.send(
              JSON.stringify({
                op: 'preview',
                id: this.id,
                seq: ++this.previews,
                draft: this.localDraft || undefined,
              })
            )
            this.socket.send(clip)
          } catch {
            this.fail()
          }
          return
        }
        if (handsFree && data === 'onset') {
          if (this.current.phase === 'Speaking') {
            try {
              this.cancelReply()
              // Preserve the worklet's pre-roll, including initial consonants.
              node.port.postMessage('listening')
              this.beginListening()
            } catch {
              this.fail()
            }
          }
          return
        }
        if (handsFree && this.measure && data?.recording instanceof Int16Array) {
          // Capture and playback have independent clocks. Convert the
          // measured silence and any worklet dispatch delay to wall time.
          const dispatch = data.end ? Math.max(0, capture!.currentTime * 16000 - data.end) : 0
          this.voiceEnded = performance.now() - (data.quiet + dispatch) / 16
          data = data.recording
        }
        if (!(data instanceof Int16Array) || data.length < 4000 || data.length > 320000) {
          this.discard()
          this.update({ error: 'Ask a question between one and nineteen seconds long.' })
          return
        }
        if (!handsFree) this.releaseMic()
        else {
          if (this.current.phase !== 'Listening') return
          clearTimeout(this.micTimer)
          this.startThinking(true)
        }
        try {
          this.send(data)
        } catch {
          this.fail()
        }
      }
      // Overlap the follow-up renderer handshake with the visitor's speech.
      // Reserve the turn only after permission. A discard or a short question
      // leaves this empty reservation for the next attempt, even mid-flight.
      try {
        this.beginListening()
      } catch {
        this.fail()
        return
      }
    } catch {
      if (this.recorder !== capture) return
      this.releaseMic()
      this.update({ phase: 'Ready', handsFree: false, error: 'Check microphone access and try again.' })
    }
  }
  private startThinking(handsFree: boolean) {
    // Leave room for the audio queue, the output device and turn detection.
    // The local head can speak first and yield to the stream once it catches up.
    this.videoCutoff = this.voiceFirst ? 0 : performance.now() + 1600 - (handsFree ? ENDPOINT_MS : 0)
    this.update({ phase: 'Thinking' })
    this.arm()
  }
  sendMic() {
    if (this.current.phase !== 'Listening' || this.current.handsFree) return
    clearTimeout(this.micTimer)
    this.startThinking(false)
    this.node?.port.postMessage('finish')
  }
  discard() {
    if (!this.mic && !this.recorder) return
    this.releaseMic()
    if (this.current.handsFree && this.current.phase === 'Thinking' && this.pending) this.pending = undefined
    if (!this.sent) {
      if (!this.drain && !this.interrupted) clearTimeout(this.deadline)
      this.update({ phase: 'Ready', handsFree: false })
    } else this.update({ handsFree: false })
  }
  private reserve() {
    if (!this.waiting || this.drain || this.interrupted) return
    this.socket.send(JSON.stringify({ op: 'next' }))
    this.waiting = false
  }
  ask(input: string) {
    const text = input.trim()
    if (!this.phone || this.disposed || this.current.phase !== 'Ready' || !text || text.length > 500) return
    try {
      void this.context.resume().catch(() => this.fail())
      this.update({ error: '', caption: text })
      this.startThinking(false)
      this.reserve()
      this.send(text)
    } catch {
      this.fail()
    }
  }
  private send(question: Int16Array | string) {
    if (!this.id) {
      this.pending = question
      return
    }
    // Ordered WebSocket packets bind a pause and its PCM to this reservation.
    // Never reuse recognition for a changed or resumed utterance.
    const same =
      this.preview &&
      typeof question !== 'string' &&
      this.preview.length === question.length &&
      this.preview.every((x, i) => x === question[i])
    if (!same) this.forgetPreview()
    this.preview = undefined
    this.sent = true
    this.rendered = this.video.mode === 'gaussian'
    if (same) this.socket.send(JSON.stringify({ op: 'confirm', id: this.id, seq: this.previews }))
    else
      this.socket.send(
        typeof question === 'string' ? JSON.stringify({ op: 'ask', text: question }) : question
      )
  }
  private pending?: Int16Array | string
  private forgetPreview() {
    if (!this.preview) return
    this.preview = undefined
    if (!this.disposed) this.socket.send(JSON.stringify({ op: 'forget', id: this.id, seq: this.previews }))
  }
  private releaseMic() {
    this.voiceEnded = undefined
    try {
      this.forgetPreview()
    } catch {
      this.fail()
    }
    clearTimeout(this.micTimer)
    this.mic?.getTracks().forEach((t) => t.stop())
    this.mic = undefined
    this.meter = undefined
    this.node?.disconnect()
    this.node = undefined
    void this.recorder?.close()
    this.recorder = undefined
  }
  private fail(code?: string) {
    if (this.disposed) return
    const error = this.phone ? callProblem(code) : message
    this.update({ phase: 'Offline', caption: '', error, video: false, handsFree: false })
    this.close()
  }
  park() {
    if (this.disposed) return
    this.switching = !!this.visit
    if (this.visit && this.socket.readyState === 1) {
      try {
        this.socket.send(JSON.stringify({ op: 'park' }))
      } catch {
        // A lost socket cannot reserve a camera.
      }
    }
    this.close()
  }
  close() {
    if (this.disposed) return
    if (!this.switching && this.visit === phoneVisit) endPhoneVisit()
    this.disposed = true
    this.stopAudio()
    clearTimeout(this.deadline)
    this.releaseMic()
    this.reset()
    this.enhancer?.dispose()
    this.drain = undefined
    this.interrupted = undefined
    this.pending = undefined
    this.socket.close()
    void this.context.close()
  }
}
