import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Scene,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  VectorKeyframeTrack
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  animationClips,
  bindVoiceClip,
  createAvatar,
  createFabric,
  disposeAvatar,
  markFabric,
  newCharacter
} from './index'
import { recordedGlb } from './recordFabric'

beforeEach(() => {
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    }
  )
})
afterEach(() => vi.unstubAllGlobals())

function maxDistance(a: Float32Array, b: Float32Array) {
  expect(a.length).toBe(b.length)
  let distance = 0
  for (let i = 0; i < a.length; i += 3)
    distance = Math.max(distance, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]))
  return distance
}

// Sample the same vertex path that a plain glTF player uses. No cloth
// runtime or Workshop-specific metadata is needed to evaluate these poses.
function sample(mesh: SkinnedMesh) {
  const position = mesh.geometry.attributes.position
  const offsets = new Float32Array(position.count * 3)
  const posed = new Float32Array(position.count * 3)
  const p = new Vector3(),
    q = new Vector3()
  for (let i = 0; i < position.count; i++) {
    mesh.getVertexPosition(i, p).toArray(posed, i * 3)
    mesh.applyBoneTransform(i, q.fromBufferAttribute(position, i))
    p.sub(q).toArray(offsets, i * 3)
  }
  return { posed, offsets }
}

it('plays recorded folds in a plain GLB loader and hands the same meshes back to live physics', async () => {
  const source = createAvatar({ ...newCharacter('person'), outfit: 'tunic', hair: 'none', height: 20, clothMotion: 90 })
  const walk = animationClips(source).find((clip) => clip.name === 'Walk')!
  const reference = createFabric(source)
  const timeline = new AnimationMixer(source)
  timeline.clipAction(walk).play()
  timeline.update(0)
  reference.reset()
  const wind = 13
  const progress: number[] = []
  const bytes = await recordedGlb(
    source,
    walk,
    wind,
    (f) => {
      progress.push(f)
    },
    'Workshop sample'
  )
  expect(progress.at(-1)).toBe(1)
  expect(reference.renderSurfaces.map((s) => s.mesh.name)).toEqual(['Top', 'Details'])
  for (const { proxy, mesh } of reference.renderSurfaces) {
    expect(proxy.visible).toBe(true)
    expect(mesh.morphTargetInfluences).toBeUndefined()
    expect(walk.tracks.some((t) => t.name === mesh.name + '.morphTargetInfluences')).toBe(false)
  }
  const loaded = await new GLTFLoader().parseAsync(bytes, '')
  expect(loaded.parser.json.asset.copyright).toBe('Workshop sample')
  expect(loaded.animations).toHaveLength(1)
  const [clip] = loaded.animations
  expect(clip.duration).toBeCloseTo(walk.duration)
  const mixer = new AnimationMixer(loaded.scene)
  mixer.clipAction(clip).play()
  const parts = reference.renderSurfaces.map(({ mesh }) => {
    expect(loaded.scene.getObjectByName(mesh.name + '_Fabric')).toBeUndefined()
    const surface = loaded.scene.getObjectByName(mesh.name) as SkinnedMesh
    const count = surface.morphTargetInfluences!.length
    const track = clip.tracks.find((t) => t.name === mesh.name + '.morphTargetInfluences')!
    expect(count).toBeGreaterThan(4)
    expect(track.getValueSize()).toBe(count)
    for (let i = 0; i < track.times.length; i++) {
      const weights = track.values.slice(i * count, (i + 1) * count)
      expect(weights.every((w) => w >= 0 && w <= 1)).toBe(true)
      expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    }
    return surface
  })
  const frames = parts[0].morphTargetInfluences!.length
  const dt = walk.duration / frames
  const ticks = Math.ceil(dt * 48)
  for (let i = 0; i < 10; i++) reference.update(1 / 40, wind)
  const initial: Float32Array[] = []
  for (let f = 0; f <= 6; f++) {
    if (f)
      for (let k = 1; k <= ticks; k++) {
        timeline.setTime((f - 1 + k / ticks) * dt)
        reference.update(dt / ticks, wind)
      }
    mixer.setTime(f * dt)
    loaded.scene.updateMatrixWorld(true)
    for (const [i, mesh] of parts.entries()) {
      const { posed, offsets } = sample(mesh)
      const expected = reference.renderSurfaces[i].proxy.geometry.attributes.position
      expect(maxDistance(posed, expected.array as Float32Array)).toBeLessThan(0.0002)
      const gap = maxDistance(offsets, new Float32Array(offsets.length))
      expect(gap).toBeGreaterThan(0.001)
      expect(gap).toBeLessThan(0.09)
      if (!f) initial.push(offsets)
      if (f === 6) expect(maxDistance(offsets, initial[i])).toBeGreaterThan(0.001)
    }
  }
  const live = createFabric(loaded.scene)
  expect(live.renderSurfaces.length).toBe(parts.length)
  function rerun(force: number) {
    live.reset()
    for (let i = 0; i < 8; i++) live.update(1 / 60, force)
    return live.renderSurfaces.map((s) => new Float32Array(s.proxy.geometry.attributes.position.array))
  }
  const visible = rerun(-15)
  for (const part of parts) part.morphTargetInfluences!.fill(0)
  const plain = rerun(-15),
    changed = rerun(15)
  for (let i = 0; i < parts.length; i++) {
    expect(maxDistance(visible[i], plain[i])).toBeLessThan(1e-6)
    expect(maxDistance(plain[i], changed[i])).toBeGreaterThan(0.001)
  }
  live.dispose()
  reference.dispose()
  disposeAvatar(source)
}, 20000)

it('stores loose panel normals and animated positions with a pinned seam', async () => {
  const scene = new Scene(),
    anchor = new Bone()
  anchor.name = 'Anchor'
  scene.add(anchor)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([-0.12, 0.4, 0, 0.12, 0.4, 0, -0.12, 0.2, 0, 0.12, 0.2, 0], 3))
  g.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(16), 4))
  g.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(
      Array.from({ length: 16 }, (_, i) => Number(i % 4 === 0)),
      4
    )
  )
  g.setIndex([0, 2, 1, 1, 2, 3])
  g.computeVertexNormals()
  const mesh = new SkinnedMesh(g, new MeshStandardMaterial())
  scene.add(mesh)
  mesh.name = 'Drape'
  mesh.bind(new Skeleton([anchor]))
  markFabric(mesh, [0, 1], { height: 1.75 })
  const clip = new AnimationClip('Sway', 0.5, [
    new VectorKeyframeTrack('Anchor.position', [0, 0.25, 0.5], [0, 0, 0, 0.08, 0, 0, 0, 0, 0])
  ])
  const bytes = await recordedGlb(scene, clip, -14)
  const loaded = await new GLTFLoader().parseAsync(bytes, '')
  const panel = loaded.scene.getObjectByName('Drape') as SkinnedMesh
  const folds = loaded.animations[0].tracks.find((t) => t.name === 'Drape.morphTargetInfluences')!
  // An imported one-shot may end in a different pose. Never loop its cloth back to key zero.
  expect(folds.values.at(-1)).toBe(1)
  expect(folds.times.at(-1)).toBeCloseTo(clip.duration)
  const { normal, position } = panel.geometry.morphAttributes
  expect(normal?.length).toBe(position?.length)
  expect(normal!.some((a) => a.array.some((x) => Math.abs(x) > 0.001))).toBe(true)
  const mixer = new AnimationMixer(loaded.scene)
  mixer.clipAction(loaded.animations[0]).play()
  mixer.update(0.17)
  loaded.scene.updateMatrixWorld(true)
  const { offsets } = sample(panel)
  expect(offsets.slice(0, 6).every((x) => Math.abs(x) < 1e-5)).toBe(true)
  expect(offsets.slice(6).some((x) => Math.abs(x) > 0.002)).toBe(true)
  disposeAvatar(scene)
})

it('repeats the garment cycle without repeating or truncating the voice', async () => {
  const source = createAvatar({ ...newCharacter('person'), outfit: 'hoodie', hair: 'none' })
  source.animations = animationClips(source)
  const voice = bindVoiceClip(source, {
    duration: 4.5,
    times: Float32Array.from([0, 4, 4.25, 4.5]),
    frames: [{}, {}, { viseme_aa: 0.9 }, {}]
  })
  const bytes = await recordedGlb(source, voice)
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes, '')
  const [take] = animations
  expect(take.name).toBe('Voice')
  expect(take.duration).toBeCloseTo(4.5)
  expect(scene.userData.workshopRecording.cycle).toBeCloseTo(4)
  const mixer = new AnimationMixer(scene)
  mixer.clipAction(take).play()
  const mouth = scene.getObjectByName('Expression') as SkinnedMesh
  const shirt = scene.getObjectByName('Top') as SkinnedMesh
  const index = mouth.morphTargetDictionary!.viseme_aa
  mixer.setTime(0.25)
  expect(mouth.morphTargetInfluences![index]).toBe(0)
  const first = shirt.morphTargetInfluences!.slice()
  mixer.setTime(4.25)
  expect(mouth.morphTargetInfluences![index]).toBeCloseTo(0.9)
  expect(shirt.morphTargetInfluences).toEqual(first)
  disposeAvatar(source)
}, 20000)
