import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferAttribute,
  LoopOnce,
  Matrix4,
  Mesh,
  NumberKeyframeTrack,
  Scene,
  SkinnedMesh,
  Vector3
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { sparseExpressions } from './realSparse'
import { bakeHairMotion } from './hairExport'
import { createFabric } from './fabric'
import { compactClothPlayback } from './clothPlayback'
import { prepareFittedExport } from './portableFabric'

type Surface = ReturnType<typeof createFabric>['renderSurfaces'][number]
type Frame = { position: BufferAttribute; normal?: BufferAttribute }

// glTF applies morphs BEFORE skinning. Solve the inverse weighted affine
// transform for each vertex, otherwise the body pose would be applied twice.
export function snapshot({ mesh, proxy, fitted }: Surface, index: number): Frame {
  const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes
  const drawn = proxy.geometry.attributes
  const offsets = new Float32Array(position.count * 3)
  // Fitted shading uses the original skinned, smooth atlas normals.
  const normals =
    fitted && mesh.userData.workshopFabric?.cut !== 'portrait' ? undefined : new Float32Array(position.count * 3)
  const basis = mesh.skeleton.bones.map(
    (bone, i) =>
      new Matrix4()
        .multiplyMatrices(bone.matrixWorld, mesh.skeleton.boneInverses[i])
        .multiply(mesh.bindMatrix)
        .premultiply(mesh.bindMatrixInverse).elements
  )
  const blend = new Matrix4(),
    point = new Vector3(),
    rest = new Vector3()
  for (let i = 0; i < position.count; i++) {
    const m = blend.elements
    m.fill(0)
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k)
      if (!w) continue
      const entries = basis[skinIndex.getComponent(i, k)]
      for (let j = 0; j < 16; j++) m[j] += entries[j] * w
    }
    m[15] = 1
    if (Math.abs(blend.determinant()) < 1e-7) continue
    blend.invert()
    point.fromBufferAttribute(drawn.position, i).applyMatrix4(blend)
    point.sub(rest.fromBufferAttribute(position, i)).toArray(offsets, i * 3)
    if (normals)
      point
        .fromBufferAttribute(drawn.normal, i)
        .transformDirection(blend)
        .sub(rest.fromBufferAttribute(normal, i))
        .toArray(normals, i * 3)
  }
  function attribute(values: Float32Array) {
    if (!values.every(Number.isFinite)) throw Error('Could not record a finite cloth surface.')
    const a = new BufferAttribute(values, 3)
    a.name = 'Cloth_' + index
    return a
  }
  return { position: attribute(offsets), normal: normals ? attribute(normals) : undefined }
}

// Return an independent skeleton and new garment geometry. Materials and the
// remaining static buffers are borrowed. Do not dispose the original textures.
export async function recordFabric(
  source: Scene,
  clip: AnimationClip,
  wind = 4,
  progress?: (fraction: number) => void | Promise<void>
) {
  if (!(clip.duration > 0 && clip.duration <= 60) || !Number.isFinite(wind))
    throw Error('Choose a motion up to 60 seconds.')
  const scene = clone(source) as Scene
  const proxies: Mesh[] = []
  scene.traverse((obj) => {
    if (obj instanceof SkinnedMesh) {
      obj.layers.enable(0)
      obj.morphTargetInfluences?.fill(0)
    }
    if (obj instanceof Mesh && obj.name.endsWith('_Fabric')) proxies.push(obj)
    if (obj instanceof Bone && scene.userData.captureRig) {
      obj.quaternion.identity()
      if (obj.name === 'Hips') obj.position.set(0, scene.userData.captureRig.height * 0.515, 0)
    }
  })
  proxies.forEach((p) => p.removeFromParent())
  if (scene.userData.avatarWorkshop?.portrait) {
    // Use the portable solver name before binding any recorded tracks. A
    // re-opened export already has its own rig and panel correspondence.
    prepareFittedExport(scene, Math.min(20, Math.abs(wind)))
    if (scene.userData.companionCloth)
      scene.userData.companionCloth.breeze = Math.min(100, Math.abs(wind) * 5)
  }
  const motion = clip.clone()
  // A baked GLB may already have cloth morphs. The new recording replaces
  // those keys while leaving expressions, hair and body motion untouched.
  const channels = new Set<string>()
  scene.traverse((node) => {
    if (
      node instanceof SkinnedMesh &&
      node.userData.workshopFabric &&
      Object.keys(node.morphTargetDictionary ?? {}).every((key) => /^Cloth_\d+$/.test(key))
    )
      channels.add(node.name + '.morphTargetInfluences')
  })
  motion.tracks = motion.tracks.filter((t) => !channels.has(t.name))
  const mixer = new AnimationMixer(scene)
  const action = mixer.clipAction(motion).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  mixer.update(0)
  const solver = createFabric(scene)
  if (!solver.count) throw Error('Choose an avatar with an active cloth surface.')
  // The speech rig repeats an exact four-second Idle body loop while the
  // face follows the recording. Reuse the cloth cycle, never truncate the voice.
  const idle = source.animations.find((a) => a.name === 'Idle')
  const cycle = clip.name === 'Voice' && idle?.duration === 4 ? Math.min(4, clip.duration) : clip.duration
  const vertices = solver.renderSurfaces.reduce(
    (n, s) =>
      n +
      s.mesh.geometry.attributes.position.count *
        (s.fitted && s.mesh.userData.workshopFabric?.cut !== 'portrait' ? 1 : 2),
    0
  )
  const n = Math.max(2, Math.min(72, Math.floor(1_800_000 / vertices) - 1, Math.ceil(cycle * 16)))
  const frames = solver.renderSurfaces.map(() => [] as Frame[])
  const loop = /^(Idle|Wave|Walk|Roll|Talk|Voice|Fly|Greet)$/.test(clip.name)
  const step = cycle / (loop ? n : n - 1)
  const ticks = Math.max(1, Math.ceil(step * 48))
  try {
    // Allow the panels to settle before storing the first key.
    for (let i = 0; i < 10; i++) solver.update(1 / 40, wind)
    for (let f = 0; f < n; f++) {
      if (f)
        for (let j = 1; j <= ticks; j++) {
          mixer.setTime((f - 1 + j / ticks) * step)
          solver.update(step / ticks, wind)
        }
      solver.renderSurfaces.forEach((s, k) => frames[k].push(snapshot(s, f)))
      if (f % 3 === 0 || f === n - 1) await progress?.((f + 1) / n)
    }
  } finally {
    mixer.stopAllAction()
    solver.dispose()
  }
  const keys = loop ? Math.ceil((clip.duration / cycle) * n - 1e-6) : n - 1
  // The playback clock is shared by speech and the original body tracks.
  const times = Float32Array.from({ length: keys + 1 }, (_, i) => (i === keys ? clip.duration : step * i))
  const weights = new Float32Array(times.length * n)
  for (let i = 0; i < times.length; i++) {
    // Ease back to the first key over the final 3 samples to close the loop.
    const j = i % n
    const t = loop ? Math.max(0, 1 - (n - j) / Math.min(n, 4)) : 0
    weights[i * n + j] = 1 - t
    weights[i * n] += t
  }
  for (const [i, { mesh }] of solver.renderSurfaces.entries()) {
    mesh.geometry = mesh.geometry.clone()
    const g = mesh.geometry
    g.morphTargetsRelative = true
    g.morphAttributes.position = frames[i].map((f) => f.position)
    if (frames[i][0].normal) g.morphAttributes.normal = frames[i].map((f) => f.normal!)
    mesh.updateMorphTargets()
    motion.tracks.push(new NumberKeyframeTrack(mesh.name + '.morphTargetInfluences', times, weights))
  }
  scene.animations = [motion]
  scene.userData.workshopRecording = { clip: clip.name, wind, cycle, frames: n }
  return scene
}

export async function recordedGlb(
  source: Scene,
  clip: AnimationClip,
  wind = 4,
  progress?: (fraction: number) => void | Promise<void>,
  credit?: string,
  compact = false,
) {
  const scene = await recordFabric(source, clip, wind, progress)
  if (compact) compactClothPlayback(scene, scene.animations)
  const exporter = new GLTFExporter()
  if (scene.userData.avatarWorkshop?.portrait) {
    sparseExpressions(exporter)
    scene.animations = scene.animations.map((motion) => bakeHairMotion(scene, motion, wind))
  }
  if (credit)
    exporter.register((writer) => ({
      afterParse() {
        ;(writer as unknown as { json: { asset: { copyright: string } } }).json.asset.copyright = credit
      }
    }))
  const result = await exporter.parseAsync(scene, { binary: true, trs: true, animations: scene.animations })
  if (!(result instanceof ArrayBuffer)) throw Error('Unable to record GLB.')
  return result
}
