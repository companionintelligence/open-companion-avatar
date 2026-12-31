import { AnimationClip, Bone, QuaternionKeyframeTrack, type Scene, VectorKeyframeTrack, SkinnedMesh } from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { prepare, type Photo } from './humanMask'
import { addCaptureSprings, registerCaptureSprings } from './humanSprings'
import { addHumanFace, humanFaceTracks } from './humanFace'
export { recordFabric, recordedGlb } from './recordFabric'
export { createVoiceClip } from './humanVoice'
import { markFittedTop, withFabricRest } from './fabric'
export { poseHumanFace, humanExpressions } from './humanFace'
export { dressHuman, humanOutfits, type HumanOutfit } from './humanOutfit'
import { measureCoverage } from './humanCoverage'
import { hull } from './humanHull'
import { photograph } from './humanTexture'
import { rigHuman } from './humanRig'
export { matte, type Photo } from './humanMask'

export type CaptureOptions = {
  height?: number
  hair?: boolean
  cloth?: boolean
  distance?: number
  reverse?: boolean
  resolution?: number
  credit?: string
}
export function captureHuman(photos: Photo[], options: CaptureOptions = {}) {
  const height = options.height ?? 1.75
  if (!Number.isFinite(height) || height < 0.75 || height > 2.6) throw Error('Choose a height between 75 and 260 cm.')
  if (
    options.distance !== undefined &&
    (!Number.isFinite(options.distance) || options.distance < 0.9 || options.distance > 12)
  )
    throw Error('Choose a camera distance between 0.9 and 12 m.')
  const views = prepare(photos, options.reverse, photos.length > 1 && options.distance ? height / options.distance : 0)
  const surface = hull(views, options.resolution)
  const coverage = views.length > 1 ? measureCoverage(surface, views) : undefined
  const { geometry, map, seams } = photograph(surface, views)
  surface.dispose()
  const scene = rigHuman(geometry, map, views[0], height)
  const face = addHumanFace(scene, views[0], height)
  addCaptureSprings(scene, options.hair ?? false, options.cloth ?? true)
  scene.name = 'Photo avatar'
  scene.userData.captureRig = {
    version: 1,
    seams,
    coverage,
    reverse: !!options.reverse,
    face,
    height,
    views: photos.length,
    depth: photos.length === 1 ? 'estimated' : 'silhouettes',
    credit: options.credit?.trim().slice(0, 200) ?? ''
  }
  markFittedTop(scene)
  scene.animations = (face === 'none' ? ['Idle', 'Walk', 'Wave'] : ['Idle', 'Walk', 'Wave', 'Talk']).map((name) =>
    move(scene, name)
  )
  return scene
}

function move(scene: Scene, name: string) {
  const walk = name === 'Walk',
    wave = name === 'Wave'
  const duration = walk ? 1.2 : wave ? 3 : 4
  const times = Float32Array.from({ length: 1 + duration * 30 }, (_, i) => i / 30)
  const joints: Bone[] = []
  scene.traverse((n) => {
    if (n instanceof Bone) joints.push(n)
  })
  const bones = Object.fromEntries(joints.map((b) => [b.name, b]))
  const data = new Map<string, number[]>()
  const hips = bones.Hips,
    origin = hips.position.clone(),
    positions: number[] = []
  for (const time of times) {
    const phase = (time * Math.PI * 2) / duration,
      pace = walk ? Math.sin(phase) : 0
    const hi = wave ? Math.min(1, 1.25 * (1 - Math.cos(phase))) : 0
    function turn(id: string, x: number, y: number, z: number) {
      const b = bones[id]
      b.rotation.set(x, y, z)
      if (!data.has(id)) data.set(id, [])
      data.get(id)!.push(...b.quaternion.toArray())
    }
    positions.push(origin.x + 0.014 * pace, origin.y - (walk ? 0.018 * pace * pace : 0), origin.z)
    turn('Head', 0.025 * Math.cos(phase), 0.095 * Math.sin(phase), -0.045 * hi)
    turn('Spine2', 0.012 * Math.sin(phase), -0.115 * pace, 0.025 * hi)
    for (const [idx, side] of ['Left', 'Right'].entries()) {
      const s = idx ? -1 : 1
      const delta = bones[side + 'ForeArm'].position
      const angle = Math.atan2(Math.abs(delta.x), -delta.y)
      const raised = idx ? hi : 0
      turn(side + 'Arm', 0.21 * s * pace, 0, s * ((0.27 - angle) * (1 - raised) + 0.59 * raised))
      turn(side + 'ForeArm', -0.106, 0, s * raised * (1.39 + 0.16 * Math.sin(phase * 4)))
      turn(side + 'Hand', 0, 0, s * raised * 0.17 * Math.sin(phase * 4))
      const bend = walk ? 0.51 * Math.max(0, -s * Math.cos(phase)) ** 2 : 0
      turn(side + 'UpLeg', -0.36 * s * pace - 0.5 * bend, 0, 0)
      turn(side + 'Leg', bend, 0, 0)
      turn(side + 'Foot', 0.33 * s * pace - 0.5 * bend, 0, 0)
    }
  }
  for (const j of joints) j.quaternion.identity()
  scene.updateMatrixWorld(true)
  return new AnimationClip(name, duration, [
    new VectorKeyframeTrack('Hips.position', times, positions),
    ...Array.from(data, ([id, q]) => new QuaternionKeyframeTrack(id + '.quaternion', times, q)),
    ...humanFaceTracks(scene, name, times)
  ])
}

export async function exportHuman(scene: Scene) {
  if (!scene.userData.captureRig) throw Error('No photo capture to export.')
  const exporter = new GLTFExporter()
  if (!scene.userData.workshopRecording) registerCaptureSprings(exporter, scene)
  const credit = scene.userData.captureRig.credit
  if (credit)
    exporter.register((writer) => ({
      afterParse() {
        ;(writer as unknown as { json: { asset: { copyright: string } } }).json.asset.copyright = credit
      }
    }))
  // Preserve the editor's pose. Export the rest transforms so subsequent
  // importers can bind new clips without jumping to the last preview frame.
  const restore: (() => void)[] = []
  scene.traverse((n) => {
    if (n instanceof SkinnedMesh && n.morphTargetInfluences) {
      const weights = n.morphTargetInfluences
      const saved = weights.slice()
      restore.push(() => {
        saved.forEach((x, i) => {
          weights[i] = x
        })
      })
      weights.fill(0)
    }
    if (n instanceof Bone) {
      const q = n.quaternion.clone(),
        p = n.position.clone()
      restore.push(() => {
        n.quaternion.copy(q)
        n.position.copy(p)
      })
      n.quaternion.identity()
      if (n.name === 'Hips') n.position.set(0, scene.userData.captureRig.height * 0.515, 0)
    }
  })
  try {
    scene.updateMatrixWorld(true)
    const buf = await withFabricRest(scene, () =>
      exporter.parseAsync(scene, {
        binary: true,
        trs: true,
        animations: scene.animations
      })
    )
    if (!(buf instanceof ArrayBuffer)) throw Error('Unable to write GLB.')
    return buf
  } finally {
    restore.forEach((f) => f())
    scene.updateMatrixWorld(true)
  }
}
export function releaseHuman(scene: Scene) {
  scene.traverse((node) => {
    if (node instanceof SkinnedMesh) {
      node.skeleton.dispose()
      node.geometry.dispose()
      for (const m of [node.material].flat()) {
        m.map?.dispose()
        m.dispose()
      }
    }
  })
  scene.removeFromParent()
}
