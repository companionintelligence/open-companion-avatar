import {
  Bone,
  Float32BufferAttribute,
  Matrix4,
  Skeleton,
  Uint16BufferAttribute,
  Vector3,
  type Object3D,
  type SkinnedMesh
} from 'three'
import type { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { rowSize } from './cape'
import { isGarment } from './clothData'
import { frameOf, type Design } from './design'
import { hairRig } from './hairRig'

export type Chain = { name: string; cape: boolean; joints: Bone[] }

// Keep the original bind palette intact for the other skins. Each extra joint
// has its parent's bind rotation, with an offset measured on the fitted mesh.
function rigPanel(mesh: SkinnedMesh, design: Pick<Design, 'face' | 'fabric'>, chains: Chain[]) {
  const { geometry, skeleton } = mesh
  const bones = skeleton.bones.slice()
  const inverses = skeleton.boneInverses.slice()
  const { position, skinWeight, skinIndex } = geometry.attributes
  const indices = new Uint16BufferAttribute(new Uint16Array(position.count * 4), 4)
  const weights = new Float32BufferAttribute(new Float32Array(position.count * 4), 4)
  const cape = mesh.name === 'Studio_Cape'
  function chain(name: string, anchor: string, points: Vector3[]) {
    let parent = bones.findIndex((b) => b.name === anchor)
    const ids = points.map((p, i) => {
      const bone = new Bone()
      bone.name = name + '_' + i
      bone.position.copy(p).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverses[parent])
      bones[parent].add(bone)
      const { x, y, z } = bone.position
      inverses.push(new Matrix4().makeTranslation(-x, -y, -z).multiply(inverses[parent]))
      parent = bones.push(bone) - 1
      return parent
    })
    chains.push({ name, cape, joints: ids.map((i) => bones[i]) })
    return ids
  }
  if (cape) {
    const rows = position.count / rowSize - 1
    const links = 4
    const strips = Array.from({ length: 5 }, (_, k) =>
      chain(
        'Cape_' + k,
        'Spine2',
        Array.from({ length: links + 1 }, (_, j) =>
          new Vector3().fromBufferAttribute(position, ((rows * j) / links) * rowSize + (k * (rowSize - 1)) / 4)
        )
      )
    )
    // A row at a hinge is shared by both links. Blend across strips as well,
    // leaving no unbound seams or rigid columns between simulated joints.
    for (let i = 0; i < position.count; i++) {
      const u = ((i % rowSize) * 4) / (rowSize - 1)
      const v = Math.max(0, Math.min(links - 1, (Math.floor(i / rowSize) * links) / rows - 0.5))
      const c = Math.min(3, Math.floor(u)),
        r = Math.floor(v),
        a = u - c,
        b = v - r
      indices.setXYZW(i, strips[c][r], strips[c + 1][r], strips[c][r + 1], strips[c + 1][r + 1])
      weights.setXYZW(i, (1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b)
    }
  } else {
    // Split the dominant skin weight between a hem joint and its own
    // parent so an engine ignoring the extension still follows the body.
    const top = mesh.name.endsWith('_Top')
    const hem = top ? frameOf(design.face).eyes - 0.65 : 0.135
    const pins = new Set<number>(Array.isArray(mesh.userData.scanPins) ? mesh.userData.scanPins : [])
    const strips = new Map<string, number>()
    for (let i = 0; i < position.count; i++) {
      const skin = Array.from({ length: 4 }, (_, j) => ({
        bone: skinIndex.getComponent(i, j),
        weight: skinWeight.getComponent(i, j)
      })).sort((a, b) => b.weight - a.weight)
      const parent = bones[skin[0].bone].name
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i)
      const strength = Math.min(1, (hem + (top ? 0.22 : 0.34) - y) / (top ? 0.19 : 0.32))
      if (
        !pins.has(i) &&
        strength > 0 &&
        (top
          ? /^(Hips|Spine|Spine1|LeftForeArm|RightForeArm|LeftUpLeg|RightUpLeg)$/.test(parent)
          : /^(Left|Right)Leg$/.test(parent))
      ) {
        const arm = parent.endsWith('ForeArm')
        const side = x < 0 ? -1 : 1
        const front = z > 0.025 ? 1 : -1
        const name = (top ? 'Shirt_' : 'Trouser_') + parent + '_' + (side < 0 ? 'R' : 'L') + (front < 0 ? 'B' : 'F')
        let id = strips.get(name)
        if (id === undefined) {
          const px = side * (arm ? 0.33 : top ? 0.09 : 0.145),
            pz = 0.02 + front * (arm ? 0.045 : top ? 0.105 : 0.055)
          id = chain(name, parent, [
            new Vector3(px, hem + (top ? 0.21 : 0.31), pz),
            new Vector3(arm ? px + side * 0.08 : px, hem, pz)
          ])[0]
          strips.set(name, id)
        }
        const fraction = skin[0].weight * strength * (arm ? 0.19 : 0.32)
        skin[0].weight -= fraction
        skin[3] = { bone: id, weight: fraction }
      }
      const total = skin.reduce((sum, s) => sum + s.weight, 0)
      skin.forEach((s, j) => {
        indices.setComponent(i, j, s.weight > 0 ? s.bone : 0)
        weights.setComponent(i, j, s.weight / total)
      })
    }
  }
  for (let i = 0; i < position.count; i++)
    for (let j = 0; j < 4; j++) if (weights.getComponent(i, j) === 0) indices.setComponent(i, j, 0)
  geometry.setAttribute('skinIndex', indices)
  geometry.setAttribute('skinWeight', weights)
  mesh.bind(new Skeleton(bones, inverses), mesh.bindMatrix)
}

// Optional VRMC_springBone 1.0 is a declarative secondary-motion fallback.
// Companion uses the surface constraints in scene extras for the same skins.
export function addSpringRig(root: Object3D, design: Pick<Design, 'face' | 'fabric'>, exporter: GLTFExporter) {
  const chains: Chain[] = []
  const garments: SkinnedMesh[] = []
  root.traverse((obj) => {
    if (isGarment(obj)) garments.push(obj)
  })
  for (const mesh of garments) rigPanel(mesh, design, chains)
  registerSpringRig(root, design, exporter, chains)
}
export function registerSpringRig(
  root: Object3D,
  design: Pick<Design, 'fabric'>,
  exporter: GLTFExporter,
  chains: Chain[]
) {
  const hair = hairRig(root)
  if (!chains.length && !hair) return
  if (chains.length) root.userData.companionSpringRig = { version: 1 }
  const resistance = design.fabric === 'Denim' ? 1.6 : design.fabric === 'Silk' ? 0.7 : 1
  exporter.register((writer) => ({
    afterParse() {
      // Use the writer's final glTF node indices, never the skin's joint slots.
      const { nodeMap, json, extensionsUsed } = writer as unknown as {
        nodeMap: Map<Object3D, number>
        json: { extensions?: Record<string, unknown> }
        extensionsUsed: Record<string, boolean>
      }
      const node = (obj: Object3D) => {
        const index = nodeMap.get(obj)
        if (index === undefined) throw new Error('Missing cloth joint in export')
        return index
      }
      type Shape = { offset: number[]; radius: number }
      type Collider = { node: number; shape: { sphere: Shape } | { capsule: Shape & { tail: number[] } } }
      const colliders: Collider[] = []
      const groups: { name: string; colliders: number[] }[] = []
      if (chains.some((c) => c.cape)) {
        const body = ['Spine2', 'Spine', 'Hips', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg']
        groups.push({
          name: 'Body',
          colliders: body.map(
            (name, i) =>
              colliders.push({
                node: node(root.getObjectByName(name)!),
                shape: { sphere: { offset: [0, 0, 0], radius: i < 3 ? 0.132 : i < 5 ? 0.094 : 0.067 } }
              }) - 1
          )
        })
      }
      // VRMC springs resolve tail spheres against colliders in node-local
      // space. Attach a capsule to each moving segment, from the head to
      // the next joint. Later strips yield to earlier ones to keep the
      // dependency graph acyclic, even on a re-exported rig.
      const ordered = chains.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      const garment = (c: Chain) => c.name.split('_')[0]
      const strips: { chain: Chain; group: number }[] = []
      const springs = ordered.map((chain, k) => {
        const { name, cape, joints } = chain
        const contact = cape ? [0] : []
        for (const other of strips) {
          if (garment(other.chain) !== garment(chain)) continue
          // A shirt hem can span several skin parents, producing coincident
          // strips in the same quadrant. These represent one patch.
          if (!cape && other.chain.name.split('_').at(-1) === name.split('_').at(-1)) continue
          contact.push(other.group)
        }
        if (ordered[k + 1] && garment(ordered[k + 1]) === garment(chain)) {
          const ids: number[] = []
          for (let i = 1; i < joints.length; i++) {
            const end = joints[i].position
            if (end.lengthSq() < 1e-10) continue
            ids.push(
              colliders.push({
                node: node(joints[i - 1]),
                shape: { capsule: { offset: [0, 0, 0], tail: end.toArray(), radius: cape ? 0.034 : 0.015 } }
              }) - 1
            )
          }
          if (ids.length) strips.push({ chain, group: groups.push({ name: 'Cloth ' + name, colliders: ids }) - 1 })
        }
        return {
          name,
          joints: joints.map((joint, i) =>
            i === joints.length - 1
              ? { node: node(joint) }
              : {
                  node: node(joint),
                  hitRadius: cape ? 0.024 : 0.009,
                  stiffness: (cape ? 1.45 : 4.2) * resistance,
                  gravityPower: cape ? 0.35 : 0.16,
                  gravityDir: [0, -1, 0],
                  dragForce: 0.32 * resistance
                }
          ),
          ...(contact.length ? { colliderGroups: contact } : {})
        }
      })
      // Hair guides are independent of garment collider ordering. Their
      // skin already contains the original body weights and the guide rig.
      const guides = (hair?.chains ?? []).map((chain, i) => {
        const length = chain[1].position.length() + chain[2].position.length()
        const short = length < 0.08
        return {
          name: 'HairGuide_' + i,
          // Discard whole-actor placement changes. Secondary motion is
          // relative to the pelvis, so head turns still move the strands.
          center: node(root.getObjectByName('Hips')!),
          joints: chain.map((joint, j) =>
            j === 2
              ? { node: node(joint) }
              : {
                  node: node(joint),
                  hitRadius: 0.0015,
                  stiffness: short ? 3 : 1.7,
                  gravityPower: short ? 0.035 : 0.12,
                  gravityDir: [0, -1, 0],
                  dragForce: 0.68
                }
          )
        }
      })
      json.extensions ??= {}
      json.extensions.VRMC_springBone = {
        specVersion: '1.0',
        springs: [...springs, ...guides],
        ...(groups.length ? { colliders, colliderGroups: groups } : {})
      }
      extensionsUsed.VRMC_springBone = true
    }
  }))
}
