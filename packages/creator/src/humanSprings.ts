import { Bone, MathUtils, SkinnedMesh, Vector3, type Scene } from 'three'
import type { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

const ramp = MathUtils.smoothstep
const guides = ['CaptureRear', 'CaptureFrontPanel', 'CaptureBackPanel'] as const

// The capture is one continuous surface. A small, smoothly faded share of
// the existing head or hip influence is enough to give a hint of inertia.
// The back of the head is a user-selected approximation, not a hair mask.
export function addCaptureSprings(scene: Scene, hair: boolean, cloth: boolean) {
  if (!hair && !cloth) return
  const crown = scene.getObjectByName('HeadTop_End')
  if (!crown) return
  const height = crown.getWorldPosition(new Vector3()).y / 0.998
  for (const name of guides) {
    const rear = name === 'CaptureRear'
    if (!(rear ? hair : cloth) || scene.getObjectByName(name)) continue
    const mesh = scene.getObjectByName(rear ? 'CapturedBody' : 'Wolf3D_Outfit_Top')
    if (!(mesh instanceof SkinnedMesh)) continue
    const { position, skinWeight, skinIndex } = mesh.geometry.attributes
    const { skeleton } = mesh
    const anchor = skeleton.getBoneByName(rear ? 'Head' : 'Hips')!
    const source = skeleton.bones.indexOf(anchor)
    const pins = new Set<number>(mesh.userData.scanPins)
    const joint = skeleton.bones.length
    let sum = 0,
      depth = 0
    for (let i = 0; i < position.count; i++) {
      if (pins.has(i)) continue
      const x = Math.abs(position.getX(i)) / height
      const y = position.getY(i) / height,
        z = position.getZ(i) / height
      const profile = rear
        ? 0.088 *
          ramp(-z, 0.012, 0.043) *
          ramp(y, 0.865, 0.896) *
          (1 - ramp(y, 0.91, 0.962)) *
          (1 - ramp(x, 0.032, 0.061))
        : 0.195 *
          ramp(name === 'CaptureFrontPanel' ? z : -z, 0.005, 0.042) *
          ramp(y, 0.516, 0.544) *
          (1 - ramp(y, 0.551, 0.606)) *
          (1 - ramp(x, 0.078, 0.105))
      if (profile <= 0) continue
      let parent = -1,
        slot = 0
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) === source) parent = k
        if (skinWeight.getComponent(i, k) < skinWeight.getComponent(i, slot)) slot = k
      }
      if (parent < 0 || slot === parent) continue
      // Four glTF influences per vertex. Ignore areas where freeing the
      // smallest slot would noticeably alter the original pose.
      const original = skinWeight.getComponent(i, parent),
        least = skinWeight.getComponent(i, slot)
      const amount = original * profile * (1 - ramp(least, 0.00001, 0.0005))
      if (amount < 1e-6) continue
      skinWeight.setComponent(i, parent, original + least - amount)
      skinWeight.setComponent(i, slot, amount)
      skinIndex.setComponent(i, slot, joint)
      sum += amount
      depth += z * amount
    }
    if (!sum) continue
    // Track the depth of the measured skin instead of assuming a particular
    // waist circumference or skull shape. The two panels have separate pivots.
    const root = new Bone(),
      tip = new Bone()
    root.name = name
    tip.name = name + 'End'
    root.position.set(0, rear ? 0.968 : 0.608, depth / sum).multiplyScalar(height)
    anchor.attach(root)
    tip.position.y = -(rear ? 0.088 : 0.084) * height
    root.add(tip)
    root.updateWorldMatrix(true, true)
    skeleton.bones.push(root, tip)
    skeleton.calculateInverses()
    skeleton.init()
    skinWeight.needsUpdate = skinIndex.needsUpdate = true
  }
}

// Supply no animation keys for these guides. A plain glTF player then
// inherits the anchor transform. A spring-aware player can supply its own
// motion, including for clips recorded after export.
export function registerCaptureSprings(exporter: GLTFExporter, scene: Scene) {
  const active = guides.filter((name) => scene.getObjectByName(name) instanceof Bone)
  if (!active.length) return
  exporter.register((writer) => ({
    afterParse() {
      const { json, extensionsUsed } = writer as unknown as {
        json: {
          nodes: { name?: string }[]
          extensions?: { VRMC_springBone?: { specVersion: string; springs?: unknown[] } }
        }
        extensionsUsed: Record<string, boolean>
      }
      const index = (name: string) => json.nodes.findIndex((n) => n.name === name)
      for (const name of active) {
        const rear = name === 'CaptureRear'
        const joints = [name, name + 'End'].map((id) => ({
          node: index(id),
          stiffness: rear ? 3.1 : 4.25,
          dragForce: rear ? 0.49 : 0.58,
          gravityPower: 0.09,
          gravityDir: [0, -1, 0]
        }))
        if (joints.some((j) => j.node < 0)) continue
        json.extensions ??= {}
        const layer = (json.extensions.VRMC_springBone ??= { specVersion: '1.0' })
        const springs = (layer.springs ??= [])
        springs.push({ name, joints })
        extensionsUsed.VRMC_springBone = true
      }
    }
  }))
}
