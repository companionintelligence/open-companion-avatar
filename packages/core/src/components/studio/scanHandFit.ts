import { MathUtils, Vector3 } from 'three'
import type { Camera } from './scanSurface'
import { error, type HandView, median, projectHand } from './scanHandProfile'

// Only small wrist rotations can be inferred from the silhouette. Score
// the centre and both interior flanks of each projected finger against
// the mask. A view with an occluded hand gives no directional preference.
export function alignHand(hand: Vector3[], radii: number[][], cameras: Camera[], observations: HandView[] = []) {
  const views = cameras.filter(
    (c) => !c.moving && c.mask.length && Math.abs(projectHand(hand[0], c)[0] - c.cx) > 0.215 * c.scale
  )
  if (views.length < 4) return
  const reference = new Map(observations.map((v) => [v.c, v]))
  const wrist = hand[0]
  const along = hand[9].clone().sub(wrist).normalize()
  const across = hand[17].clone().sub(hand[5]).projectOnPlane(along).normalize()
  const normal = along.clone().cross(across)
  function score(points: Vector3[], c: Camera, digit: number) {
    const uv = points.map((p) => projectHand(p, c))
    let support = 0
    // Trousers behind the fingers share their foreground mask. Where a
    // reliable palm was detected, discount conflicting colours without
    // dropping a dark crease or a painted nail from the silhouette.
    const view = reference.get(c)
    const inside = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= c.width || y >= c.height) return 0
      const i = Math.floor(y) * c.width + Math.floor(x)
      if (!c.mask[i]) return 0
      if (!view || !c.pixels[4 * i + 3]) return 1
      const diff = error([c.pixels[4 * i], c.pixels[4 * i + 1], c.pixels[4 * i + 2]], view.color)
      return 1 - 0.72 * view.quality * MathUtils.smoothstep(diff, view.limit, view.limit * 1.8)
    }
    for (let d = digit < 0 ? 0 : digit; d < (digit < 0 ? 5 : digit + 1); d++)
      for (let j = 0; j < 3; j++) {
        const i = 1 + d * 4 + j
        const [x, y, scale] = uv[i]
        const dx = uv[i + 1][0] - x,
          dy = uv[i + 1][1] - y
        const r = (0.67 * radii[d][j] * scale) / Math.max(1, Math.hypot(dx, dy))
        for (let k = 0; k < 4; k++) {
          const t = (k + 0.5) / 4,
            u = x + t * dx,
            v = y + t * dy
          support += inside(u, v) * 2 + inside(u - r * dy, v + r * dx) + inside(u + r * dy, v - r * dx)
        }
      }
    return support / (digit < 0 ? 240 : 48)
  }
  // First turn the entire hand, then correct individual spread and
  // flexion around each knuckle. A finger must not move through its
  // neighbour to explain a silhouette shared by the two.
  function fit(digit: number) {
    const whole = digit < 0
    const first = whole ? 0 : 1 + 4 * digit
    const last = whole ? 20 : first + 3
    const before = views.map((c) => score(hand, c, digit))
    const angle = whole ? 0.033 : 0.047
    const base = hand[first]
    let gain = whole ? 0.003 : 0.012,
      fitted = hand
    for (let pitch = -2; pitch <= 2; pitch++)
      for (let roll = -2; roll <= 2; roll++) {
        if (!pitch && !roll) continue
        const candidate = hand.slice()
        for (let i = first + 1; i <= last; i++)
          candidate[i] = hand[i]
            .clone()
            .sub(base)
            .applyAxisAngle(across, angle * pitch)
            .applyAxisAngle(normal, angle * roll)
            .add(base)
        if (!whole) {
          let valid = true
          for (const d of [digit - 1, digit + 1]) {
            if (d < 0 || d >= 5) continue
            const offset = (d - digit) * 4
            for (let j = 1; j <= 3; j++) {
              const i = first + j,
                k = i + offset
              const spacing = 0.92 * (radii[digit][j - 1] + radii[d][j - 1])
              if (candidate[i].distanceTo(hand[k]) < Math.min(spacing, hand[i].distanceTo(hand[k]))) valid = false
              if (digit > 0 && d > 0 && candidate[i].clone().sub(hand[k]).dot(across) * (digit - d) < 0.005)
                valid = false
            }
          }
          if (!valid) continue
        }
        let change = 0,
          improved = 0
        for (const [i, c] of views.entries()) {
          const delta = score(candidate, c, digit) - before[i]
          change += MathUtils.clamp(delta, -0.1, 0.1)
          if (delta > 0.005) improved++
        }
        change = change / views.length - (whole ? 0.001 : 0.002) * (pitch * pitch + roll * roll)
        if (improved >= 3 && change > gain) {
          gain = change
          fitted = candidate
        }
      }
    for (let i = first + 1; i <= last; i++) hand[i].copy(fitted[i])
  }
  fit(-1)
  for (let i = 0; i < 5; i++) fit(i)
}

// Hand landmarks are easiest to find in close views with a broad palm.
// That can bias the fitted length. Check the entire projected hand,
// including the edge-on views that supplied no landmark detection.
function extent(hand: Vector3[], c: Camera) {
  const { mask, width, height } = c
  if (!mask.length || c.moving) return
  const coords = hand.map((p) => projectHand(p, c))
  const [x, y, scale] = coords[0]
  if (Math.abs(x - c.cx) < 0.21 * c.scale) return
  const dx = coords[9][0] - x,
    dy = coords[9][1] - y
  const palm = Math.hypot(dx, dy)
  if (palm < 0.043 * scale || palm < 18) return
  const u = dx / palm,
    v = dy / palm
  const along = coords.map(([a, b]) => (a - x) * u + (b - y) * v)
  const across = coords.map(([a, b]) => (a - x) * v - (b - y) * u)
  const length = Math.max(...along)
  const margin = 0.019 * scale
  const left = Math.floor(Math.min(...across) - margin),
    right = Math.ceil(Math.max(...across) + margin)
  const minimum = Math.max(2, Math.floor(0.0035 * scale))
  let end = 0,
    gap = 0,
    clipped = 0
  for (let row = Math.floor(0.4 * length); row <= 1.28 * length; row++) {
    let support = 0
    for (let col = left; col <= right; col++) {
      const a = Math.floor(x + row * u + col * v),
        b = Math.floor(y + row * v - col * u)
      if (a < 0 || b < 0 || a >= width || b >= height) return
      if (!mask[b * width + a]) continue
      if (col === left || col === right) clipped++
      support++
    }
    if (support >= minimum) {
      end = row
      gap = 0
    } else if (++gap >= minimum) break
  }
  if (clipped > 0.08 * length || end < 0.68 * length || end > 1.22 * length) return
  return (end + 0.5) / length
}

// Move only along the palm axis. The wrist, digit spacing and measured
// bends remain in their original planes. Reject isolated or conflicting
// mask edges, including a limb connected to the rest of the body.
export function fitHandExtent(hand: Vector3[], cameras: Camera[]) {
  const measured = cameras.flatMap((c) => {
    const ratio = extent(hand, c)
    return ratio === undefined ? [] : [ratio]
  })
  if (measured.length < 3) return false
  const mid = median(measured)
  const close = measured.filter((v) => Math.abs(v - mid) < 0.095)
  if (close.length < 3 || close.length < measured.length * 0.55) return false
  // A matte can omit the very tip. Keep part of the independently
  // triangulated length, especially for weak or low-detail observations.
  const factor = 0.55 * MathUtils.clamp(close.reduce((a, b) => a + b) / close.length - 1, -0.175, 0.13)
  if (Math.abs(factor) < 0.018) return false
  const axis = hand[9].clone().sub(hand[0]).normalize()
  const delta = new Vector3()
  for (let i = 1; i < hand.length; i++) {
    const d = delta.subVectors(hand[i], hand[0]).dot(axis)
    hand[i].addScaledVector(axis, d * factor)
  }
  return true
}

// A broad palm and an edge-on hand place very different constraints
// on the detector. Use the other observed hand only as a soft length
// reference when both silhouettes show a discrepancy. Keep each side's
// own wrist, metacarpals, spread and joint angles.
export function balanceDigits(left: Vector3[], right: Vector3[]) {
  for (let i = 1; i < 21; i += 4) {
    const len = (hand: Vector3[]) => hand[i].distanceTo(hand[i + 3])
    const a = len(left),
      b = len(right)
    if (Math.min(a, b) < 0.04 || Math.max(a, b) > 1.6 * Math.min(a, b)) continue
    const correction = MathUtils.clamp((a - b) * 0.31, -0.008, 0.008)
    for (const [hand, delta] of [
      [left, -correction / a],
      [right, correction / b]
    ] as const) {
      for (let j = i + 1; j <= i + 3; j++) hand[j].lerp(hand[i], -delta)
    }
  }
}
