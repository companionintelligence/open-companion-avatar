// A private, consented remote render track. This module never requests camera
// access, negotiates credentials or owns peer connections or audio playback.
import { stamp, readStamp } from './loopback.mjs'

const size = 448,
  header = 32,
  radix = 253,
  period = 40
const tagOk = (tag) => Number.isInteger(tag) && tag >= 1 && tag <= 254
const validSeq = (n) => Number.isInteger(n) && n >= 0 && n < 1500

// Preserve all 448x448 source pixels. The sender's 448x480 track carries a
// cropped-off 32-pixel top strip. A fresh tag belongs to one utterance only.
// Track restart rather than recycling tags prevents stale pictures rejoining.
export function writePortrait(context, tag, index, source) {
  if (
    context.canvas.width !== size ||
    context.canvas.height !== size + header ||
    !tagOk(tag) ||
    !validSeq(index)
  )
    throw Error('Invalid portrait packet')
  context.fillStyle = '#182c39'
  context.fillRect(0, 0, size, header)
  if (source) context.drawImage(source, 0, header, size, size)
  else {
    context.fillStyle = index % 2 ? '#19393d' : '#315f64'
    context.fillRect(0, header, size, size)
  }
  stamp(context, tag)
  stamp(context, source ? 1 + Math.floor(index / radix) : 255, 132)
  stamp(context, 1 + (index % radix), 264)
}

export function readPortrait(context) {
  const tag = readStamp(context)
  const high = readStamp(context, 132)
  const low = readStamp(context, 264)
  if (!tagOk(tag) || !high || !low || low > radix) return null
  if (high === 255) return { tag, probe: low - 1 }
  const index = (high - 1) * radix + low - 1
  return validSeq(index) ? { tag, index } : null
}

export class Playout {
  constructor(tag) {
    if (!tagOk(tag)) throw Error('Missing portrait tag')
    this.tag = tag
    this.queue = new Map()
    this.cursor = this.last = -1
    this.remote = this.closed = false
    this.probes = new Set()
  }
  accept(meta, image) {
    // Ownership transfers even for rejected pictures. Do not let delayed
    // decode promises from an interruption leak bitmaps into the next turn.
    if (!this.closed && meta?.tag === this.tag) {
      if (validSeq(meta.probe)) this.probes.add(meta.probe)
      else if (
        this.ready &&
        image &&
        validSeq(meta.index) &&
        meta.index > this.last &&
        meta.index >= this.cursor - 1 &&
        meta.index <= this.cursor + 13 &&
        !this.queue.has(meta.index)
      ) {
        this.queue.set(meta.index, image)
        return true
      }
    }
    image?.close()
    return false
  }
  get ready() {
    return !this.closed && this.probes.size >= 2
  }
  tick(elapsedMs, paint) {
    if (this.closed) return false
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= 60000) {
      this.close()
      return false
    }
    this.cursor = Math.max(this.cursor, Math.floor(elapsedMs / period))
    const i = this.cursor
    for (const [seq, image] of this.queue) {
      if (seq < i - 1) {
        image.close()
        this.queue.delete(seq)
      }
    }
    if (!this.remote && !(this.queue.has(i) && this.queue.has(i + 1) && this.queue.has(i + 2))) return false
    const j = this.queue.has(i) ? i : i - 1
    if (j > this.last && this.queue.has(j)) {
      const image = this.queue.get(j)
      this.queue.delete(j)
      try {
        paint(image, j)
        this.last = j
      } catch {
        this.close()
        return false
      } finally {
        image.close()
      }
    }
    // At most one previous frame while waiting for a decode callback.
    this.remote = this.last >= 0 && i - this.last <= 1
    return this.remote
  }
  close() {
    this.remote = false
    this.closed = true
    for (const image of this.queue.values()) image.close()
    this.queue.clear()
  }
}

// Call tick from the same animation loop as the Gaussian fallback, using
// milliseconds since the first audible output sample. Calling close() hides
// the remote canvas immediately, including during an interrupted utterance.
export function attachPortrait(video, canvas, tag, onPacket = () => {}) {
  canvas.hidden = true
  const play = new Playout(tag)
  let callback, dest
  const close = () => {
    canvas.hidden = true
    play.close()
    if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    callback = undefined
    for (const event of ['error', 'ended', 'emptied']) video.removeEventListener(event, close)
  }
  try {
    const temp = new OffscreenCanvas(size, size + header)
    const ctx = temp.getContext('2d', { willReadFrequently: true })
    dest = canvas.getContext('2d')
    if (!ctx || !dest || !video.requestVideoFrameCallback || !video.cancelVideoFrameCallback)
      throw Error('Video layer unsupported')
    const receive = () => {
      if (play.closed) return
      try {
        ctx.drawImage(video, 0, 0, size, size + header)
        const meta = readPortrait(ctx)
        if (meta && meta.tag === tag) {
          const accepted = play.accept(meta, validSeq(meta.index) ? temp.transferToImageBitmap() : null)
          onPacket(meta, accepted)
        }
        if (!play.closed) callback = video.requestVideoFrameCallback(receive)
      } catch {
        close()
      }
    }
    for (const event of ['error', 'ended', 'emptied']) video.addEventListener(event, close)
    callback = video.requestVideoFrameCallback(receive)
    video.muted = video.playsInline = true
    video.play().catch(close)
  } catch {
    close()
  }
  return {
    get ready() {
      return play.ready
    },
    get closed() {
      return play.closed
    },
    tick(ms) {
      let drawn = null
      canvas.hidden = !play.tick(ms, (image, index) => {
        dest.drawImage(image, 0, header, size, size, 0, 0, canvas.width, canvas.height)
        drawn = index
      })
      if (play.closed) close()
      return drawn
    },
    close,
  }
}

// A burst of sixteen new source frames should never be submitted to a live
// encoder in one animation frame. Coalesce obsolete pictures, then allow the
// sender to catch up gently until 230 ms of lead has been established.
export function nextCaptureAt(index, releaseMs, lastSentMs) {
  if (
    !validSeq(index) ||
    !Number.isFinite(releaseMs) ||
    releaseMs < 0 ||
    !(lastSentMs === null || Number.isFinite(lastSentMs))
  )
    throw Error('Invalid capture clock')
  const pts = index * period
  const earliest = Math.max(releaseMs, pts - 230, lastSentMs === null ? 0 : lastSentMs + 37)
  return earliest > pts - 36 ? null : earliest
}
