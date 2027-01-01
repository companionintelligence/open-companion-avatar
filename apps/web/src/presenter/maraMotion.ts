// Adapted for local host playback from Pocket Avatar 1.5.1, copyright 2026
// Steve Darlow. See apps/web/public/credits/pocket-notices.txt (Apache-2.0).
// Host-only adapter for the pinned Pocket Avatar 1.5.1 quick planner. The
// SDK still owns painting, stitching, conditioning and the 25 Hz timeline.
type Inputs = { cond: Float32Array; kp: Float32Array }
type Result = { lips: Float32Array; motion: Float32Array }
type Speech = { at: number; n: number; sound: Float32Array }
type Plan = (sound: Float32Array, skip: number, count: number, pose: Inputs) => Promise<Result>
type Bridge = (payload: {
  sound: string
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
  wave: (frame: number, count: number) => Float32Array
}

function encode(values: Float32Array) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}
function floats(input: string, size: number) {
  if (input.length !== 4 * Math.ceil((size * 4) / 3)) throw Error('Bad motion length')
  const bytes = Uint8Array.from(atob(input), (c) => c.charCodeAt(0))
  const output = new Float32Array(bytes.buffer)
  if (output.length !== size || !output.every(Number.isFinite)) throw Error('Bad motion tensor')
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
    for (let i = Math.max(0, Math.ceil((-base - 12) / 1.5)); i < samples.length; i++) {
      const middle = base + i * 1.5
      const first = Math.ceil(middle - 12)
      if (first >= n) break
      const end = Math.min(n - 1, Math.floor(middle + 12))
      let sum = 0
      for (let j = Math.max(0, first); j <= end; j++) sum += sound[j] * kernel[24 + 2 * (j - middle)]
      samples[i] += sum
    }
  }
  return samples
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
    const result = await request({ sound: encode(sound), kp: encode(pose.kp), cond: encode(pose.cond) })
    const lips = floats(result.lips, 110 * 6)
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
  live.seen.cost = live.cost = cost
  live.wave = (frame, count) => motionWave(live.talks, frame, count)
  live.mouth.ask = async (...args) => {
    try {
      return await ask(...args)
    } catch {
      // The original local worker is still warm if the optional adapter
      // stops responding. Never mix partial tensors from different jobs.
      live.mouth.ask = previous
      live.seen.cost = live.cost = previousCost
      return previous(...args)
    }
  }
}
