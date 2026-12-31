import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix4,
  Quaternion,
  Skeleton,
  Uint16BufferAttribute,
  Vector3,
  type Scene,
} from 'three'
import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js'
import model from '../real/anatomy.json'
import { deformFace } from './faceShape'
import type { Recipe } from './types'
import { proportions, type Proportions } from './portraits'

type Surface = { uv: number[]; faces: number[] }
type Base = Surface & {
  base: number[]
  joints: [string, string, number[]][]
  skin: number[][]
}
type Piece = Surface & { fit: number[]; mask: number[]; scales: number[][] }
export type Part = keyof typeof model.pieces
const decode = <T>(s: string): T =>
  JSON.parse(new TextDecoder().decode(unzlibSync(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))))
let base: Base | undefined
const targets = new Map<string, number[]>()
const wardrobe = new Map<Part, Piece>()

function shape(b: Base, r: Recipe, change?: Partial<Proportions>) {
  const p = r.portrait!
  const pts = Float32Array.from(b.base, (x) => x / 100000)
  function add(key: string, weight: number) {
    if (!weight) return
    let t = targets.get(key)
    if (!t) {
      t = decode<number[]>(model.targets[key as keyof typeof model.targets])
      targets.set(key, t)
    }
    for (let i = 0; i < t.length; i += 4) {
      const start = 3 * t[i]
      for (let k = 0; k < 3; k++) pts[start + k] += (t[i + k + 1] * weight) / 10000
    }
  }
  const male = (100 + p.frame) / 200
  const old = Math.max(0, (r.age ?? 0) - 12) / 95
  const east = (p.structure + 100) / 200
  const west = (p.contour + 100) / 200
  for (const [sex, amount] of [
    ['female', 1 - male],
    ['male', male],
  ] as const) {
    for (const [age, strength] of [
      ['old', old],
      ['young', 1 - old],
    ] as const) {
      const mix = amount * strength
      add('asian' + sex + age, east * mix)
      add('african' + sex + age, (1 - east) * (1 - west) * mix)
      add('caucasian' + sex + age, (1 - east) * west * mix)
    }
    add('build' + sex + Number(r.build > 0), amount * Math.abs(r.build) * 0.0065)
  }
  const limits = {
    jaw: 0.75,
    faceWidth: 0.59,
    eyeSize: 0.42,
    eyeTilt: 0.56,
    browArch: 0.78,
    noseSize: 0.62,
    lipSize: 0.78,
    earSize: 0.55,
    shoulders: 0.42,
    hips: 0.54,
    cheek: 0.8,
    bridge: 0.58,
    mouth: 0.54,
  }
  const values = { ...r, ...p }
  if (change)
    for (const key of proportions) {
      values[key] = Math.max(-100, Math.min(100, (values[key] ?? 0) + (change[key] ?? 0)))
    }
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    const v = values[key] ?? 0
    add(key + Number(v > 0), (Math.abs(v) * limits[key]) / 100)
  }
  const eyeY = pts[13606 * 3 + 1]
  let ground = Infinity
  for (let i = 1; i < 13380 * 3; i += 3) ground = Math.min(ground, pts[i])
  for (let i = 0; i < pts.length; i += 3) {
    const s = Math.min(1, Math.max(0, (pts[i + 1] - eyeY + 0.16) / 0.09)) * r.headSize * 0.0008
    pts[i] *= 1 + s
    pts[i + 1] += (pts[i + 1] - eyeY) * s - ground + 0.024
    pts[i + 2] *= 1 + s
  }
  return pts
}

// A common horizontal rest pose keeps the authored wrist, finger and ankle
// weights usable by Studio and independent GLB players.
function bindPose(b: Base, pts: Float32Array, scene: Scene) {
  const bones = b.joints.map(([name, , ids]) => {
    const joint = new Bone()
    joint.name = name
    for (const i of ids) joint.position.add(new Vector3().fromArray(pts, 3 * i))
    joint.position.divideScalar(ids.length)
    if (!/^(Left|Right)/.test(name)) joint.position.x = 0
    return joint
  })
  const map = new Map(bones.map((o) => [o.name, o]))
  const armature = new Group()
  armature.name = 'Armature'
  scene.add(armature)
  const corrections = new Map<string, Matrix4>()
  for (const [side, s] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const pos = (name: string) => map.get(side + name)!.position
    function align(from: string, to: string, axis: Vector3, roll?: Vector3) {
      const start = pos(from)
      const parent = b.joints[bones.indexOf(map.get(side + from)!)][1]
      const inherit = corrections.get(parent) ?? new Matrix4()
      const origin = start.clone().applyMatrix4(inherit)
      const dir = pos(to).clone().sub(start).normalize()
      const q = new Quaternion().setFromUnitVectors(dir, axis)
      if (roll) {
        const across = roll.applyQuaternion(q)
        const angle = Math.atan2(across.y, across.z)
        q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle))
      }
      const m = new Matrix4().makeRotationFromQuaternion(q)
      m.setPosition(origin.sub(start.clone().applyMatrix4(m)))
      corrections.set(side + from, m)
    }
    const horizontal = new Vector3(s, 0, 0)
    align('Arm', 'ForeArm', horizontal)
    align('ForeArm', 'Hand', horizontal)
    align('Hand', 'HandMiddle1', horizontal, pos('HandIndex1').clone().sub(pos('HandPinky1')))
    for (const bone of bones)
      if (bone.name.startsWith(side + 'Hand'))
        corrections.set(bone.name, corrections.get(side + 'Hand')!)
    const ankle = pos('Foot'),
      hip = pos('UpLeg')
    const shift = -Math.atan2(ankle.x - hip.x, hip.y - ankle.y)
    const leg = new Matrix4().makeRotationZ(shift)
    leg.setPosition(hip.clone().sub(hip.clone().applyMatrix4(leg)))
    const foot = new Matrix4().makeTranslation(ankle.clone().applyMatrix4(leg).sub(ankle))
    for (const name of ['UpLeg', 'Leg']) corrections.set(side + name, leg)
    for (const name of ['Foot', 'ToeBase']) corrections.set(side + name, foot)
  }
  const identity = new Matrix4()
  const transforms = bones.map((j) => corrections.get(j.name) ?? identity)
  bones.forEach((bone, i) => bone.position.applyMatrix4(transforms[i]))
  for (let i = 0; i < bones.length; i++) {
    const owner = map.get(b.joints[i][1]) ?? armature
    owner.add(bones[i])
  }
  // Convert from world to parent relative positions, children first.
  function local(parent: Bone | Group) {
    for (const child of parent.children as Bone[]) {
      local(child)
      child.position.sub(parent.position)
    }
  }
  local(armature)
  // Studio gestures use local +Y along the palm and +Z toward the palm
  // surface. Counterrotate knuckles so the actual rest hand stays put.
  for (const sign of [1, -1]) {
    const wrist = map.get((sign === 1 ? 'Left' : 'Right') + 'Hand')!
    wrist.quaternion.setFromRotationMatrix(
      new Matrix4().makeBasis(
        new Vector3(0, 0, -sign),
        new Vector3(sign, 0, 0),
        new Vector3(0, -1, 0),
      ),
    )
    const local = wrist.quaternion.clone().invert()
    for (const digit of wrist.children) {
      digit.position.applyQuaternion(local)
      digit.quaternion.copy(local)
    }
  }
  armature.updateMatrixWorld(true)
  return { armature, skeleton: new Skeleton(bones), transforms }
}

// Measurements exclude arms, fingers and helper geometry. Use the dominant
// bone on the undressed rest mesh, before binding it to a horizontal pose.
export function torsoVertices() {
  const b = (base ??= decode<Base>(model.body))
  const indices: number[] = []
  for (let i = 0; i < 13380; i++) {
    const pairs = b.skin[i]
    if (!pairs.length) continue
    let best = 0
    for (let j = 2; j < pairs.length; j += 2) if (pairs[j + 1] > pairs[best + 1]) best = j
    const joint = b.joints[pairs[best]][0]
    if (/Hips|Spine|Shoulder|UpLeg/.test(joint)) indices.push(i)
  }
  return indices
}

export function neutralPoints(recipe: Recipe, change?: Partial<Proportions>) {
  return shape((base ??= decode<Base>(model.body)), recipe, change)
}

export function portraitPoints(recipe: Recipe) {
  const identity = recipe.portrait?.identity
  const pts = neutralPoints(recipe, identity?.version === 2 ? identity.proportions : undefined)
  return identity ? deformFace(pts, identity.offsets) : pts
}

export function humanForm(scene: Scene, recipe: Recipe, change?: Proportions) {
  const pts = change ? neutralPoints(recipe, change) : portraitPoints(recipe)
  const b = base!
  const { skeleton, transforms, armature } = bindPose(b, pts, scene)
  const hidden = new Uint8Array(pts.length / 3)
  const point = new Vector3(),
    result = new Vector3(),
    tmp = new Vector3()

  const shoulder = skeleton.getBoneByName('LeftArm')!.getWorldPosition(new Vector3())
  const chest = skeleton.getBoneByName('Spine2')!.getWorldPosition(new Vector3())
  const neck = skeleton.getBoneByName('Neck')!.getWorldPosition(new Vector3())
  const smooth = MathUtils.smoothstep

  function surface(mesh: Surface, positions: Float32Array, weights: number[][], skin = false) {
    const uvs: number[] = [],
      ids: number[] = [],
      coords: number[] = [],
      index: number[] = [],
      joints: number[] = [],
      influence: number[] = []
    const corners = new Map<number, number>()
    function vertex(offset: number) {
      const id = mesh.faces[offset],
        uv = mesh.faces[offset + 1],
        key = id * 65536 + uv
      let slot = corners.get(key)
      if (slot !== undefined) return slot
      slot = ids.length
      corners.set(key, slot)
      ids.push(id)
      uvs.push(mesh.uv[uv * 2] / 65535, mesh.uv[uv * 2 + 1] / 65535)
      const row = weights[id]
      const order = Array.from({ length: row.length / 2 }, (_, i) => 2 * i)
        .sort((a, b) => row[b + 1] - row[a + 1])
        .slice(0, 4)
      const total = order.reduce((s, i) => s + row[i + 1], 0)
      if (!(total > 0)) throw new Error('Missing rig influence for vertex ' + id)
      point.fromArray(positions, id * 3)
      result.set(0, 0, 0)
      for (let k = 0; k < 4; k++) {
        const i = order[k],
          j = row[i] ?? 0,
          f = i === undefined ? 0 : row[i + 1] / total
        joints.push(j)
        influence.push(f)
        if (f) result.addScaledVector(tmp.copy(point).applyMatrix4(transforms[j]), f)
      }
      if (!skin && result.y > shoulder.y - 0.22) {
        // The fitted collar can have less than 2 mm of ease over the sternum.
        // Give the front and back panels room to slide over exposed skin as
        // the shoulders roll. Work in the measured T pose, before normals,
        // so the facing, buttons and both copies of a UV seam move together.
        const y = result.y - shoulder.y
        const dz = result.z - chest.z
        const ease =
          smooth(y, -0.22, -0.106) *
          (1 - smooth(y, -0.013, 0.05)) *
          (1 - smooth(Math.abs(result.x) / shoulder.x, 0.51, 1.05)) *
          smooth(Math.abs(dz), 0.024, 0.06)
        result.z += Math.sign(dz) * ease * 0.0045
        // The trapezius rises above the shoulder joint just behind the
        // neck. Blend the lifted yoke into the fold of the back collar.
        const rise = result.y - neck.y
        const rear =
          smooth(rise, -0.072, -0.018) *
          (1 - smooth(result.z - neck.z, 0, 0.056)) *
          (1 - smooth(Math.abs(result.x) / shoulder.x, 0.52, 0.94))
        result.y += 0.011 * rear
        result.z -= 0.004 * rear
      }
      coords.push(result.x, result.y, result.z)
      return slot
    }
    for (let i = 0; i < mesh.faces.length; i += 8) {
      if (
        skin &&
        hidden[mesh.faces[i]] &&
        hidden[mesh.faces[i + 2]] &&
        hidden[mesh.faces[i + 4]] &&
        hidden[mesh.faces[i + 6]]
      )
        continue
      const a = vertex(i),
        c = vertex(i + 2),
        d = vertex(i + 4),
        e = vertex(i + 6)
      index.push(a, c, d)
      if (d !== e) index.push(a, d, e)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(coords, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(influence, 4))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    // The OBJ duplicates UVs at island boundaries. Smooth the normal there.
    const normals = geometry.attributes.normal
    const sums = new Float32Array(positions.length)
    for (let i = 0; i < ids.length; i++)
      for (let k = 0; k < 3; k++) sums[ids[i] * 3 + k] += normals.getComponent(i, k)
    ids.forEach((id, i) => {
      tmp.fromArray(sums, 3 * id).normalize()
      normals.setXYZ(i, tmp.x, tmp.y, tmp.z)
    })
    return { geometry, ids }
  }

  function fit(name: Part) {
    const piece = model.pieces[name]
    const mesh = wardrobe.get(name) ?? decode<Piece>(piece.mesh)
    wardrobe.set(name, mesh)
    const { fit, mask, scales } = mesh
    const scale = scales.map(([a, b, d], k) => Math.abs(pts[3 * a + k] - pts[3 * b + k]) / d)
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === -1) hidden.fill(1, mask[i - 1], mask[i + 1] + 1)
      else hidden[mask[i]] = 1
    }
    const positions = new Float32Array(fit.length / 3)
    const weights: number[][] = []
    for (let i = 0; i < fit.length; i += 9) {
      const row: number[] = []
      for (let axis = 0; axis < 3; axis++)
        positions[i / 3 + axis] = (fit[i + 6 + axis] * scale[axis]) / 100000
      for (let j = 0; j < 3; j++) {
        const id = fit[i + j],
          w = fit[i + 3 + j] / 100000
        for (let axis = 0; axis < 3; axis++) positions[i / 3 + axis] += pts[3 * id + axis] * w
        if (w <= 0) continue
        const influences = b.skin[id]
        for (let k = 0; k < influences.length; k += 2) {
          const bone = influences[k]
          let n = 0
          while (n < row.length && row[n] !== bone) n += 2
          row[n] = bone
          row[n + 1] = (row[n + 1] ?? 0) + influences[k + 1] * w
        }
      }
      weights.push(row)
    }
    return {
      ...surface(mesh, positions, weights),
      map: piece.map,
      normal: piece.normal,
      fit,
    }
  }
  return {
    skeleton,
    armature,
    points: pts,
    fit,
    body: () => surface(b, pts, b.skin, true),
  }
}
