// Adapted for local host playback from Pocket Avatar 1.5.1, copyright 2026
// Steve Darlow. See apps/web/public/credits/pocket-notices.txt (Apache-2.0).
// Host-only adapter for the pinned Pocket Avatar 1.5.1 quick planner. The
// SDK still owns painting, stitching, conditioning and the 25 Hz timeline.
import type { LineTimings } from '@ci-avatar/core/components/duet'

type Inputs = { cond: Float32Array; kp: Float32Array }
type Result = { lips: Float32Array; motion: Float32Array }
type Speech = { done?: boolean; at: number; n: number; sound: Float32Array }
type Plan = (sound: Float32Array, skip: number, count: number, pose: Inputs) => Promise<Result>
type Bridge = (payload: {
  sound: string
  soundAt?: number
  cond: string
  kp: string
}) => Promise<{ lips: string; motion: string }>
declare global {
  interface Window {
    predictMotion?: Bridge
  }
}

export type MotionRuntime = {
  quick: boolean
  zero: number
  cost: number
  seen: { cost: number; steps?: Record<string, number> }
  mouth: { ask: Plan }
  talks: Speech[]
  window?: (start: number, end: number) => Promise<void>
  wave: (frame: number, count: number) => Float32Array
}

function encode(values: Float32Array) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
  if ('toBase64' in bytes && typeof bytes.toBase64 === 'function') return bytes.toBase64() as string
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

// Pocket's history and lookahead are often silent. Trim only all-zero
// words (including neither negative zero nor quiet consonants). Three
// Float32s occupy exactly 16 base64 characters, with no internal padding.
export function encodeWave(sound: Float32Array) {
  const bits = new Uint32Array(sound.buffer, sound.byteOffset, sound.length)
  let start = 0
  let end = bits.length
  while (start < end && !bits[start]) start++
  while (end > start && !bits[end - 1]) end--
  const soundAt = start - (start % 3)
  return { soundAt, sound: encode(sound.subarray(soundAt, Math.ceil(end / 3) * 3)) }
}

function floats(input: string, size: number) {
  if (input.length !== 4 * Math.ceil((size * 4) / 3)) throw Error('Bad motion length')
  const decode = (Uint8Array as typeof Uint8Array & { fromBase64?: (input: string) => Uint8Array }).fromBase64
  const bytes = decode ? decode(input) : Uint8Array.from(atob(input), (c) => c.charCodeAt(0))
  const output = new Float32Array(bytes.buffer)
  if (output.length !== size) throw Error('Bad motion tensor')
  for (let i = 0; i < size; i++) if (!Number.isFinite(output[i])) throw Error('Bad motion tensor')
  return output
}

// At 24 to 16 kHz the sinc kernel takes only integer or half-sample
// offsets. Tabulate both phases once, preserving the SDK's 12-sample wings.
const kernel = Float64Array.from({ length: 49 }, (_, i) => {
  const angle = ((i - 24) * Math.PI) / 2
  return (0.5 + 0.5 * Math.cos(angle / 12)) * (angle ? Math.sin((angle * 2) / 3) / angle : 2 / 3)
})
export function motionWave(talks: Speech[], frame: number, count: number) {
  const samples = new Float32Array(count * 640 + 400)
  for (const { sound, n, at } of talks) {
    const base = (frame - at) * 960
    if (base >= n + 12) continue
    for (let i = Math.max(0, Math.ceil((-base - 12) / 1.5)); i < samples.length; i++) {
      // Half-sample units keep both polyphase filters on integer indices.
      const middle = 2 * base + i * 3
      const first = Math.max(0, (middle - 23) >> 1)
      if (first >= n) break
      const end = Math.min(n - 1, (middle + 24) >> 1)
      let sum = 0
      for (let j = first, k = 24 + 2 * first - middle; j <= end; j++, k += 2) sum += sound[j] * kernel[k]
      samples[i] += sum
    }
  }
  return samples
}

// The pinned mouth.join uses channel 0 for lip separation (fully shut
// at .004) and channel 5 for rounding (.17 through .49). Keep the model's
// expression, jaw trajectory and any stronger articulation. Just reinforce
// missed contacts, a little rounding, and the release into measured pauses.
type Cue = { close?: number; round?: number; final?: boolean; narrow?: boolean }
function markSpeech(cues: Map<number, Cue>, offset: number, duration: number, timings: LineTimings) {
  const { visemes, vtimes, vdurations } = timings
  if (!visemes || visemes.length !== vtimes?.length || visemes.length !== vdurations?.length) return
  for (const [i, shape] of visemes.entries()) {
    const ms = vdurations[i]
    if (!(ms > 0 && vtimes[i] >= 0 && vtimes[i] + ms <= duration + 1)) continue
    const start = offset + vtimes[i] / 40
    const end = start + ms / 40
    const first = Math.ceil(start)
    const last = Math.ceil(end) - 1
    if (shape === 'PP') {
      // Hold a sustained m. A sub-frame p/b can fit entirely between
      // captures. In that case use the picture before the next vowel,
      // without borrowing a frame from an earlier phrase.
      const contact = Math.max(Math.ceil(offset), Math.min(first, last))
      for (let j = contact; j <= Math.max(contact, last); j++) cues.set(j, { close: 1 })
    } else if (shape === 'FF') {
      for (let j = first; j <= last; j++) if (!cues.has(j)) cues.set(j, { narrow: true })
    } else if (shape === 'U' || shape === 'O' || shape === 'CH') {
      // Pocket smooths this channel over three pictures. Sh and ch
      // protrude the lips a little less than a rounded vowel.
      const round = shape === 'CH' ? 0.23 : 0.3
      for (let j = first; j <= last; j++) if (!cues.has(j)) cues.set(j, { round })
    } else if (shape === 'sil' && vtimes[i] > 0) {
      const final = i === visemes.length - 1 && vtimes[i] + ms >= duration - 1
      if (ms < (final ? 60 : 120)) continue
      // The synthesizer rounds the last timestamp down to milliseconds.
      // Include the actual last sample and reach rest before fading to idle.
      const stop = final ? Math.ceil(offset + duration / 40) - 1 : last
      const attack = final ? Math.min(2, stop - start) : 2
      for (let j = first; j <= stop; j++) {
        const release = final ? 1 : (end - j) / 2
        cues.set(j, { close: Math.min(1, attack > 0 ? (j - start) / attack : 1, release), final })
      }
    }
  }
}

export async function enableMotion(live: MotionRuntime | undefined, request?: Bridge) {
  if (
    !request ||
    !live?.quick ||
    !live.mouth?.ask ||
    !live.seen ||
    !Array.isArray(live.talks) ||
    new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1
  )
    return
  // Pocket appends PCM to the current talk. Keep the precise sample
  // offset, even if the previous phrase ends between motion frames.
  const guides = new WeakMap<Speech, Map<number, Cue>>()
  const windows = new WeakMap<Float32Array, number>()
  const ask: Plan = async (sound, skip, count, pose) => {
    if (
      sound.length !== 70800 ||
      pose.cond.length !== 6320 ||
      pose.kp.length !== 265 ||
      skip !== 25 ||
      count < 1 ||
      count > 80
    )
      throw Error('Unexpected Pocket motion window')
    const frame = windows.get(sound)
    // Keep the full-sized startup probe to budget for a dense speech window.
    const wave = frame === undefined ? { sound: encode(sound) } : encodeWave(sound)
    const result = await request({ ...wave, kp: encode(pose.kp), cond: encode(pose.cond) })
    const lips = floats(result.lips, 110 * 6)
    if (frame !== undefined) {
      for (const speech of live.talks) {
        const cues = guides.get(speech)
        if (!cues) continue
        const last = Math.ceil(speech.n / 960) - 1
        // Keep a final rest through Pocket's seven-frame fade to idle.
        // Never carry closures onto a new phrase or a later talk.
        const hold = speech.done && speech === live.talks.at(-1) && cues.get(last)?.final
        for (let i = skip; i < skip + count; i++) {
          const at = frame + i - speech.at
          if (at > last + (hold ? 7 : 0)) break
          const cue = cues.get(Math.min(at, last))
          if (cue?.close) lips[6 * i] -= cue.close * Math.max(0, lips[6 * i] - 0.004)
          // F and v bring the lower lip to the teeth. Channel 0 begins
          // the model's lip-to-lip press below .014. Keep stronger poses.
          if (cue?.narrow) lips[6 * i] = Math.min(0.015, lips[6 * i])
          if (cue?.round) lips[6 * i + 5] = Math.max(cue.round, lips[6 * i + 5])
        }
      }
    }
    return { lips: lips.subarray(skip * 6, (skip + count) * 6), motion: floats(result.motion, 80 * 265) }
  }
  // Include transport and JS conversion in the estimate. Don't advance
  // the renderer's clock until a complete, finite probe has returned.
  const start = performance.now()
  try {
    await ask(new Float32Array(70800), 25, 80, { cond: new Float32Array(6320), kp: new Float32Array(265) })
  } catch {
    return
  }
  const steps = live.seen.steps
  const cost = performance.now() - start + (steps?.accept ?? 25) + (steps?.stitch ?? 5) + 8
  if (!Number.isFinite(cost) || cost >= live.cost) return
  const previous = live.mouth.ask.bind(live.mouth)
  const previousCost = live.cost
  // Pocket reserves two extra frames for variable browser-worker delay.
  // For an idle native bridge, include those opening pictures in the plan
  // itself. Never shift a running talk, or expand a model window past 80.
  const plan = live.window?.bind(live)
  let planning = false
  let opening: Speech | undefined
  if (plan) {
    live.window = async (start, end) => {
      const speech = opening
      opening = undefined
      const first =
        speech && !speech.done && live.talks.at(-1) === speech
          ? Math.max(start - 2, Math.min(start, speech.at))
          : start
      planning = true
      try {
        await plan(first, Math.min(end, first + 80))
      } finally {
        planning = false
      }
    }
  }
  live.seen.cost = live.cost = cost
  live.wave = (frame, count) => {
    const sound = motionWave(live.talks, frame, count)
    windows.set(sound, frame)
    return sound
  }
  live.mouth.ask = async (...args) => {
    try {
      return await ask(...args)
    } catch {
      // The original local worker is still warm if the optional adapter
      // stops responding. Never mix partial tensors from different jobs.
      if (plan) live.window = plan
      live.mouth.ask = previous
      live.seen.cost = live.cost = previousCost
      return previous(...args)
    }
  }
  const mark = (length: number, timings?: LineTimings) => {
    const speech = live.talks.at(-1)
    if (speech?.n === length && mark.early()) opening = speech
    if (!speech || !timings || speech.n < length) return
    const cues = guides.get(speech) ?? new Map<number, Cue>()
    markSpeech(cues, (speech.n - length) / 960, length / 24, timings)
    guides.set(speech, cues)
  }
  const native = live.mouth.ask
  mark.early = () => !!plan && !planning && live.cost < 150 && live.mouth.ask === native
  return mark
}
