import { Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { frames } from './capture'
import { jointMotion } from './humanMotion'
import type { Performance } from './motionInference'

type Point = { x: number; y: number; z: number; visibility: number }
export type PoseFrame = { screen: Point[]; world: Point[]; aspect: number }
const fps = 20
const mid = (a: Vector3, b: Vector3, t = 0.5) => a.clone().lerp(b, t)
const median = (a: number[]) => a.sort((a, b) => a - b)[Math.floor(a.length / 2)]
const xy = (p: Vector3, q: Vector3) => Math.hypot(p.x - q.x, p.y - q.y)
const invalid = 'Could not track the full body. Keep one person and both feet visible in a steady shot.'

// The pose model estimates joint locations relative to the hips. Use
// projected body segments to recover camera scale without treating a
// crouch or a profile turn as a change in the actor's distance.
function observation(input: PoseFrame | null) {
  if (!input) return
  const { screen, world, aspect } = input
  if (world.length < 33 || screen.length < 33 || ![...world, ...screen].every((v) => Number.isFinite(v.x + v.y + v.z)))
    return
  const inside = (i: number) =>
    screen[i].x >= -0.02 && screen[i].x <= 1.02 && screen[i].y >= -0.02 && screen[i].y <= 1.02
  if (![0, 11, 12, 23, 24, 27, 28].every(inside) || [11, 12, 23, 24].some((i) => screen[i].visibility < 0.45)) return
  const p = world.map((v) => new Vector3(v.x, -v.y, -v.z))
  const s = screen.map((v) => new Vector3(v.x * aspect, -v.y, 0))
  const hips = mid(s[23], s[24])
  const center = mid(p[23], p[24])
  p.forEach((v) => v.sub(center))
  const shoulder = mid(p[11], p[12])
  if (shoulder.length() < 0.2 || p[11].distanceTo(p[12]) < 0.14 || p[23].distanceTo(p[24]) < 0.07) return
  const legs = [0, 1].map((i) => p[23 + i].distanceTo(p[25 + i]) + p[25 + i].distanceTo(p[27 + i]))
  if (legs.some((length) => length < 0.38 || length > 1.3)) return
  const segments = [
    [11, 23],
    [12, 24],
    [23, 25],
    [24, 26],
    [25, 27],
    [26, 28]
  ]
  const ratios = segments.flatMap(([a, b]) => {
    const size = xy(p[a], p[b])
    return size > 0.19 ? [xy(s[a], s[b]) / size] : []
  })
  const scale = median(ratios)
  if (!(scale > 0.09 && scale < 1.5)) return
  return {
    p,
    hips,
    scale,
    leg: (legs[0] + legs[1]) / 2,
    base: Math.min(s[27].y, s[28].y),
    visibility: screen.map((v) => v.visibility)
  }
}
type Sample = NonNullable<ReturnType<typeof observation>>

// Bridge isolated misses in capture time. Never join a long occlusion,
// a cut or a switch to another performer into one plausible-looking move.
function repair(input: (PoseFrame | null)[]) {
  const raw = input.map(observation)
  const tracked = raw.filter(Boolean).length
  if (tracked < input.length * 0.8) throw new Error(invalid)
  const samples: Sample[] = []
  for (let i = 0; i < raw.length; i++) {
    const current = raw[i]
    if (current) {
      samples.push(current)
      continue
    }
    const start = i
    while (i < raw.length && !raw[i]) i++
    const left = raw[start - 1] ?? raw[i],
      right = raw[i] ?? left
    if (!left || !right || i - start > 6)
      throw new Error('Tracking was lost for too long. Trim the clip or choose a clearer recording.')
    for (let j = start; j < i; j++) {
      const t = (j - start + 1) / (i - start + 1)
      samples.push({
        p: left.p.map((v, k) => mid(v, right.p[k], t)),
        hips: mid(left.hips, right.hips, t),
        base: MathUtils.lerp(left.base, right.base, t),
        scale: MathUtils.lerp(left.scale, right.scale, t),
        leg: left.leg,
        visibility: left.visibility
      })
    }
    i--
  }
  for (let i = 1; i < samples.length; i++) {
    if (xy(samples[i].hips, samples[i - 1].hips) > 0.55 * samples[i].scale)
      throw new Error('The shot jumps between frames. Use one take with no cuts.')
  }
  return { samples, tracked }
}

// Centered windows avoid delaying a gesture. Use more neighbors for the
// trunk and ears, fewer at moving wrists and ankles. Low visibility points
// get less weight, particularly during profile views.
function filtered(samples: Sample[], i: number, j: number) {
  const limb = (j >= 13 && j <= 22) || j >= 25
  const before = samples[Math.max(0, i - 1)].p[j],
    after = samples[Math.min(samples.length - 1, i + 1)].p[j]
  const fast = before.distanceTo(after) > (limb ? 0.125 : 0.14)
  const radius = limb ? (fast ? 1 : 2) : fast ? 2 : 3
  let sum = 0
  const out = new Vector3()
  for (let k = Math.max(0, i - radius); k <= Math.min(samples.length - 1, i + radius); k++) {
    const t = (k - i) / (radius + 1)
    const w = (1 - t * t) ** 2 * Math.max(0.12, samples[k].visibility[j])
    sum += w
    out.addScaledVector(samples[k].p[j], w)
  }
  return out.divideScalar(sum)
}

// A moving shoe tip or a changing camera scale can masquerade as a
// jump. Require the lower ankle AND the pelvis to rise above the nearby
// ground on both sides of an apex. Keep weaker samples around a verified
// takeoff, but otherwise ground the scan using its skinned soles.
function flight(samples: Sample[], pixels: number) {
  const heights = new Float32Array(samples.length)
  const base = samples.map((_, i) => median(samples.slice(Math.max(0, i - 1), i + 2).map((s) => s.base)))
  for (let i = 4; i < samples.length - 4; i++) {
    if (base[i] < base[i - 1] || base[i] < base[i + 1]) continue
    const before = samples.slice(Math.max(0, i - 12), i - 3),
      after = samples.slice(i + 4, i + 13)
    const foot = Math.max(...[before, after].map((a) => median(a.map((v) => v.base))))
    const pelvis = Math.max(...[before, after].map((a) => median(a.map((v) => v.hips.y))))
    if ((base[i] - foot) * pixels < 0.09 || (samples[i].hips.y - pelvis) * pixels < 0.07) continue
    for (let j = Math.max(0, i - 8); j <= Math.min(samples.length - 1, i + 8); j++) {
      const y = (base[j] - foot) * pixels
      if (y > 0.016) heights[j] = Math.max(heights[j], Math.min(y, 0.9))
    }
  }
  return heights
}

function headBasis(p: Vector3[]) {
  const across = p[7].clone().sub(p[8]).normalize()
  const gaze = p[0].clone().sub(mid(p[7], p[8])).normalize()
  const up = gaze.clone().cross(across)
  if (up.length() < 0.45) return
  up.normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, up, across.clone().cross(up)))
}

// Reconstruct 22 HumanML3D positions in Y-up avatar space. Feet and root
// use the same position units and contact pass as imported numeric takes.
export function motionFromFrames(input: (PoseFrame | null)[]): Performance {
  if (input.length < fps || input.length > 20 * fps) throw new Error('Choose a video from 1 to 20 seconds.')
  const { samples, tracked } = repair(input)
  const scale = 0.86 / median(samples.map((s) => s.leg))
  const baseline = median(samples.map((s) => s.scale))
  const pixels = scale / baseline
  const lift = flight(samples, pixels)
  const output = new Float32Array(samples.length * 66)
  const orientations: (Quaternion | undefined)[] = []
  const window = (i: number, radius: number, read: (s: Sample) => number) => {
    const values = samples.slice(Math.max(0, i - radius), i + radius + 1).map(read)
    return values.reduce((a, b) => a + b, 0) / values.length
  }
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i].p.map((_, j) => filtered(samples, i, j).multiplyScalar(scale))
    const root = mid(p[23], p[24])
    const shoulder = mid(p[11], p[12])
    const neck = mid(root, shoulder, 1.08)
    const chest = mid(root, shoulder, 0.82)
    const toes = [0, 1].map((side) => {
      const ankle = p[27 + side]
      const direction = p[31 + side].clone().sub(ankle)
      const tilt = MathUtils.clamp(direction.y, -0.13, 0.05)
      direction.y = 0
      if (direction.length() < 0.035)
        direction
          .copy(p[11])
          .sub(p[12])
          .cross(new Vector3(0, 1, 0))
      return ankle.clone().add(direction.setLength(0.16).setY(tilt))
    })
    const xyz = [
      root,
      p[23],
      p[24],
      mid(root, shoulder, 0.25),
      p[25],
      p[26],
      mid(root, shoulder, 0.54),
      p[27],
      p[28],
      chest,
      toes[0],
      toes[1],
      neck,
      mid(chest, p[11], 0.4),
      mid(chest, p[12], 0.4),
      p[0],
      p[11],
      p[12],
      p[13],
      p[14],
      p[15],
      p[16]
    ]
    // A single camera cannot measure absolute depth. Estimate approach
    // from sustained changes of apparent scale and suppress small flicker.
    const ratio = 1 - baseline / window(i, 8, (s) => s.scale)
    const z = 2.5 * Math.sign(ratio) * MathUtils.clamp(Math.abs(ratio) - 0.055, 0, 0.6)
    const x = (window(i, 2, (s) => s.hips.x) - samples[0].hips.x) * pixels
    const floor = Math.min(p[27].y - 0.08, p[28].y - 0.08, toes[0].y - 0.025, toes[1].y - 0.025)
    const y = lift[i] - floor
    for (let j = 0; j < 22; j++) {
      const v = xyz[j]
      output.set([v.x + x, v.y + y, v.z + z], 66 * i + 3 * j)
    }
    orientations.push(headBasis(p))
  }
  const take = jointMotion(output, 'Video')
  for (const [i, world] of orientations.entries()) {
    if (!world) continue
    const parent = new Quaternion(),
      local = new Quaternion()
    for (const j of [0, 3, 6, 9]) parent.multiply(local.fromArray(take.rotations, 88 * i + 4 * j))
    local.copy(parent).invert().multiply(world).normalize()
    const angle = local.angleTo(new Quaternion())
    if (angle > 1.25) local.slerp(new Quaternion(), 1 - 1.25 / angle)
    local.toArray(take.rotations, 88 * i + 48)
  }
  take.video = { tracked, repaired: samples.length - tracked }
  return take
}

export async function videoMotion(file: File, signal: AbortSignal, progress: (text: string) => void = () => {}) {
  signal.throwIfAborted()
  if (!/^video\/(mp4|webm|quicktime)$/.test(file.type) || file.size > 80 * 1024 * 1024)
    throw new Error('Choose an MP4, WebM or MOV up to 80 MB.')
  progress('Loading local body tracker…')
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const path = '/assets/studio-v1'
  const tracker = await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(path), {
    baseOptions: { modelAssetPath: path + '/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: 2
  })
  const canvas = document.createElement('canvas')
  const seen: (PoseFrame | null)[] = []
  try {
    signal.throwIfAborted()
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot read video frames.')
    await frames(
      file,
      400,
      signal,
      async (src, width, height, index, total) => {
        if (!index) {
          const scale = Math.min(1, 768 / Math.max(width, height))
          canvas.width = Math.max(16, Math.round((width * scale) / 16) * 16)
          canvas.height = Math.max(1, Math.round(height * scale))
        }
        ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
        const result = tracker.detectForVideo(canvas, 50 * index)
        try {
          if (result.landmarks.length > 1) throw new Error('Choose a clip with one performer.')
          const screen = result.landmarks[0],
            world = result.worldLandmarks[0]
          seen.push(screen && world ? { screen, world, aspect: canvas.width / canvas.height } : null)
        } finally {
          result.close()
        }
        progress('Tracking body · ' + (index + 1) + ' / ' + total + ' frames')
      },
      'performance'
    )
    signal.throwIfAborted()
    return motionFromFrames(seen)
  } finally {
    tracker.close()
    canvas.width = canvas.height = 0
  }
}
