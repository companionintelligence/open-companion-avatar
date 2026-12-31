import type { FaceCompositor } from './FaceCompositor'
import { FACE_LAYERS } from './layers'
import { ARKIT_52 } from './regions'

export interface FaceFrame {
  schema: 'ci.face.v1'
  generation: number
  /** Elapsed audio samples at 24 kHz from the start of this utterance. */
  sample: number
  state: 'pose' | 'stop'
  weights: Readonly<Record<string, number>>
}

const fields = ['schema', 'generation', 'sample', 'state', 'weights']
const channels = new Set(ARKIT_52)
const empty = Object.freeze({})
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647

function record(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

function parse(frame: unknown): FaceFrame | null {
  if (!record(frame) || Reflect.ownKeys(frame).length !== fields.length ||
      !fields.every(key => Object.hasOwn(frame, key))) return null
  const { schema, generation, sample, state, weights } = frame
  if (schema !== 'ci.face.v1' || !integer(generation) || generation === 0 || !integer(sample) ||
      (state !== 'pose' && state !== 'stop') || !record(weights)) return null
  const snapshot: Record<string, number> = Object.create(null)
  for (const key of Reflect.ownKeys(weights)) {
    if (state === 'stop' || typeof key !== 'string' || !channels.has(key)) return null
    const value = weights[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return null
    snapshot[key] = value
  }
  return { schema, generation, sample, state, weights: Object.freeze(snapshot) }
}

// The live receiver and recorded player share both validation and ordering.
// This builds a fresh snapshot, so a caller can immediately reuse its buffer.
export function nextFaceFrame(input: unknown, last?: FaceFrame): FaceFrame | null {
  let frame: FaceFrame | null
  try {
    frame = parse(typeof input === 'string' ? JSON.parse(input) : input)
  } catch {
    return null
  }
  if (!frame || !last) return frame
  if (frame.generation < last.generation) return null
  if (frame.generation === last.generation) {
    if (last.state === 'stop' || frame.sample < last.sample) return null
    if (frame.sample === last.sample && frame.state !== 'stop') return null
  }
  return frame
}

export const validFaceClock = (generation: number, sample: number): boolean =>
  integer(generation) && generation > 0 && integer(sample)

/**
 * One receiver per actor. The host submits only frames due on the *audible*
 * playback clock. Snapshots replace the preceding pose, including omitted keys.
 * A stop retires its generation, so late packets cannot revive a cut-off line.
 */
export class FaceFrameReceiver {
  private current?: FaceFrame

  get weights(): FaceFrame['weights'] {
    return this.current?.weights ?? empty
  }

  accept(input: unknown): boolean {
    const frame = nextFaceFrame(input, this.current)
    if (!frame) return false
    this.current = frame
    return true
  }

  /** Call after begin() each render frame, even when no new samples are due. */
  publish(compositor: FaceCompositor): void {
    compositor.setAll(FACE_LAYERS.CONTROL, this.weights)
  }

  /** Same-sample local stop on barge-in. Late poses for the old line stay retired. */
  cancel(): void {
    if (this.current?.state === 'pose') this.current = { ...this.current, state: 'stop', weights: empty }
  }

  /** Use only when the previous session has been disconnected. */
  reset(): void {
    this.current = undefined
  }
}
