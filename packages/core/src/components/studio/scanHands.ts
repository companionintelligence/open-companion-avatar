import { Vector3 } from 'three'
import type { Camera, Surface } from './scanSurface'
import { fitPalm } from './scanHandMesh'
import { alignHand, balanceDigits, fitHandExtent } from './scanHandFit'
import { fingerRadii, handViews } from './scanHandProfile'

export type HandSample = { frame: number; side: number; points: number[][]; quality: number }

// Intersect rays from calibrated views, reducing the influence of
// detections from other surfaces or an occluded palm on each pass.
function landmark(samples: HandSample[], cameras: Camera[], point: number) {
  let x = 0,
    y = 0,
    z = 0
  for (let pass = 0; pass < 4; pass++) {
    let aa = 0,
      ab = 0,
      bb = 0,
      ac = 0,
      bc = 0,
      total = 0,
      sy = 0
    for (const sample of samples) {
      const c = cameras[sample.frame]
      const [u, v] = sample.points[point]
      const screen = (u - c.cx) / c.scale
      const a = c.cos + (screen * c.sin) / c.distance,
        b = -c.sin + (screen * c.cos) / c.distance
      const vertical = c.verticalScale ?? c.scale / (1 - (c.sin * x + c.cos * z) / c.distance)
      const elevation = 0.89 + (c.cy - v) / vertical
      const error = (a * x + b * z - screen) ** 2 + (elevation - y) ** 2
      const weight = sample.quality / (1 + (pass ? error / 0.000225 : 0))
      aa += a * a * weight
      ab += a * b * weight
      bb += b * b * weight
      ac += a * screen * weight
      bc += b * screen * weight
      sy += elevation * weight
      total += weight
    }
    // Repeated frontal photographs cannot recover finger depth.
    const det = aa * bb - ab * ab
    if (det < 0.014 * (aa + bb) ** 2) return
    x = (bb * ac - ab * bc) / det
    z = (aa * bc - ab * ac) / det
    y = sy / total
  }
  if (Number.isFinite(x + y + z)) return new Vector3(x, y, z)
}

function measuredHand(samples: HandSample[], cameras: Camera[], wrist: Vector3) {
  if (samples.length < 2) return
  const anchor = landmark(samples, cameras, 0)
  if (!anchor || anchor.distanceTo(wrist) > 0.14) return
  // Even a slight shift of the arm between exposures is larger than a
  // finger. Reproject the measured wrist and fit all rays relative to it.
  if (anchor.distanceTo(wrist) > 0.035) anchor.copy(wrist)
  const aligned = samples.map((sample) => {
    const c = cameras[sample.frame]
    const scale = c.scale / (1 - (anchor.x * c.sin + anchor.z * c.cos) / c.distance)
    const u = c.cx + scale * (anchor.x * c.cos - anchor.z * c.sin) - sample.points[0][0]
    const v = c.cy + (c.verticalScale ?? scale) * (0.89 - anchor.y) - sample.points[0][1]
    return { ...sample, points: sample.points.map(([x, y]) => [x + u, y + v]) }
  })
  const hand: Vector3[] = [anchor]
  for (let i = 1; i < 21; i++) {
    const p = landmark(aligned, cameras, i)
    if (!p) return
    hand.push(p)
  }
  const along = hand[9].clone().sub(hand[0])
  const length = along.length()
  if (length < 0.048 || length > 0.129) return
  along.normalize()
  const across = hand[17].clone().sub(hand[5]).projectOnPlane(along)
  const width = across.length()
  if (width < 0.036 || width > 0.105) return
  across.normalize()
  // Keep the observed spread and curvature. Reject crossed or balled-up
  // fingers rather than grafting tubes through each other or the palm.
  for (const base of [1, 5, 9, 13, 17]) {
    for (let j = base; j <= base + 3; j++) {
      if (j > base) {
        const len = hand[j].distanceTo(hand[j - 1])
        if (len < 0.005 || len > 0.067) return
      }
      if (base >= 9) {
        const gap = hand[j]
          .clone()
          .sub(hand[j - 4])
          .dot(across)
        if (gap < 0.005 || gap > 0.057) return
      }
    }
    if (base > 1 && hand[base + 3].clone().sub(hand[base]).dot(along) < 0.028) return
  }
  if (hand[4].distanceTo(hand[5]) < 0.018 || hand[2].distanceTo(hand[5]) < 0.014) return
  return hand
}

// Only replace a fused silhouette when landmarks and the actual wrist
// boundary agree. Unusable views leave the original scan and pose intact.
export function refineHands(
  surface: Surface,
  cameras: Camera[],
  joints: number[][],
  samples: HandSample[]
): number[][][] {
  const fits = [0, 1].map((side) => {
    const views = samples.filter(
      (s) => s.side === side && s.quality > 0.12 && cameras[s.frame] && s.points.length === 21
    )
    const hand = measuredHand(views, cameras, new Vector3().fromArray(joints[15 + side]))
    return { views, hand, adjusted: hand && fitHandExtent(hand, cameras) }
  })
  const [a, b] = fits
  if (a.hand && b.hand && a.adjusted && b.adjusted) balanceDigits(a.hand, b.hand)
  return fits.map(({ views, hand }, side) => {
    if (!hand) return []
    const observations = handViews(hand, cameras, views)
    const radii = fingerRadii(hand, observations)
    alignHand(hand, radii, cameras, observations)
    if (!fitPalm(surface, hand, new Vector3().fromArray(joints[13 + side]), radii, side, cameras[0]?.moving)) return []
    joints[15 + side] = hand[0].toArray()
    joints[17 + side] = hand[20].toArray()
    joints[19 + side] = hand[8].toArray()
    joints[21 + side] = hand[4].toArray()
    return hand.map((p) => p.toArray())
  })
}
