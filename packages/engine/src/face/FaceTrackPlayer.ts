import { nextFaceFrame, validFaceClock, type FaceFrame, type FaceFrameReceiver } from './FaceFrameReceiver'

/**
 * Forward playback of a captured ci.face.v1 stream. Construct outside the render
 * loop with parsed objects or one JSON string per frame. Reject the entire track
 * before touching the receiver if any timestamp, key or generation is invalid.
 * Use a new player and session for a deliberate rewind.
 */
export class FaceTrackPlayer {
  private readonly frames: FaceFrame[] = []
  private cursor = 0
  private generation = 0
  private sample = -1
  private retired = false

  private readonly receiver: FaceFrameReceiver

  constructor(frames: readonly unknown[], receiver: FaceFrameReceiver) {
    this.receiver = receiver
    if (!Array.isArray(frames) || !frames.length) throw new TypeError('Expected a nonempty face track')
    for (const input of frames) {
      const frame = nextFaceFrame(input, this.frames.at(-1))
      if (!frame) throw new TypeError(`Invalid face frame at index ${this.frames.length}`)
      this.frames.push(frame)
    }
  }

  /** Advance to a generation-relative 24 kHz playback sample. Skip over dropped
   * render frames and publish only the latest due snapshot, never a future one. */
  advance(generation: number, sample: number): boolean {
    if (!validFaceClock(generation, sample) || generation < this.generation) return false
    if (generation === this.generation && (this.retired || sample <= this.sample)) return false
    if (generation > this.generation) {
      this.cancel()
      this.retired = false
      this.generation = generation
    }
    this.sample = sample
    let due: FaceFrame | undefined
    while (this.cursor < this.frames.length) {
      const frame = this.frames[this.cursor]
      if (frame.generation > generation || (frame.generation === generation && frame.sample > sample)) break
      this.cursor++
      if (frame.generation === generation) due = frame
    }
    if (!due) return false
    this.retired = due.state === 'stop'
    return this.receiver.accept(due)
  }

  /** Retire the current generation, including during silence before its first pose. */
  cancel(): void {
    if (!this.generation || this.retired) return
    this.retired = true
    this.receiver.accept({
      schema: 'ci.face.v1', generation: this.generation, sample: this.sample, state: 'stop', weights: {}
    })
  }
}
