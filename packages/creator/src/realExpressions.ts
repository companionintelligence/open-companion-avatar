import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  MathUtils,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  SkinnedMesh,
  type Skeleton,
  Uint16BufferAttribute,
} from 'three'
import data from '../real/expressions/face.json'
import { eyes, lids } from './realExpressionEyes'
import { eyebrows, eyelashes } from './realFaceHair'
import type { Portrait } from './portraits'
import { expressionRelief } from './realSkin'
import { refineHead } from './realSurface'

// CC0 MakeHuman extra-targets. Each record stores a HM08 vertex index
// followed by its XYZ displacement in tenths of a millimeter.
function unpack(encoded: string) {
  const binary = atob(encoded)
  return Int16Array.from(
    { length: binary.length / 2 },
    (_, i) => binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8),
  )
}

const shapes = Object.entries(data.shapes).map(([name, encoded]) => ({
  name,
  records: unpack(encoded),
}))
const teeth = unpack(data.teeth)
const enamel = unpack(data.enamel)
const triangles = [...enamel, ...unpack(data.tongue).map((i) => i + teeth.length / 7)]

// The teeth have no UVs, and vertices of adjacent crowns are interleaved.
// Recover each connected surface once from the immutable binding.
function toothGroups() {
  const group = Int32Array.from({ length: teeth.length / 7 }, (_, i) => i)
  function root(i: number) {
    while (i !== group[i]) i = group[i]
    return i
  }
  for (let i = 0; i < enamel.length; i += 3) {
    const id = root(enamel[i])
    group[root(enamel[i + 1])] = id
    group[root(enamel[i + 2])] = id
  }
  const crowns = new Map<number, number[]>()
  for (let i = 0; i < group.length; i++) {
    const id = root(i)
    if (!crowns.has(id)) crowns.set(id, [])
    crowns.get(id)!.push(3 * i)
  }
  return Array.from(crowns.values())
}
const crowns = toothGroups()

function shadeTeeth(pos: Float32Array, color: Float32Array) {
  const { smoothstep } = MathUtils
  for (const crown of crowns) {
    const upper = teeth[(crown[0] / 3) * 7] >= 15060
    // Project onto the local tangent of the dental arch. Use the fitted
    // crown's dimensions so edge shading scales with the avatar's jaw.
    const slope = -crown.reduce((sum, i) => sum + pos[i], 0) / (0.022 * crown.length)
    const across = (i: number) => pos[i] + slope * pos[i + 2]
    const u = crown.map(across)
    const y = crown.map((i) => pos[i + 1])
    const left = Math.min(...u),
      low = Math.min(...y)
    const width = Math.max(1e-5, Math.max(...u) - left)
    const height = Math.max(1e-5, Math.max(...y) - low)
    for (const i of crown) {
      const lateral = Math.abs((across(i) - left) / width - 0.5)
      const v = (pos[i + 1] - low) / height
      const t = upper ? v : 1 - v
      const edge = smoothstep(lateral, 0.29, 0.5)
      const neck = smoothstep(t, 0.26, 0.89)
      const tip = 1 - smoothstep(t, 0, 0.22)
      // Occlusion at contact points, warm dentine at the neck and less
      // opaque enamel over the rounded incisal edge. Only alter the rest
      // shape. The entire treatment follows the original jaw deltas.
      const shade = (1 - 0.56 * edge) * (1 - 0.62 * neck) * (1 - 0.15 * tip)
      color[i] *= shade * (1 - 0.13 * tip)
      color[i + 1] *= shade * (1 - 0.14 * neck)
      color[i + 2] *= shade * (1 - 0.3 * neck + 0.1 * tip)
      pos[i + 1] += (upper ? 1 : -1) * edge * tip * height * 0.036
    }
  }
}

function bindDetail(
  name: string,
  g: BufferGeometry,
  material: MeshStandardMaterial,
  skeleton: Skeleton,
) {
  const pos = g.attributes.position
  const joints = new Uint16Array(pos.count * 4)
  const weights = new Float32Array(pos.count * 4)
  const joint = (name: string) => skeleton.bones.findIndex((b) => b.name === name)
  const head = joint('Head'),
    left = joint('LeftEye'),
    right = joint('RightEye')
  for (let i = 0; i < pos.count; i++) {
    const eye = pos.getX(i) > 0 ? left : right
    joints[4 * i] = name === 'Eyes' && eye >= 0 ? eye : head
    weights[4 * i] = 1
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  g.computeVertexNormals()
  g.morphTargetsRelative = true
  const mesh = new SkinnedMesh(g, material)
  mesh.bind(skeleton)
  mesh.name = name
  mesh.frustumCulled = false
  return mesh
}

function oralGeometry(points: Float32Array) {
  const g = new BufferGeometry()
  const pos = new Float32Array((teeth.length / 7 + 226) * 3)
  const colors = new Float32Array(pos.length)
  const color = new Color()
  // MakeHuman's z_scale is vertical in the original Blender binding.
  const dy = Math.abs(points[15061 * 3 + 1] - points[14993 * 3 + 1]) / 0.3132
  const dz = Math.abs(points[15061 * 3 + 2] - points[15068 * 3 + 2]) / 0.4465
  function place(input: Float32Array, output: Float32Array, rest: boolean) {
    for (let k = 0, i = 0; k < teeth.length; k += 7, i += 3) {
      const a = teeth[k] * 3,
        b = teeth[k + 1] * 3,
        c = teeth[k + 2] * 3
      const u = teeth[k + 3] * 0.0001,
        v = teeth[k + 4] * 0.0001
      for (let j = 0; j < 3; j++)
        output[i + j] = u * input[a + j] + v * input[b + j] + (1 - u - v) * input[c + j]
      if (rest) {
        // Keep the upper incisal edge slightly below the relaxed lip,
        // with the lower arcade recessed behind it.
        const upper = a >= 15060 * 3
        output[i + 1] += dy * (teeth[k + 5] * 0.0001 - (upper ? 0.043 : 0.045))
        output[i + 2] += dz * (teeth[k + 6] * 0.0001 - (upper ? 0 : 0.008))
        const depth = Math.max(0, points[474 * 3 + 2] - output[i + 2] - 0.009)
        color
          .set('#f3e3cd')
          .multiplyScalar((upper ? 0.79 : 0.14) * Math.exp(-depth * 94))
          .toArray(colors, i)
      }
    }
    const start = (teeth.length / 7) * 3
    output.set(input.subarray(13380 * 3, 13606 * 3), start)
    if (rest)
      for (let i = start; i < output.length; i += 3) {
        output[i + 1] -= dy * 0.028
        output[i + 2] -= dz * 0.031
        const depth = Math.max(0, points[474 * 3 + 2] - output[i + 2] - 0.016)
        // The palate blocks light toward the sides and back of the tongue.
        const x = output[i] - points[474 * 3]
        const side = Math.exp(-((x / 0.011) ** 2))
        const groove = Math.exp(-((x / 0.0016) ** 2))
        color
          .set('#bf6069')
          .multiplyScalar((0.025 + 0.37 * side - 0.12 * groove) * Math.exp(-depth * 98))
          .toArray(colors, i)
      }
  }
  place(points, pos, true)
  shadeTeeth(pos, colors)
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('color', new BufferAttribute(colors, 3))
  g.setIndex(triangles)
  g.morphAttributes.position = []
  return {
    geometry: g,
    add(name: string, shift: Float32Array) {
      const attr = new BufferAttribute(new Float32Array(pos.length), 3)
      attr.name = name
      place(shift, attr.array as Float32Array, false)
      g.morphAttributes.position!.push(attr)
    },
  }
}

// Coordinated tongue protrusion requires jaw clearance. Round vowels
// retain the lip shape of the original unit but move the lower teeth too.
const jawMix: Record<string, number> = {
  tongueOut: 0.36,
  mouthFunnel: 0.103,
  viseme_CH: 0.054,
  viseme_I: 0.034,
  viseme_O: 0.18,
  viseme_U: 0.074,
  viseme_PP: 0.047,
  mouthClose: 0.78 * 0.37,
}
const rise = shapes.filter((s) => s.name.startsWith('mouthUpperUp'))
const jaw = shapes.find((s) => s.name === 'jawOpen')!.records
function amplitude(name: string, points: Float32Array) {
  if (name.startsWith('eyeBlink')) {
    const [top, low] = name.endsWith('Left') ? [6785, 6828] : [1, 44]
    return Math.max(0.48, Math.min(1.12, (points[3 * top + 1] - points[3 * low + 1]) / 0.0108))
  }
  if (name.startsWith('mouthSmile')) return 0.56
  if (name.startsWith('cheekSquint')) return 0.57
  if (name.startsWith('eyeSquint')) return 0.74
  if (name === 'viseme_PP') return 0.54
  if (name === 'mouthClose') return 0.37
  if (name === 'jawOpen') return 0.78
  return 1
}

// The inner mouth has its own UV island, but shares a material with the
// skin. Attenuate ambient light there and along the first two lip loops.
const inside = new Set<number>()
for (const [a, b] of [
  [524, 710],
  [3709, 3730],
  [5347, 5350],
  [5355, 5359],
  [5365, 5366],
  [7269, 7433],
  [10377, 10398],
  [11949, 11952],
  [11957, 11961],
  [11967, 11968],
]) {
  for (let i = a; i <= b; i++) inside.add(i)
}
const seam = new Set([
  420, 421, 434, 435, 436, 445, 446, 514, 515, 516, 517, 518, 519, 520, 521, 522, 523, 3708, 3731,
  5360, 7180, 7181, 7194, 7195, 7196, 7205, 7206, 7261, 7262, 7263, 7264, 7265, 7266, 7267, 7268,
  10376, 10399, 11962,
])
const upperLip = [
  3732, 433, 418, 419, 469, 5362, 470, 471, 472, 473, 474, 7229, 7228, 7227, 7226, 11964, 7225,
  7179, 7178, 7193, 10400,
]
const lowerLip = [444, 437, 475, 481, 487, 493, 7242, 7236, 7230, 7197, 7204]
// Estimate the portion of the diffuse hemisphere blocked by neighboring
// triangles in the nostrils, lid folds and ears. Gather by source vertex to
// keep both sides of each UV cut identical. Retain warmth in deep creases.
function creaseTint(geometry: BufferGeometry, ids: ArrayLike<number>, points: Float32Array) {
  const tint = new Float32Array(ids.length * 3).fill(1)
  const normal = geometry.attributes.normal.array
  const index = geometry.index!.array
  const n = points.length / 3
  const weight = new Uint16Array(n)
  const cover = new Float32Array(n)
  const chin = points[13606 * 3 + 1] - 0.122
  for (let i = 0; i < index.length; i++) {
    const a = index[i],
      b = index[i % 3 === 2 ? i - 2 : i + 1]
    const id = ids[a],
      p = 3 * id,
      q = 3 * ids[b],
      k = 3 * a
    if (points[p + 1] < chin) continue
    const x = points[q] - points[p],
      y = points[q + 1] - points[p + 1],
      z = points[q + 2] - points[p + 2]
    const angle =
      (x * normal[k] + y * normal[k + 1] + z * normal[k + 2]) /
      Math.max(0.0007, Math.hypot(x, y, z))
    cover[id] += Math.max(0, angle - 0.012)
    weight[id]++
  }
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    if (!weight[id]) continue
    const a = Math.min(0.74, (2.36 * cover[id]) / weight[id])
    tint[3 * i] = 1 - 0.82 * a
    tint[3 * i + 1] = 1 - a
    tint[3 * i + 2] = 1 - 0.98 * a
  }
  return tint
}

function settleLips(geometry: BufferGeometry, ids: ArrayLike<number>, points: Float32Array) {
  const pos = geometry.attributes.position,
    tint = creaseTint(geometry, ids, points)
  const contact = new Map<number, number>()
  // For the neutral expression close only the gap between the lip edges.
  // The lower lip has half the sample count of the arch above it.
  for (let i = 0; i < lowerLip.length; i++) {
    const low = lowerLip[i],
      j = i * 2
    const high = upperLip[j]
    const shift =
      Math.min(0.0038, Math.max(0, points[3 * high + 1] - points[3 * low + 1] + 0.00062)) * 0.5
    contact.set(high, -shift)
    contact.set(low, shift)
  }
  for (let j = 1; j < upperLip.length; j += 2) {
    contact.set(
      upperLip[j],
      0.5 * ((contact.get(upperLip[j - 1]) ?? 0) + (contact.get(upperLip[j + 1]) ?? 0)),
    )
  }
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i],
      dy = contact.get(id)
    if (dy !== undefined && pos) pos.setY(i, pos.getY(i) + dy)
    const ambient = inside.has(id) ? 0.033 : seam.has(id) ? 0.136 : dy !== undefined ? 0.52 : 1
    for (let j = 0; j < 3; j++) tint[3 * i + j] *= ambient
  }
  geometry.setAttribute('color', new BufferAttribute(tint, 3))
}

// Match the upper margin to the curved lower rim at closure. This accounts
// for unequal sample counts, eye slant and asymmetric fitted faces. Spread
// the correction through a narrow band above the lashes to avoid a crease.
function sealLid(name: string, rest: Float32Array, shift: Float32Array) {
  const { upper, lower, sign } = lids.find((s) => name.endsWith(s.side))!
  const at = (id: number, axis: number) => rest[3 * id + axis] + shift[3 * id + axis]
  const x = (id: number) => sign * at(id, 0)
  const line = Array.from<number>(lower).sort((a, b) => x(a) - x(b))
  const moves = upper.map((id) => {
    const px = x(id)
    const next = line.findIndex((j) => x(j) > px)
    const i = next < 0 ? line.length - 1 : Math.max(1, next)
    const a = line[i - 1],
      b = line[i]
    const f = Math.min(1, Math.max(0, (px - x(a)) / Math.max(0.00001, x(b) - x(a))))
    const target = (axis: number) => at(a, axis) * (1 - f) + at(b, axis) * f
    const mix = Math.min(1, Math.max(0, (px - x(line[0]) + 0.001) / 0.0016))
    return {
      id,
      y: mix * (target(1) - 0.00034 - at(id, 1)),
      z: mix * (target(2) + 0.00024 - at(id, 2)),
    }
  })
  for (let i = 0; i < shift.length; i += 3) {
    if (shift[i + 1] >= 0 || sign * rest[i] < 0) continue
    let weight = 0,
      y = 0,
      z = 0
    for (const move of moves) {
      const j = 3 * move.id
      const d =
        (rest[i] - rest[j]) ** 2 +
        (rest[i + 1] - rest[j + 1]) ** 2 +
        (rest[i + 2] - rest[j + 2]) ** 2
      const w = Math.max(0, 1 - d / 0.000018) ** 2
      if (w > weight) {
        weight = w
        y = move.y
        z = move.z
      }
    }
    shift[i + 1] += weight * y
    shift[i + 2] += weight * z
  }
}

export function realExpressions(
  geometry: BufferGeometry,
  sourceIds: ArrayLike<number>,
  points: Float32Array,
  skeleton: Skeleton,
  iris: string,
  hairColor: string,
  eyeliner = false,
  style: Portrait['brow'] = 'natural',
  refine = false,
  age = 0,
): SkinnedMesh[] {
  settleLips(geometry, sourceIds, points)
  const mouth = oralGeometry(points)
  // Settle the upper lids slightly over the iris at rest. Apply the same
  // correction to the lash anchors and leave clearance for a full blink.
  const lidRest = 0.058
  const resting = points.slice()
  for (const { name, records } of shapes) {
    if (!name.startsWith('eyeBlink')) continue
    const k = 0.0001 * lidRest * amplitude(name, points)
    for (let i = 0; i < records.length; i += 4) {
      for (let j = 0; j < 3; j++) resting[3 * records[i] + j] += k * records[i + j + 1]
    }
  }
  const pos = geometry.attributes.position
  for (let i = 0; i < sourceIds.length; i++) {
    const id = sourceIds[i]
    for (let k = 0; k < 3; k++) {
      const idx = 3 * id + k
      if (resting[idx] !== points[idx])
        pos.setComponent(i, k, pos.getComponent(i, k) + resting[idx] - points[idx])
    }
  }
  const shift = new Float32Array(points.length)
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = []
  for (const { name, records } of shapes) {
    shift.fill(0)
    let oral = false
    function blend(input: Int16Array, weight: number) {
      const gain = weight * 0.0001
      for (let j = 0; j < input.length; j += 4) {
        const id = input[j]
        if (id >= 13380) oral = true
        shift[3 * id] += input[j + 1] * gain
        shift[3 * id + 1] += input[j + 2] * gain
        shift[3 * id + 2] += input[j + 3] * gain
      }
    }
    blend(records, amplitude(name, points) * (name.startsWith('eyeBlink') ? 1 - lidRest : 1))
    if (jawMix[name]) blend(jaw, jawMix[name])
    if (name === 'viseme_aa' || name === 'jawOpen')
      for (const { records } of rise) blend(records, 0.38)
    // The source mouthClose is a corrective for a fully open jaw. Neutralize
    // that opening in the target so direct glTF sliders cannot invert the lips.
    if (name === 'mouthClose') for (const { records } of rise) blend(records, 0.2 * 0.37)
    if (name.startsWith('eyeLookUp')) {
      const wide = shapes.find((s) => s.name === name.replace('LookUp', 'Wide'))!
      blend(wide.records, 0.23)
    }
    if (name.startsWith('eyeBlink')) sealLid(name, resting, shift)
    const delta = new Float32BufferAttribute(sourceIds.length * 3, 3)
    delta.name = name
    for (let i = 0; i < sourceIds.length; i++) {
      // UV seams can duplicate vertices. Transfer the same motion to
      // every copy before the mesh is subdivided.
      const k = sourceIds[i] * 3
      delta.setXYZ(i, shift[k], shift[k + 1], shift[k + 2])
    }
    geometry.morphAttributes.position.push(delta)
    if (oral) mouth.add(name, shift)
  }
  const edge = refine ? refineHead(geometry, points[13606 * 3 + 1]) : undefined
  if (refine) expressionRelief(geometry, points, age)
  return [
    bindDetail(
      'Brows',
      eyebrows(geometry, style, hairColor),
      new MeshPhysicalMaterial({
        specularIntensity: 0.24,
        transparent: true,
        opacity: 0.59,
        forceSinglePass: true,
        vertexColors: true,
        roughness: 0.84,
        side: DoubleSide,
      }),
      skeleton,
    ),
    bindDetail('Eyes', ...eyes(points, iris), skeleton),
    bindDetail(
      'Lashes',
      eyelashes(geometry, sourceIds, hairColor, eyeliner, edge),
      new MeshPhysicalMaterial({
        specularIntensity: 0.26,
        transparent: true,
        opacity: 0.65,
        forceSinglePass: true,
        vertexColors: true,
        side: DoubleSide,
        roughness: 0.78,
      }),
      skeleton,
    ),
    bindDetail(
      'Mouth',
      mouth.geometry,
      new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.43, specularIntensity: 0.12 }),
      skeleton,
    ),
  ]
}
