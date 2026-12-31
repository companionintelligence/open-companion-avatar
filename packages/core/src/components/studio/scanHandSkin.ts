import { MathUtils, Vector3 } from 'three'

export type Digit = { points: Vector3[]; ids: number[]; tag: number }

// Adjacent fingers can be separated by less than a voxel. Weight on
// one chain only and ease into the palm and across each knuckle.
export function fingerSkin(
  v: Vector3,
  digits: Digit[],
  indices: Uint16Array,
  weights: Float32Array,
  base: number,
  tag = 0
) {
  let best = 0.015 ** 2,
    along = 0
  let finger: Digit | undefined
  const axis = new Vector3(),
    delta = new Vector3()
  for (const digit of digits) {
    // On reconstructed digits preserve the actual centreline parameter,
    // even when the vertex is closer to the next finger in the bind pose.
    if (tag) {
      if (digit.tag !== Math.floor(tag)) continue
      finger = digit
      along = (tag % 1) * 6
      break
    }
    const p = digit.points
    if (p[0].distanceToSquared(v) > 0.16 ** 2) continue
    for (let i = 0; i < 3; i++) {
      axis.subVectors(p[i + 1], p[i])
      const t = MathUtils.clamp(delta.subVectors(v, p[i]).dot(axis) / axis.lengthSq(), 0, 1)
      const d = delta.addScaledVector(axis, -t).lengthSq()
      if (d >= best) continue
      best = d
      finger = digit
      along = i + t
    }
  }
  if (!finger || along <= 0) return false
  // Parameter thirds are not the same physical length. Blending each
  // side over a fixed fraction can double the gradient at a joint, so
  // even a normal curl folds the inner pad through itself. Compute the
  // transitions over continuous distances along the measured chain.
  const p = finger.points
  const a = p[0].distanceTo(p[1]),
    b = p[1].distanceTo(p[2]),
    c = p[2].distanceTo(p[3])
  const d = along < 1 ? (along - 1) * a : along < 2 ? (along - 1) * b : b + (along - 2) * c
  const first = Math.min(0.56 * a, 0.86 * b, Math.max(0.52 * b, 0.018))
  const last = Math.min(0.57 * b, 0.49 * c)
  const root = MathUtils.smoothstep(along, 0, 0.42)
  const middle = MathUtils.smoothstep(d, -first, first)
  const tip = MathUtils.smoothstep(d - b, -last, last)
  indices.fill(0, base, base + 4)
  weights.fill(0, base, base + 4)
  // Adjacent transitions can overlap on short phalanges. Take successive
  // differences so every weight is nonnegative and the sum remains one.
  let slot = base
  for (const [k, w] of [1 - root, root - middle, middle - tip, tip].entries()) {
    if (w <= 0) continue
    indices[slot] = finger.ids[k]
    weights[slot++] = w
  }
  return true
}
