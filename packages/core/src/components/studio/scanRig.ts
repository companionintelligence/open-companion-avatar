import { separateEyes } from './scanEyes'
import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Quaternion,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type MeshStandardMaterial
} from 'three'
import { fingerSkin, type Digit } from './scanHandSkin'
import { animateFace, expressionFit, type ExpressionFrame } from './scanExpression'

const parts = ['Wolf3D_Body', 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom', 'Wolf3D_Head']
const mid = (a: Vector3, b: Vector3, t = 0.5) => a.clone().lerp(b, t)
const right = new Vector3(1, 0, 0)
const up = new Vector3(0, 1, 0)
type Frame = { at: Vector3; rotation: Quaternion; bone: Bone; id: number }

// Build local frames from observed axes. Keeping +Y along each limb lets
// the motion tools change its direction without replacing its lengths.
function rotation(at: Vector3, end: Vector3, across: Vector3) {
  const y = end.clone().sub(at).normalize()
  const z = new Vector3().crossVectors(across, y)
  if (z.lengthSq() < 1e-6) z.crossVectors(Math.abs(y.x) < 0.9 ? right : up, y)
  z.normalize()
  const x = new Vector3().crossVectors(y, z)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)).normalize()
}

function armature(p: Vector3[], top: number, hands: number[][][]) {
  const root = new Group()
  root.name = 'Armature'
  const bones: Bone[] = []
  const digits: Digit[] = []
  const segments: { id: number; start: Vector3; axis: Vector3; length: number; r0: number; r1: number }[] = []
  function joint(parent: Frame | undefined, name: string, at: Vector3, q = new Quaternion()): Frame {
    const bone = new Bone()
    bone.name = name
    bone.position.copy(at)
    bone.quaternion.copy(q)
    if (parent) {
      const inverse = parent.rotation.clone().invert()
      bone.position.sub(parent.at).applyQuaternion(inverse)
      // Consecutive phalanges can share exactly the same bind orientation.
      // Avoid storing the rounded product q⁻¹q as w = 1 + epsilon in glTF.
      if (parent.rotation === q) bone.quaternion.identity()
      else bone.quaternion.premultiply(inverse).normalize()
      parent.bone.add(bone)
    } else root.add(bone)
    return { at, rotation: q, bone, id: bones.push(bone) - 1 }
  }
  const hips = mid(p[23], p[24]),
    shoulders = mid(p[11], p[12])
  const scale = hips.y
  const half = shoulders.distanceTo(p[11])
  if (scale <= 0.2 || hips.y >= shoulders.y || top <= shoulders.y || p[11].x <= p[12].x || p[23].x <= p[24].x)
    throw new Error('Keep your whole body in view and face the camera in the first photo.')
  function segment(
    parent: Frame | undefined,
    name: string,
    at: Vector3,
    end: Vector3,
    r0: number,
    r1 = r0,
    across = right
  ) {
    const axis = end.clone().sub(at)
    const length = axis.length()
    if (length < 0.005 * scale) throw new Error('Keep your arms and legs apart so the joints are visible.')
    const frame = joint(parent, name, at, parent ? rotation(at, end, across) : new Quaternion())
    segments.push({ id: frame.id, start: at, axis: axis.normalize(), length, r0: r0 * scale, r1: r1 * scale })
    return frame
  }
  const spineBase = mid(hips, shoulders, 0.19)
  const spineMid = mid(hips, shoulders, 0.45)
  const chest = mid(hips, shoulders, 0.73)
  const neck = mid(shoulders, hips, -0.055)
  const ear = mid(p[7], p[8])
  const headAxis =
    ear.y > neck.y + 0.045 * scale && ear.y < top && ear.distanceTo(shoulders) < 0.34 * scale
      ? ear
      : mid(shoulders, new Vector3(shoulders.x, top, shoulders.z))
  const head = mid(neck, headAxis, 0.34)
  const crown = new Vector3(headAxis.x, top, headAxis.z)
  const torso = Math.min(0.2, Math.max(0.11, (half * 0.85) / scale))
  const pelvis = segment(undefined, 'Hips', hips, spineBase, torso, torso * 0.94)
  const lower = segment(pelvis, 'Spine', spineBase, spineMid, torso * 0.94, torso)
  const middle = segment(lower, 'Spine1', spineMid, chest, torso)
  const upper = segment(middle, 'Spine2', chest, neck, torso, 0.084)
  const collar = segment(upper, 'Neck', neck, head, 0.073)
  const skull = segment(collar, 'Head', head, crown, 0.1, 0.115)
  joint(skull, 'HeadTop_End', crown)
  for (const i of [0, 1]) {
    const side = i === 0 ? 'Left' : 'Right'
    const sign = i === 0 ? 1 : -1
    const eye = p[2 + i * 3]
    const estimated = headAxis.clone().add(new Vector3(0.033 * sign, 0.012, 0.075).multiplyScalar(scale))
    joint(
      skull,
      side + 'Eye',
      eye.y > head.y && eye.y < top && eye.distanceTo(estimated) < 0.065 * scale ? eye : estimated
    )
    const shoulder = p[11 + i],
      elbow = p[13 + i],
      wrist = p[15 + i]
    const clavicle = mid(shoulders, shoulder, 0.34)
    const lateral = new Vector3(0, 0, -sign)
    const strap = segment(upper, side + 'Shoulder', clavicle, shoulder, 0.092, 0.08, lateral)
    const arm = segment(strap, side + 'Arm', shoulder, elbow, 0.078, 0.057, lateral)
    const forearm = segment(arm, side + 'ForeArm', elbow, wrist, 0.057, 0.044, lateral)
    const pinky = p[17 + i],
      index = p[19 + i]
    const palm = mid(pinky, index)
    const direction = wrist.clone().sub(elbow).normalize()
    const observed = palm.clone().sub(wrist)
    if (observed.length() > 0.04 * scale && observed.length() < 0.22 * scale && direction.dot(observed) > 0)
      direction.lerp(observed.normalize(), 0.7).normalize()
    const length = Math.min(0.2 * scale, Math.max(0.13 * scale, wrist.distanceTo(elbow) * 0.63))
    const measured = hands[i]?.length === 21 ? hands[i].map((v) => new Vector3().fromArray(v)) : undefined
    const tip = measured?.[12] ?? wrist.clone().addScaledVector(direction, length)
    const thumbAxis = measured ? measured[17].clone().sub(measured[5]).normalize().multiplyScalar(sign) : lateral
    const hand = segment(forearm, side + 'Hand', wrist, tip, 0.047, 0.047, thumbAxis)
    const across = right.clone().applyQuaternion(hand.rotation).multiplyScalar(-sign)
    for (const [k, name] of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].entries()) {
      if (measured) {
        const points = measured.slice(k * 4 + 1, k * 4 + 5)
        const ids = [hand.id]
        let parent = hand
        for (let j = 0; j < 4; j++) {
          const turn: Quaternion = j === 3 ? parent.rotation : rotation(points[j], points[j + 1], thumbAxis)
          parent = joint(parent, side + 'Hand' + name + (j + 1), points[j], turn)
          ids.push(parent.id)
        }
        digits.push({ points, ids, tag: 1 + 5 * i + k })
        continue
      }
      // If the hand was occluded, infer knuckles for palm targets and
      // leave the unmodified scan bound to the hand as a single surface.
      const thumb = k === 0
      const base = mid(wrist, tip, thumb ? 0.15 : 0.49).addScaledVector(across, (2.25 - k) * length * 0.105)
      const end = mid(wrist, tip, [0.65, 0.95, 1, 0.94, 0.8][k]).addScaledVector(
        across,
        (2.25 - k) * length * (thumb ? 0.178 : 0.125)
      )
      const turn = rotation(base, end, lateral)
      let parent = hand
      for (const n of [1, 2, 3, 4]) parent = joint(parent, side + 'Hand' + name + n, mid(base, end, (n - 1) / 3), turn)
    }
    const hip = p[23 + i],
      knee = p[25 + i],
      ankle = p[27 + i]
    const footTip = p[31 + i]
    const toe =
      footTip.z > ankle.z + 0.06 * scale &&
      footTip.y <= ankle.y + 0.015 * scale &&
      footTip.y >= -0.025 * scale &&
      ankle.distanceTo(footTip) < 0.34 * scale
        ? footTip
        : new Vector3(ankle.x, 0.025 * scale, ankle.z + 0.196 * scale)
    const ball = mid(ankle, toe, 0.68)
    ball.y = toe.y + (ankle.y - toe.y) * 0.08
    const legAxis = new Vector3(-1, 0, 0)
    const thigh = segment(pelvis, side + 'UpLeg', hip, knee, 0.109, 0.075, legAxis)
    const shin = segment(thigh, side + 'Leg', knee, ankle, 0.075, 0.058, legAxis)
    const foot = segment(shin, side + 'Foot', ankle, ball, 0.074, 0.068, legAxis)
    const toes = segment(foot, side + 'ToeBase', ball, toe, 0.068, 0.063, legAxis)
    joint(toes, side + 'Toe_End', toe, toes.rotation)
  }
  root.updateMatrixWorld(true)
  return { root, skeleton: new Skeleton(bones), segments, hips, neck, scale, digits }
}

type Rig = ReturnType<typeof armature>

// Weight the actual scan vertices against tapered segments in the measured
// pose. Work on welded positions, so UV islands and later fabric splits get
// exactly the same deformation along their edges.
function weightField(geometry: BufferGeometry, rig: Rig, tags?: Float32Array) {
  const digits: number[] = []
  const { position } = geometry.attributes
  const index = geometry.index!.array
  const points: Vector3[] = []
  const keys = new Map<string, number>()
  const point = new Vector3()
  const ids = Uint32Array.from({ length: position.count }, (_, i) => {
    point.fromBufferAttribute(position, i)
    const key = Math.round(point.x * 1e5) + '/' + Math.round(point.y * 1e5) + '/' + Math.round(point.z * 1e5)
    let id = keys.get(key)
    if (id === undefined) {
      id = points.push(point.clone()) - 1
      keys.set(key, id)
      digits.push(tags?.[i] ?? 0)
    }
    return id
  })
  const { segments } = rig
  const stride = segments.length
  let field = new Float32Array(points.length * stride)
  const buffer = new Float32Array(stride)
  const delta = new Vector3()
  for (let i = 0; i < points.length; i++) {
    let best = Infinity
    for (let k = 0; k < stride; k++) {
      const { start, axis, length, r0, r1 } = segments[k]
      delta.subVectors(points[i], start)
      const along = Math.max(0, Math.min(length, delta.dot(axis)))
      const r = r0 + ((r1 - r0) * along) / length
      // Variance grows linearly with limb radius. Squaring the radius
      // would pull inner sleeves towards the much wider rib cage.
      const d = delta.addScaledVector(axis, -along).lengthSq() / (r * 0.106 * rig.scale)
      buffer[k] = d
      best = Math.min(best, d)
    }
    let total = 0
    for (let k = 0; k < stride; k++) {
      const gap = buffer[k] - best
      buffer[k] = gap > 6 ? 0 : Math.exp(-1.65 * gap)
      total += buffer[k]
    }
    for (let k = 0; k < stride; k++) field[i * stride + k] = buffer[k] / total
  }
  // Diffuse over triangle edges only. Nearby surfaces that do not share
  // topology (e.g. the sleeve and waist) must not exchange weights.
  const degree = new Uint32Array(points.length)
  for (let i = 0; i < index.length; i++) degree[ids[index[i]]] += 2
  let next = new Float32Array(field.length)
  for (let pass = 0; pass < 12; pass++) {
    next.fill(0)
    for (let i = 0; i < index.length; i++) {
      const a = ids[index[i]] * stride,
        b = ids[index[i % 3 === 2 ? i - 2 : i + 1]] * stride
      for (let k = 0; k < stride; k++) {
        next[a + k] += field[b + k]
        next[b + k] += field[a + k]
      }
    }
    for (let i = 0; i < points.length; i++) {
      const t = degree[i] ? 0.52 / degree[i] : 0
      for (let j = i * stride; j < (i + 1) * stride; j++) next[j] = field[j] * 0.48 + next[j] * t
    }
    const temp = field
    field = next
    next = temp
  }
  const indices = new Uint16Array(points.length * 4)
  const weights = new Float32Array(points.length * 4)
  const labels = new Uint8Array(points.length)
  const names = segments.map((s) => rig.skeleton.bones[s.id].name)
  const soles = ['Left', 'Right'].map((side) => ({
    shin: names.indexOf(side + 'Leg'),
    foot: names.indexOf(side + 'Foot')
  }))
  const leftAnkle = segments[names.indexOf('LeftFoot')].start
  const rightAnkle = segments[names.indexOf('RightFoot')].start
  for (let i = 0; i < points.length; i++) {
    // Diffusion can give a flat heel substantial shin influence. Keep
    // the sole on the planted foot, blending up toward the ankle. Transfer
    // the same amount of weight so the toe bend and total are preserved.
    for (const { shin, foot } of soles) {
      const ankle = segments[foot].start.y
      if (points[i].y >= ankle || ankle <= 0) continue
      const t = Math.min(1, (ankle - points[i].y) / (0.75 * ankle))
      const shift = field[i * stride + shin] * t * t * (3 - 2 * t)
      field[i * stride + shin] -= shift
      field[i * stride + foot] += shift
    }
    const base = i * 4
    let fifth = 0
    let sleeves = 0,
      hands = 0
    for (let k = 0; k < stride; k++) {
      const value = field[i * stride + k]
      if (value <= 0) continue
      if (names[k].endsWith('Arm')) sleeves += value
      if (names[k].endsWith('Hand')) hands += value
      let j = base + 3
      if (value <= weights[j]) {
        fifth = Math.max(fifth, value)
        continue
      }
      fifth = weights[j]
      while (j > base && weights[j - 1] < value) {
        indices[j] = indices[j - 1]
        weights[j] = weights[j - 1]
        j--
      }
      indices[j] = segments[k].id
      weights[j] = value
    }
    // A glTF vertex gets four influences. Fade a joint out as its weight
    // crosses fifth place, avoiding a visible step across the collar.
    const threshold = Math.min(fifth, 0.9 * weights[base])
    for (let k = base; k < base + 4; k++) weights[k] -= threshold
    const total = weights[base] + weights[base + 1] + weights[base + 2] + weights[base + 3]
    for (let k = base; k < base + 4; k++) {
      weights[k] /= total
      if (!weights[k]) indices[k] = 0
    }
    // Pose landmarks alone cannot determine garment cut. Use the neck,
    // wrists, hip line and ankles as the editable cloth region's borders.
    const v = points[i]
    if ((digits[i] || hands > 0.3) && rig.digits.length && fingerSkin(v, rig.digits, indices, weights, base, digits[i]))
      continue
    const foot = v.x >= rig.hips.x ? leftAnkle : rightAnkle
    const collar = rig.neck.y + Math.min(0.05, Math.abs(v.x - rig.neck.x) * 0.27)
    if (v.y > collar || hands > 0.44 || v.y < foot.y + 0.013 * rig.scale) continue
    labels[i] = sleeves > 0.45 || v.y > rig.hips.y + 0.026 * rig.scale ? 1 : 2
  }
  return { ids, indices, weights, labels }
}

// Partition original triangles rather than overlaying new clothing. A seam
// shared by different panels becomes an attachment line for live cloth.
export function rigScan(
  geometry: BufferGeometry,
  material: MeshStandardMaterial,
  joints: Vector3[],
  hands: number[][][] = [],
  tags?: Float32Array,
  expression?: ExpressionFrame
): Scene {
  const { position } = geometry.attributes
  const source = geometry.index?.array
  if (
    !source?.length ||
    source.length % 3 ||
    !position?.count ||
    !position.array.every(Number.isFinite) ||
    joints.length !== 33 ||
    joints.some((p) => !Number.isFinite(p.x + p.y + p.z)) ||
    source.some((i) => i >= position.count)
  )
    throw new Error('The scan is incomplete. Capture a standing pose with the whole body visible.')
  geometry.computeBoundingBox()
  const rig = armature(joints, geometry.boundingBox!.max.y, hands)
  const { ids, indices, weights, labels } = weightField(geometry, rig, tags)
  // Keep morph buffers confined to the front of the face. The original
  // skin and normal attributes are shared exactly across its perimeter.
  const fit = expressionFit(geometry, expression)
  if (fit) for (let i = 0; i < position.count; i++) if (labels[ids[i]] === 0 && fit.contains(i)) labels[ids[i]] = 3
  const membership = new Uint8Array(labels.length)
  const triangles = parts.map(() => [] as number[])
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i],
      b = source[i + 1],
      c = source[i + 2]
    const first = labels[ids[a]],
      second = labels[ids[b]],
      third = labels[ids[c]]
    const label = second === third ? second : first
    triangles[label].push(a, b, c)
    for (const j of [a, b, c]) membership[ids[j]] |= 1 << label
  }
  const scene = new Scene()
  scene.add(rig.root)
  for (const [part, faces] of triangles.entries()) {
    if (!faces.length) continue
    const local = new Int32Array(position.count).fill(-1)
    const vertices: number[] = []
    const pins: number[] = []
    for (let i = 0; i < faces.length; i++) {
      const j = faces[i]
      if (local[j] < 0) {
        local[j] = vertices.push(j) - 1
        if (membership[ids[j]] !== 1 << part) pins.push(local[j])
      }
      faces[i] = local[j]
    }
    const g = new BufferGeometry()
    g.setIndex(faces)
    for (const [name, attr] of Object.entries(geometry.attributes)) {
      const size = attr.itemSize
      const values = new Float32Array(vertices.length * size)
      for (let i = 0; i < vertices.length; i++)
        for (let k = 0; k < size; k++) values[i * size + k] = attr.getComponent(vertices[i], k)
      g.setAttribute(name, new Float32BufferAttribute(values, size))
    }
    const count = vertices.length * 4
    const read = (i: number) => ids[vertices[i >> 2]] * 4 + (i % 4)
    g.setAttribute(
      'skinIndex',
      new Uint16BufferAttribute(
        Uint16Array.from({ length: count }, (_, i) => indices[read(i)]),
        4
      )
    )
    g.setAttribute(
      'skinWeight',
      new Float32BufferAttribute(
        Float32Array.from({ length: count }, (_, i) => weights[read(i)]),
        4
      )
    )
    if (part === 3 && fit) {
      for (const { name, geometry } of separateEyes(g, fit, pins, rig.skeleton)) {
        const eye = new SkinnedMesh(geometry, material)
        eye.name = name
        eye.frustumCulled = false
        scene.add(eye)
        eye.bind(rig.skeleton, new Matrix4())
      }
    }
    const interior = part === 3 && fit ? animateFace(g, fit, pins) : undefined
    const mesh = new SkinnedMesh(g, material)
    mesh.name = parts[part]
    mesh.frustumCulled = false
    if (part === 1 || part === 2) mesh.userData.scanPins = pins
    scene.add(mesh)
    mesh.bind(rig.skeleton, new Matrix4())
    if (interior) {
      const mouth = new SkinnedMesh(interior.geometry, interior.material)
      mouth.name = 'Wolf3D_Teeth'
      mouth.frustumCulled = false
      scene.add(mouth)
      mouth.bind(rig.skeleton, new Matrix4())
    }
  }
  scene.updateMatrixWorld(true)
  return scene
}
