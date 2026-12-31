import { MathUtils, Vector3, type SkinnedMesh } from 'three'
import { bodyViews, torsoSections, legSections, type BodyView, type Silhouette } from './design'
import type { Point } from './anchors'

const { lerp, clamp, smoothstep } = MathUtils
const median = (values: number[]) => {
  if (!values.length) return 0
  values.sort((a, b) => a - b)
  const n = values.length - 1
  return (values[n >> 1] + values[(n + 1) >> 1]) / 2
}

// Measure one continuous run of foreground around an anatomical centre.
// Median across neighbouring rows, ignoring clipped and occluded runs.
// Separate runs at each leg avoid measuring the gap between the feet.
export function measureSections(image: ImageData, mask: Float32Array, p: Point[], height: number, side: boolean) {
  const { width: w, height: h } = image
  const radius = Math.max(1, Math.round(height * 0.005))
  function diameter(cx: number, cy: number, leg: boolean) {
    const x = Math.round(cx)
    const y = Math.round(cy)
    const fractions: number[] = []
    if (x <= 0 || x >= w - 1) return 0
    for (let row = y - radius; row <= y + radius; row++) {
      if (row < 0 || row >= h) continue
      const base = row * w
      if (mask[base + x] < 0.64) continue
      let left = x,
        right = x
      while (left > 0 && mask[base + left - 1] > 0.56) left--
      while (right < w - 1 && mask[base + right + 1] > 0.56) right++
      if (left === 0 || right === w - 1) continue
      // When arms touch the clothes, trim at the inner forearm or
      // upper arm contour. Side views already include the near arm.
      if (!leg && !side) {
        for (const arm of [11, 12]) {
          for (const index of [arm, arm + 2]) {
            const a = p[index],
              b = p[index + 2]
            if (row < a.y || row >= b.y) continue
            const centre = lerp(a.x, b.x, (row - a.y) / (b.y - a.y))
            const inset = (index === arm ? 0.025 : 0.021) * height
            if (centre < left || centre > right || Math.abs(centre - x) < 0.083 * height) continue
            if (centre < x) left = Math.max(left, centre + inset)
            else right = Math.min(right, centre - inset)
          }
        }
      }
      const span = (right - left + 1) / height
      if (span > (leg ? 0.03 : 0.072) && span < (leg ? (side ? 0.18 : 0.144) : 0.36)) fractions.push(span)
    }
    return median(fractions)
  }
  const centre = (i: number, axis: 'x' | 'y') => (p[i][axis] + p[i + 1][axis]) / 2
  const torso = torsoSections.map((t) =>
    diameter(lerp(centre(11, 'x'), centre(23, 'x'), t), lerp(centre(11, 'y'), centre(23, 'y'), t), false)
  )
  const legs = legSections.map((t) => {
    const start = t < 0.5 ? 23 : 25
    const s = t < 0.5 ? t * 2 : t * 2 - 1
    const d = [start, start + 1].map((i) => diameter(lerp(p[i].x, p[i + 2].x, s), lerp(p[i].y, p[i + 2].y, s), true))
    return median(d.filter((v) => v > 0))
  })
  return [...torso, ...legs]
}

type Scan = { view: BodyView; sections: number[]; quality: number }
// Fuse each direction independently so ten nearly identical video frames
// cannot outvote the opposing photograph. Discard oblique frames if a more
// square view of the same side is available. Store only normalized widths.
export function mergeSections(scans: Scan[]): Silhouette {
  const directions = bodyViews.map((view) => {
    const group = scans.filter((s) => s.view === view)
    const best = Math.max(...group.map((s) => s.quality))
    return group.filter((s) => s.quality >= best * 0.65)
  })
  const combine = (start: number) =>
    Array.from({ length: torsoSections.length + legSections.length }, (_, row) => {
      const samples = directions
        .slice(start, start + 2)
        .map((group) => median(group.map((s) => s.sections[row]).filter((v) => v > 0)))
      return Math.round(median(samples.filter((s) => s > 0)) * 10000)
    })
  return { widths: combine(0), depths: combine(2) }
}

// Slice the actual undressed bind pose with horizontal planes. Keep
// clothing in the measurement because the photos also include its cut.
// Ignore sleeves and hands via their rig weights, even when they cross
// the same height as the waist. All source parts share one armature.
type Plane = { y: number; leg: boolean; cx: number; cz: number; rx: number; minZ: number; maxZ: number }
function measureRig(parts: SkinnedMesh[], planes: Plane[]) {
  const armBone = parts[0].skeleton.bones.map((j) => /Arm|Hand/.test(j.name))
  for (const part of parts) {
    if (!/^(Wolf3D_Body|Wolf3D_Outfit_(Top|Bottom))$/.test(part.name)) continue
    const g = part.geometry,
      index = g.index?.array
    if (!index) continue
    const { position, skinWeight, skinIndex } = g.attributes
    const points = Array.from({ length: position.count }, (_, i) => {
      let arm = 0
      for (let k = 0; k < 4; k++) if (armBone[skinIndex.getComponent(i, k)]) arm += skinWeight.getComponent(i, k)
      return { x: position.getX(i), y: position.getY(i), z: position.getZ(i), arm }
    })
    for (let i = 0; i < index.length; i++) {
      const a = points[index[i]],
        b = points[index[i % 3 === 2 ? i - 2 : i + 1]]
      // A rising edge of a closed triangle provides one end of the cut.
      if (a.y >= b.y) continue
      for (const plane of planes) {
        if (a.y > plane.y || b.y <= plane.y) continue
        const t = (plane.y - a.y) / (b.y - a.y)
        if (lerp(a.arm, b.arm, t) > 0.42) continue
        const x = Math.abs(lerp(a.x, b.x, t)),
          z = lerp(a.z, b.z, t)
        plane.rx = Math.max(plane.rx, plane.leg ? x - plane.cx : x)
        plane.minZ = Math.min(plane.minZ, z)
        plane.maxZ = Math.max(plane.maxZ, z)
      }
    }
  }
}

// Smooth noisy measurements along the body without crossing from the
// full hip circumference to a single thigh. Only fit measured axes.
function scales(rig: Plane[], samples: number[], height: number, depth: boolean) {
  const ratios = rig.map((plane, i) => {
    const diameter = depth ? plane.maxZ - plane.minZ : 2 * plane.rx
    if (!samples[i] || diameter < 0.05 || !Number.isFinite(diameter)) return
    return clamp(((samples[i] / 10000) * height) / diameter - 1, -0.23, 0.3)
  })
  return rig.map((plane, i) => {
    let weight = 0,
      ratio = 0
    for (const j of [i - 1, i, i + 1]) {
      const value = ratios[j]
      if (value === undefined || rig[j].leg !== plane.leg) continue
      const w = i === j ? 2 : 1
      weight += w
      ratio += w * value
    }
    return weight ? ratio / weight : undefined
  })
}

export function fitSections(parts: SkinnedMesh[], s: Silhouette, eyeHeight: number) {
  const origin = parts[0].parent!
  const centre = (bone: string) =>
    origin.worldToLocal(origin.getObjectByName('Left' + bone)!.getWorldPosition(new Vector3()))
  const shoulder = centre('Arm'),
    hip = centre('UpLeg'),
    knee = centre('Leg'),
    foot = centre('Foot')
  const height = eyeHeight - 0.035 - foot.y
  const plane = (p: Vector3, leg = false): Plane => ({
    y: p.y,
    cx: leg ? p.x : 0,
    cz: p.z,
    leg,
    rx: 0,
    minZ: Infinity,
    maxZ: -Infinity
  })
  const rows = [
    ...torsoSections.map((t) => plane(shoulder.clone().lerp(hip, t))),
    ...legSections.map((t) => plane(t < 0.5 ? hip.clone().lerp(knee, 2 * t) : knee.clone().lerp(foot, 2 * t - 1), true))
  ]
  measureRig(parts, rows)
  const width = scales(rows, s.widths, height, false)
  const depth = scales(rows, s.depths, height, true)
  return (v: Vector3, dx: number, dz: number) => {
    const { x, y, z } = v
    let i = 0
    while (i + 2 < rows.length && y < rows[i + 1].y) i++
    const a = rows[i],
      b = rows[i + 1]
    const t = clamp((a.y - y) / (a.y - b.y), 0, 1)
    // Respect the rest position of each leg's centreline and anchor the
    // neck, footwear and sleeves. A continuous field keeps the seams shut.
    const amount =
      0.83 *
      smoothstep(y, foot.y + 0.045, foot.y + 0.17) *
      (1 - smoothstep(y, shoulder.y - 0.13, shoulder.y + 0.025)) *
      (1 - smoothstep(Math.abs(x), 0.15, 0.29) * smoothstep(y, hip.y - 0.36, hip.y - 0.05))
    const delta = (row: Plane, scale: number | undefined, base: number, depthAxis: boolean) => {
      if (scale === undefined) return base
      if (depthAxis) return (z - row.cz) * scale
      const offset = row.cx * clamp(x / 0.067, -1, 1)
      return (x - offset) * scale
    }
    v.x += lerp(dx, lerp(delta(a, width[i], dx, false), delta(b, width[i + 1], dx, false), t), amount)
    v.z += lerp(dz, lerp(delta(a, depth[i], dz, true), delta(b, depth[i + 1], dz, true), t), amount)
  }
}
