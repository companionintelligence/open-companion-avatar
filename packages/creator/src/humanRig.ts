import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  MeshStandardMaterial,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type Texture
} from 'three'
import type { View } from './humanMask'

type V = [number, number, number]
const clamp = MathUtils.clamp
function segment(p: Vector3, a: Vector3, b: Vector3, line: Vector3, temp: Vector3) {
  line.subVectors(b, a)
  const t = clamp(temp.subVectors(p, a).dot(line) / Math.max(1e-12, line.lengthSq()), 0, 1)
  return temp.copy(a).addScaledVector(line, t).distanceToSquared(p)
}
export function rigHuman(geometry: BufferGeometry, map: Texture, front: View, height: number) {
  const root = new Scene(),
    armature = new Group()
  armature.name = 'Armature'
  root.add(armature)
  const pos = geometry.attributes.position
  const joints: Bone[] = [],
    centers: Vector3[] = [],
    endpoints: number[] = []
  function joint(name: string, parent: number, point: V, link = true) {
    const node = new Bone()
    node.name = name
    centers.push(new Vector3(...point))
    node.position.set(...point).multiplyScalar(height)
    if (parent < 0) armature.add(node)
    else {
      joints[parent].attach(node)
      if (link) endpoints[parent] = joints.length
    }
    return joints.push(node) - 1
  }
  function observed(i: number, x: number, y: number): V {
    const p = front.points?.[i]
    if (!p) return [x, y, 0]
    const px = (p.x * front.pixels.width - front.center) / front.span,
      py = 1 - (p.y * front.pixels.height - front.top) / front.span
    return Math.abs(x - px) < 0.11 && Math.abs(y - py) < 0.1 ? [px, py, 0] : [x, y, 0]
  }
  const hips = joint('Hips', -1, [0, 0.515, 0])
  let upper = joint('Spine', hips, [0, 0.588, 0])
  upper = joint('Spine1', upper, [0, 0.683, 0])
  upper = joint('Spine2', upper, [0, 0.766, 0])
  const neck = joint('Neck', upper, [0, 0.837, 0])
  const head = joint('Head', neck, [0, 0.882, 0])
  joint('HeadTop_End', head, [0, 0.998, 0])
  const closures: number[] = []
  const sides = ['Left', 'Right']
  for (const [idx, side] of sides.entries()) {
    const s = idx ? -1 : 1
    const shoulder = observed(11 + idx, 0.105 * s, 0.808)
    const elbow = observed(13 + idx, 0.19 * s, 0.669)
    const wrist = observed(15 + idx, 0.25 * s, 0.552)
    const tip = observed(19 + idx, wrist[0] + s * 0.014, wrist[1] - 0.059)
    const collar = joint(side + 'Shoulder', upper, [0.027 * s, 0.795, 0], false)
    const arm = joint(side + 'Arm', collar, shoulder)
    const fore = joint(side + 'ForeArm', arm, elbow)
    const hand = joint(side + 'Hand', fore, wrist)
    const finger = joint(side + 'HandMiddle1', hand, tip)
    joint(side + 'HandMiddle3', finger, [tip[0], tip[1] - 0.016, tip[2]])
    const leg = observed(23 + idx, s * 0.06, 0.515)
    const knee = observed(25 + idx, s * 0.078, 0.274)
    knee[2] = 0.009
    const ankle = observed(27 + idx, s * 0.088, 0.045)
    ankle[2] = -0.012
    const thigh = joint(side + 'UpLeg', hips, leg, false)
    const shin = joint(side + 'Leg', thigh, knee)
    const foot = joint(side + 'Foot', shin, ankle)
    const toe = joint(side + 'ToeBase', foot, [ankle[0] + 0.006 * s, 0.021, 0.059])
    joint(side + 'Toe_End', toe, [ankle[0] + 0.01 * s, 0.02, 0.09])
    joint(side + 'Eye', head, [0.018 * s, 0.93, 0.046], false)
    closures.push(arm, fore, hand)
  }
  const ids = new Uint16Array(pos.count * 4),
    weights = new Float32Array(pos.count * 4)
  const point = new Vector3(),
    line = new Vector3(),
    tmp = new Vector3()
  const dist = new Float64Array(joints.length),
    best = new Int32Array(4)
  const layers = new Uint8Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i)
    const { x, y } = point
    const offset = i * 4
    best.fill(-1)
    dist.fill(Infinity)
    for (let k = 0; k < endpoints.length; k++) {
      const end = endpoints[k]
      if (end === undefined) continue
      const isArm = closures.includes(k)
      let value = segment(point, centers[k], centers[end], line, tmp)
      if (isArm && Math.abs(x) < 0.106 && y < 0.746) value += 0.016
      if (k <= upper && y > 0.52 && y < 0.77) value *= 0.64
      if (y > 0.857 && k === head) value *= 0.42
      dist[k] = value
      for (let m = 0; m < 4; m++) {
        if (best[m] >= 0 && dist[best[m]] <= value) continue
        for (let j = 3; j > m; j--) best[j] = best[j - 1]
        best[m] = k
        break
      }
    }
    let sum = 0
    for (let j = 0; j < 4; j++) {
      const k = best[j]
      ids[offset + j] = k
      const factor = k === head && y > 0.89 ? 1000 : 1
      sum += weights[offset + j] = factor * Math.exp((dist[best[0]] - dist[k]) / 0.00112)
    }
    for (let j = 0; j < 4; j++) weights[offset + j] /= sum
    if (y > 0.505 && y < 0.79 && Math.abs(x) < 0.115) layers[i] = 1
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(ids, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  const indices = geometry.index!.array
  const parts: number[][] = [[], []]
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    parts[layers[a] & layers[b] & layers[c]].push(a, b, c)
  }
  armature.updateMatrixWorld(true)
  const skeleton = new Skeleton(joints)
  // Duplicate only boundary vertices. A separate torso primitive lets a
  // cloth-aware editor isolate the shirt without simulation on the face.
  const boundary = new Set(parts[0])
  for (const [piece, triangles] of parts.entries()) {
    if (!triangles.length) continue
    const remap = new Map<number, number>()
    const geo = new BufferGeometry()
    geo.setIndex(
      triangles.map((i) => {
        if (!remap.has(i)) remap.set(i, remap.size)
        return remap.get(i)!
      })
    )
    for (const [name, a] of Object.entries(geometry.attributes)) {
      const out =
        name === 'skinIndex' ? new Uint16Array(remap.size * a.itemSize) : new Float32Array(remap.size * a.itemSize)
      remap.forEach((j, i) => {
        for (let k = 0; k < a.itemSize; k++)
          out[j * a.itemSize + k] = a.array[i * a.itemSize + k] * (name === 'position' ? height : 1)
      })
      geo.setAttribute(
        name,
        name === 'skinIndex' ? new Uint16BufferAttribute(out, 4) : new Float32BufferAttribute(out, a.itemSize)
      )
    }
    const material = new MeshStandardMaterial({ map, roughness: piece ? 0.94 : 0.81, metalness: 0 })
    const skin = new SkinnedMesh(geo, material)
    skin.name = piece ? 'Wolf3D_Outfit_Top' : 'CapturedBody'
    if (piece)
      skin.userData.scanPins = Array.from(remap)
        .filter(([id]) => boundary.has(id))
        .map(([, local]) => local)
    root.add(skin)
    skin.bind(skeleton)
  }
  geometry.dispose()
  root.updateMatrixWorld(true)
  return root
}
