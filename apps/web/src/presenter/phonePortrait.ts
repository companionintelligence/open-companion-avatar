// AudioContext.currentTime is the render clock. Bluetooth and other output
// buffers can put the listener several pictures behind it.
export function audibleTime(context: AudioContext) {
  const now = context.currentTime
  let stamp: AudioTimestamp | undefined
  try {
    stamp = context.getOutputTimestamp?.()
  } catch {
    // Output device changes can temporarily leave the timestamp unavailable.
  }
  // Sample zero is valid with a device timestamp. Ignore the all-zero pair
  // returned before audio output starts.
  const { contextTime = -1, performanceTime = 0 } = stamp ?? {}
  if (contextTime >= 0 && performanceTime > 0) {
    const age = (performance.now() - performanceTime) / 1000
    const played = contextTime + age
    if (age >= -0.1 && age < 0.2 && played >= 0 && played <= now && now - played <= 0.5) return played
  }
  const latency = (context.outputLatency || 0) + (context.baseLatency || 0)
  return Math.max(0, now - Math.min(0.5, Math.max(0, latency)))
}

type Jpeg = string | Uint8Array<ArrayBuffer>
type Frame = { sample: number; jpeg?: Jpeg; image?: ImageBitmap }

// The live host uses the same 24 kHz sample offsets for picture and sound.
// Decode ahead, but present only when the audio device reaches that sample.
// Legacy hosts and idle blinks retain the single latest untagged JPEG.
export class PhonePortrait {
  private frames: Frame[] = []
  private last = -1
  private idle?: Jpeg
  private decoding = false

  private readonly decode: (jpeg: Jpeg) => Promise<ImageBitmap>
  private readonly draw: (image: ImageBitmap) => void

  constructor(decode: (jpeg: Jpeg) => Promise<ImageBitmap>, draw: (image: ImageBitmap) => void) {
    this.decode = decode
    this.draw = draw
  }

  binary(buffer: ArrayBuffer, turn: string | undefined, outputDelay: number) {
    if (!buffer.byteLength || buffer.byteLength > 2250128) return
    const bytes = new Uint8Array(buffer)
    const end = bytes.subarray(0, 128).indexOf(10)
    if (end < 2 || bytes.length <= end + 1) return
    try {
      const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)))
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return
      if (meta.id === undefined && meta.sample === undefined) this.push(bytes.subarray(end + 1))
      else if (turn && meta.id === turn && Number.isSafeInteger(meta.sample))
        this.push(bytes.subarray(end + 1), meta.sample, outputDelay)
    } catch {
      // Losing one damaged picture must not interrupt sound.
    }
  }

  push(jpeg: Jpeg, sample?: number, outputDelay = 0) {
    if (!(typeof jpeg === 'string' || jpeg instanceof Uint8Array) || !jpeg.length || jpeg.length > 3000000)
      return
    if (sample === undefined) this.idle = jpeg
    else {
      if (!Number.isSafeInteger(sample) || sample <= this.last || sample >= 60 * 24000) return
      this.last = sample
      this.idle = undefined
      // A confirmed preview can release eight pictures at once (six plus
      // two ahead for FlashHead). Reserve two more for audio startup and
      // paint, then one per 28 ms of device delay at the host's fastest rate.
      const delay = Number.isFinite(outputDelay) ? outputDelay : 0
      const capacity = Math.min(28, Math.max(12, 8 + 2 + Math.ceil(delay / 0.028)))
      while (this.frames.length >= capacity) this.frames.shift()?.image?.close()
      this.frames.push({ sample, jpeg })
    }
    void this.pump()
  }

  private async pump() {
    if (this.decoding) return
    this.decoding = true
    for (;;) {
      const frames = this.frames
      const next = frames.find((frame) => frame.jpeg)
      const jpeg = next?.jpeg ?? (this.last < 0 ? this.idle : undefined)
      if (!jpeg) break
      if (next) next.jpeg = undefined
      else this.idle = undefined
      let image: ImageBitmap | undefined
      try {
        image = await this.decode(jpeg)
        if (
          frames !== this.frames ||
          !image.width ||
          !image.height ||
          image.width > 2048 ||
          image.height > 2048
        )
          continue
        if (!next) {
          if (this.last < 0) this.draw(image)
        } else if (frames.includes(next)) {
          next.image = image
          image = undefined
        }
      } catch {
        // A damaged picture cannot hold up sound or the next decode.
      } finally {
        image?.close()
        if (next && !next.image) {
          const index = frames.indexOf(next)
          if (index >= 0) frames.splice(index, 1)
        }
      }
    }
    this.decoding = false
  }

  paint(sample: number, oldest: number) {
    // A network burst or missed paint can make several images due at once.
    // Skip compressed backlog, keeping a decode already in flight and the
    // newest due frame. Never replay stale mouth poses after a long stall.
    for (let i = this.frames.length - 2; i >= 0; i--) {
      if (this.frames[i].jpeg && this.frames[i + 1].sample <= sample) this.frames.splice(i, 1)
    }
    let due: ImageBitmap | undefined
    while (this.frames.length && this.frames[0].sample <= sample) {
      const first = this.frames[0]
      const stale = first.sample < oldest
      if (!stale && !first.image) break
      this.frames.shift()
      if (stale) first.image?.close()
      else if (first.image) {
        due?.close()
        due = first.image
      }
    }
    if (!due) return
    try {
      this.draw(due)
    } catch {
      // A transient canvas error must not stop the playback clock.
    } finally {
      due.close()
    }
  }

  reset(discardIdle: boolean) {
    for (const frame of this.frames) frame.image?.close()
    this.frames = []
    this.last = -1
    if (discardIdle) this.idle = undefined
    else void this.pump()
  }
}
