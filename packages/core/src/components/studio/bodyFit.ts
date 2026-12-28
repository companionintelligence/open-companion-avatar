import { MathUtils, Vector3, type SkinnedMesh } from 'three'
import { frameOf, shirtWidth as w, shirtHeight as h, type BodyFit, type Design } from './design'
import type { Point } from './anchors'
import { measureSections, mergeSections, fitSections } from './bodySections'

type PosePoint = Point & { visibility?: number }
const median = (values: number[]) => {
  const a = values.slice().sort((x, y) => x - y)
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
}
const bounded = (n: number) => Math.round(MathUtils.clamp(n, -100, 100))
const hex = (pixels: number[][]) =>
  '#' +
  [0, 1, 2]
    .map((k) =>
      Math.round(median(pixels.map((p) => p[k])))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')

// Measurements are ratios. An uncalibrated camera cannot determine actual height.
// Reject cropped or seated bodies and estimate width independently of arm position.
export function measureBody(image: ImageData, points: PosePoint[], mask: Float32Array) {
  if (
    points.length !== 33 ||
    mask.length !== image.width * image.height ||
    points.some((a) => !Number.isFinite(a.x + a.y + a.z))
  )
    return
  const p = points.map((a) => ({ x: a.x * image.width, y: a.y * image.height, z: a.z * image.width }))
  const pair = (a: number) => ({ x: (p[a].x + p[a + 1].x) * 0.5, y: (p[a].y + p[a + 1].y) * 0.5 })
  const length = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y)
  const neck = pair(11),
    hips = pair(23),
    ankles = pair(27)
  const height = ankles.y - p[0].y
  const torso = hips.y - neck.y
  if (
    height < image.height * 0.46 ||
    torso < height * 0.21 ||
    torso > height * 0.5 ||
    ankles.y >= image.height * 0.998 ||
    p[0].y < 1 ||
    [11, 23, 25, 27].some((i) => Math.max(points[i].visibility ?? 0, points[i + 1].visibility ?? 0) < 0.5) ||
    [11, 12, 23, 24].some((i) => p[i].x < 0 || p[i].x >= image.width)
  )
    return
  const shoulder = length(11, 12) / height
  const yaw = Math.abs(p[11].z - p[12].z) / Math.max(1, length(11, 12))
  const side = yaw > 1.28 || shoulder < 0.115
  const center = (v: number) => ({ x: MathUtils.lerp(neck.x, hips.x, v), y: MathUtils.lerp(neck.y, hips.y, v) })
  const idx = (x: number, y: number) =>
    x < 0 || x >= image.width || y < 0 || y >= image.height ? -1 : Math.floor(y) * image.width + Math.floor(x)
  const pixel = (x: number, y: number) => Array.from(image.data.subarray(idx(x, y) * 4, idx(x, y) * 4 + 3))
  const span = (v: number) => {
    const { x, y } = center(v)
    let width = 0
    for (const sign of [-1, 1])
      for (let n = 0; n < height * 0.2; n++) {
        if (!(mask[idx(x + sign * n, y)] > 0.58)) break
        width++
      }
    return width / height
  }
  const waist = median([0.48, 0.55, 0.61, 0.68, 0.75].map(span))
  if (waist < 0.075 || !Number.isFinite(waist + height + shoulder)) return
  // Both pairs reverse when facing away. A disagreement on a straight-on
  // view signals a twist or a crossed landmark pair rather than a back shot.
  if (!side && (yaw > 0.85 || (p[11].x - p[12].x) * (p[23].x - p[24].x) <= 0)) return
  const view = side ? (p[11].z < p[12].z ? 'left' : 'right') : p[11].x > p[12].x ? 'front' : 'back'
  const sections = measureSections(image, mask, p, height, side)
  const quality = height / (1 + (side ? shoulder / 0.223 : yaw))
  const scan = { waist, height, quality, sections }
  if (view !== 'front') return { ...scan, side, view } as const
  const hipWidth = median([0.88, 0.94, 1].map(span))
  const armLengths = [0, 1]
    .filter((i) => (points[15 + i].visibility ?? 0) > 0.6)
    .map((i) => (length(11 + i, 13 + i) + length(13 + i, 15 + i)) / height)
  const knee = (pair(25).y - hips.y) / (ankles.y - hips.y)
  const half = height * MathUtils.clamp(waist * 0.4, 0.055, 0.09)
  const texture = new Uint8ClampedArray(w * h * 3)
  const samples: number[][] = []
  let covered = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = center(0.07 + (0.81 * y) / h)
      const u = c.x + ((2 * x) / w - 1) * half
      if (!(mask[idx(u, c.y)] > 0.8)) continue
      const rgb = pixel(u, c.y)
      texture.set(rgb, (y * w + x) * 3)
      covered++
      if (x % 5 === 0 && y % 5 === 0) samples.push(rgb)
    }
  if (covered < w * h * 0.88) return
  const legs: number[][] = [],
    shoes: number[][] = []
  for (const offset of [0, 1])
    for (let k = -4; k <= 4; k++)
      for (let j = 1; j <= 8; j++) {
        const x = MathUtils.lerp(p[23 + offset].x, p[25 + offset].x, j / 10) + height * k * 0.003
        const y = MathUtils.lerp(p[23 + offset].y, p[25 + offset].y, j / 10)
        if (mask[idx(x, y)] > 0.8) legs.push(pixel(x, y))
        const heel = p[29 + offset],
          toe = p[31 + offset]
        const sx = MathUtils.lerp(heel.x, toe.x, j / 9) + height * k * 0.002
        const sy = MathUtils.lerp(heel.y, toe.y, j / 9) - 0.008 * height
        if (mask[idx(sx, sy)] > 0.75) shoes.push(pixel(sx, sy))
      }
  let raw = ''
  for (let i = 0; i < texture.length; i += 16384) raw += String.fromCharCode(...texture.subarray(i, i + 16384))
  return {
    ...scan,
    view: 'front' as const,
    side: false as const,
    shoulder,
    hipWidth,
    knee,
    arms: armLengths.length ? median(armLengths) : 0.355,
    shirt: btoa(raw),
    top: hex(samples),
    bottom: legs.length ? hex(legs) : undefined,
    shoes: shoes.length ? hex(shoes) : undefined
  }
}

export type Measurement = NonNullable<ReturnType<typeof measureBody>>
export function combineBody(scans: Measurement[]) {
  const front = scans.filter((s) => s.view === 'front')
  if (!front.length) return
  const backs = scans.filter((s) => s.view === 'back')
  const profiles = scans.filter((s) => s.side)
  const best = front.reduce((a, b) => (a.quality > b.quality ? a : b))
  const ratio = (key: 'shoulder' | 'waist' | 'hipWidth' | 'arms' | 'knee', center: number, range: number) =>
    bounded(((median(front.map((s) => s[key])) - center) / range) * 100)
  const body: BodyFit = {
    fronts: front.length,
    profiles: profiles.length,
    ...(backs.length ? { backs: backs.length } : {}),
    silhouette: mergeSections(scans),
    shoulders: ratio('shoulder', 0.223, 0.063),
    waist: ratio('waist', 0.194, 0.08),
    hips: ratio('hipWidth', 0.225, 0.075),
    arms: ratio('arms', 0.355, 0.062),
    knee: ratio('knee', 0.505, 0.08),
    depth: profiles.length ? bounded((median(profiles.map((p) => p.waist)) - 0.151) * 1480) : 0,
    shirt: best.shirt
  }
  return { body, top: best.top, bottom: best.bottom, shoes: best.shoes }
}

// A shared rest-space field moves skin, garment seams, hands and joint pivots
// together. Keep the soles, hips and neck at their authored animation heights.
export function tailor(parts: SkinnedMesh[], design: Design) {
  const b = design.fit?.body
  if (!b) return
  const shoulder = frameOf(design.face).eyes - 0.2
  const sections = b.silhouette && fitSections(parts, b.silhouette, frameOf(design.face).eyes)
  const move = (v: Vector3, panel = false) => {
    const { x, y, z } = v
    if (y > shoulder + 0.1) return v
    const side = Math.abs(x)
    const arm = panel ? 0 : MathUtils.smoothstep(side, 0.14, 0.29) * MathUtils.smoothstep(y, 0.66, 0.92)
    const band = (center: number, r: number) => Math.exp(-(((y - center) / r) ** 2))
    const upper = band(shoulder, 0.135)
    const middle = band(shoulder - 0.235, 0.15)
    const lower = band(0.977, 0.2)
    const width = b.shoulders * 0.00125 * upper + b.waist * 0.00195 * middle + b.hips * 0.0016 * lower
    const chest = MathUtils.smoothstep(y, 0.5, 0.85) * (1 - MathUtils.smoothstep(y, shoulder - 0.01, shoulder + 0.1))
    const dx = x * width * (1 - arm)
    const dz = (z - 0.02) * chest * b.depth * 0.00155 * (1 - arm)
    if (sections) sections(v, dx, dz)
    else {
      v.x += dx
      v.z += dz
    }
    v.x += arm * (x - Math.sign(x) * 0.145) * b.arms * 0.00078 + arm * Math.sign(x) * b.shoulders * 0.00016
    if (panel) {
      // The free-hanging hem spans both legs. Only fit the upper drape.
      const weight = MathUtils.smoothstep(y, 0.87, 1.03)
      v.x = MathUtils.lerp(x, v.x, weight)
      v.z = MathUtils.lerp(z, v.z, weight)
    } else {
      v.y += (y - shoulder) * b.arms * 0.00076 * arm - b.knee * 0.00036 * band(0.57, 0.205) * (1 - arm)
    }
    return v
  }
  const origin = parts[0].parent!
  origin.updateWorldMatrix(true, true)
  const bones = parts[0].skeleton.bones
  const positions = bones.map((j) => move(origin.worldToLocal(j.getWorldPosition(new Vector3()))))
  // Move in parent-first order without relying on joint palette ordering.
  const index = new Map(bones.map((j, i) => [j.uuid, i]))
  origin.traverse((node) => {
    const i = index.get(node.uuid)
    if (i === undefined) return
    node.position.copy(node.parent!.worldToLocal(origin.localToWorld(positions[i])))
    node.updateMatrix()
  })
  origin.updateWorldMatrix(true, true)
  parts[0].skeleton.calculateInverses()
  const v = new Vector3()
  for (const part of parts) {
    if (/Head|Teeth|Eye|Hair|Glasses/.test(part.name)) continue
    const p = part.geometry.attributes.position
    for (let i = 0; i < p.count; i++) {
      move(v.fromBufferAttribute(p, i), part.name === 'Studio_Cape' && !!sections)
      p.setXYZ(i, v.x, v.y, v.z)
    }
    p.needsUpdate = true
    part.geometry.computeBoundingSphere()
  }
}
