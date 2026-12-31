import { afterEach, describe, expect, it, vi } from 'vitest'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  AnimationClip,
  AnimationMixer,
  Float32BufferAttribute,
  MeshStandardMaterial,
  QuaternionKeyframeTrack,
  SkinnedMesh,
  Texture,
  Vector3
} from 'three'
import { prepare, matte } from './humanMask'
import { hull } from './humanHull'
import { rigHuman } from './humanRig'
import { addCaptureSprings } from './humanSprings'
import { dressHuman, humanOutfits } from './humanOutfit'
import { createFabric } from './fabric'
afterEach(() => vi.unstubAllGlobals())

function subject(height: number) {
  const width = 160,
    rows = 264
  const data = new Uint8ClampedArray(width * rows * 4)
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < width; x++) {
      const u = Math.abs(x - width / 2),
        v = rows - y
      const torso = v > 107 && v < 208 && u < 23
      const head = v >= 200 && v < 250 && u < 14
      const arm = v >= 106 && v < 207 && Math.abs(u - 20 - (207 - v) * 0.41) < 8
      const leg = v > 12 && v < 128 && Math.abs(u - 15) < 10
      if (torso || head || arm || leg) data[(x + y * width) * 4 + 3] = 255
    }
  const pixels = { width, height: rows, data, colorSpace: 'srgb' } as ImageData
  const views = prepare([{ pixels, alpha: matte(pixels) }])
  const geo = hull(views, 100)
  const uv = geo.attributes.position
  const uvs = new Float32Array(uv.count * 2)
  for (let i = 0; i < uv.count; i++) {
    uvs[i * 2] = uv.getX(i) + 0.5
    uvs[i * 2 + 1] = uv.getY(i)
  }
  const map = new Texture()
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  const scene = rigHuman(geo, map, views[0], height)
  scene.userData.captureRig = { height }
  addCaptureSprings(scene, true, true)
  return scene
}
function point(mesh: SkinnedMesh, i: number) {
  return mesh
    .getVertexPosition(i, new Vector3())
    .toArray()
    .map((x) => Math.round(1e6 * x))
    .join('/')
}
function valid(mesh: SkinnedMesh) {
  const { position, normal, uv, skinWeight, skinIndex } = mesh.geometry.attributes
  expect(normal.count).toBe(position.count)
  expect(uv.count).toBe(position.count)
  expect(mesh.geometry.index!.array.every((i) => i < position.count)).toBe(true)
  for (const field of [position, normal, uv, skinWeight]) expect(field.array.every(Number.isFinite)).toBe(true)
  expect(skinIndex.array.every((i) => i < mesh.skeleton.bones.length)).toBe(true)
  for (let i = 0; i < position.count; i++) {
    const w = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i)
    if (Math.abs(1 - w) > 1e-6) throw Error('Skin weight sum')
  }
}
describe('Photo garment changes', () => {
  it('fits all cuts to the bind pose, keeps cut seams together in motion and restores the exact capture', () => {
    const scene = subject(1.86),
      top = scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
    const body = scene.getObjectByName('CapturedBody') as SkinnedMesh
    const originalTop = top.geometry,
      originalBody = body.geometry,
      originalMap = (top.material as MeshStandardMaterial).map
    const originalPins = top.userData.scanPins
    const face = scene.getObjectByName('Head')!
    const arm = scene.getObjectByName('LeftArm')!
    const sizes = new Set<number>()
    for (const style of humanOutfits.slice(1)) {
      arm.rotation.x = 0.53
      scene.updateMatrixWorld(true)
      dressHuman(scene, style, '#123456', '#accdef')
      valid(top)
      expect(top.geometry.attributes.color.array.every((channel) => channel >= 0 && channel <= 1)).toBe(true)
      valid(body)
      expect(scene.getObjectByName('Head')).toBe(face)
      expect(arm.rotation.x).toBe(0.53)
      expect((top.material as MeshStandardMaterial).map).not.toBe(originalMap)
      expect(scene.userData.captureRig.outfit).toEqual({ style, color: '#123456', accent: '#accdef' })
      const count = body.geometry.attributes.position.count
      const covered = new Set(Array.from({ length: count }, (_, i) => point(body, i)))
      expect(top.userData.scanPins.length).toBeGreaterThan(50)
      for (const i of top.userData.scanPins) if (!covered.has(point(top, i))) throw Error('Open seam on ' + style)
      sizes.add(top.geometry.attributes.position.count)
    }
    expect(sizes.size).toBeGreaterThanOrEqual(4)
    dressHuman(scene, 'captured')
    expect(top.geometry).toBe(originalTop)
    expect(body.geometry).toBe(originalBody)
    expect(top.userData.scanPins).toBe(originalPins)
    expect((top.material as MeshStandardMaterial).map).toBe(originalMap)
    expect(scene.getObjectByName('WorkshopApron')).toBeUndefined()
    expect(scene.userData.captureRig.outfit).toBeUndefined()
  })
  it.each(['cape', 'apron'] as const)('binds the %s and moves the free rows independently of the body', (style) => {
    const scene = subject(style === 'cape' ? 2.2 : 0.92)
    dressHuman(scene, style)
    const name = style === 'cape' ? 'WorkshopCape' : 'WorkshopApron'
    const piece = scene.getObjectByName(name) as SkinnedMesh
    valid(piece)
    const { skinWeight, skinIndex } = piece.geometry.attributes
    expect(skinWeight.array.every((w, i) => w > 0 || skinIndex.array[i] === 0)).toBe(true)
    expect(piece.userData.workshopFabric.pins.length).toBe(17)
    const clip = new AnimationClip('New motion', 1, [
      new QuaternionKeyframeTrack('Hips.quaternion', [0, 1], [0, 0, 0, 1, 0, Math.sin(0.2), 0, Math.cos(0.2)])
    ])
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(clip).play()
    const simulation = createFabric(scene)
    for (let i = 0; i < 32; i++) {
      mixer.update(1 / 60)
      scene.updateMatrixWorld(true)
      simulation.update(1 / 60, 4)
    }
    const moving = scene.getObjectByName(name + '_Fabric') as SkinnedMesh
    const pos = moving.geometry.attributes.position
    expect(pos.array.every(Number.isFinite)).toBe(true)
    const delta = (id: number) =>
      piece.getVertexPosition(id, new Vector3()).distanceTo(new Vector3().fromBufferAttribute(pos, id))
    expect(delta(8)).toBeLessThan(0.0001)
    expect(delta(pos.count - 9)).toBeGreaterThan(0.003)
    simulation.dispose()
    dressHuman(scene, 'jersey')
    expect(scene.getObjectByName(name)).toBeUndefined()
    expect(scene.getObjectByName(name + '_Fabric')).toBeUndefined()
    const replacement = createFabric(scene)
    expect(replacement.count).toBe(1)
    replacement.dispose()
  })
  it.each(humanOutfits)('simulates %s across the fitted surface without opening the seams', (style) => {
    const scene = subject(1.75)
    dressHuman(scene, style)
    const top = scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
    const actor = createFabric(scene)
    expect(actor.count).toBe(style === 'cape' || style === 'apron' ? 2 : 1)
    const moving = scene.getObjectByName('Wolf3D_Outfit_Top_Fabric') as SkinnedMesh
    const position = moving.geometry.attributes.position
    const arm = scene.getObjectByName('LeftArm')!
    for (let i = 0; i < 15; i++) {
      arm.rotation.x = 0.012 * i
      actor.update(1 / 60, 16)
    }
    const pins = new Set<number>(top.userData.scanPins)
    const zones = new Set<number>()
    let moved = 0
    const q = new Vector3()
    const p = new Vector3()
    for (let i = 0; i < position.count; i++) {
      const gap = top.getVertexPosition(i, q).distanceTo(p.fromBufferAttribute(position, i))
      if (!Number.isFinite(gap) || gap > 0.065) throw Error('Unbounded motion')
      if (pins.has(i) && gap > 0.00001) throw Error('Detached seam')
      if (gap > 0.0005) {
        zones.add(Math.floor(q.y * 8))
        moved++
      }
    }
    expect(moved).toBeGreaterThan(position.count * 0.25)
    expect(zones.size).toBeGreaterThanOrEqual(3)
    actor.dispose()
  })
  it('preserves the last valid outfit on invalid changes', () => {
    const scene = subject(1.2)
    dressHuman(scene, 'cape')
    const cloth = scene.getObjectByName('WorkshopCape')
    expect(() => dressHuman(scene, 'jersey', 'style(')).toThrow()
    expect(() => dressHuman(scene, 'fake' as never)).toThrow()
    expect(scene.getObjectByName('WorkshopCape')).toBe(cloth)
  })

  it('reloads a fitted shell and free panel, overriding baked morphs only while the live solver is attached', async () => {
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
    const scene = subject(1.75)
    dressHuman(scene, 'apron')
    scene.traverse((part) => {
      if (!(part instanceof SkinnedMesh)) return
      part.material = new MeshStandardMaterial()
      if (!part.userData.workshopFabric) return
      const g = part.geometry
      g.morphTargetsRelative = true
      g.morphAttributes.position = [
        new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.3), 3)
      ]
      part.updateMorphTargets()
      part.morphTargetInfluences![0] = 1
    })
    const bytes = await new GLTFExporter().parseAsync(scene, { binary: true })
    const loaded = await new GLTFLoader().parseAsync(bytes as ArrayBuffer, '')
    loaded.scene.position.set(0.45, 0, -0.32)
    loaded.scene.rotation.y = 0.06
    const actor = createFabric(loaded.scene)
    expect(actor.surfaces.map((s) => s.fitted)).toEqual([true, false])
    const arm = loaded.scene.getObjectByName('LeftArm')!
    arm.rotation.z = -0.22
    actor.reset()
    for (const { mesh, proxy, positions, fitted } of actor.surfaces) {
      const p = proxy.geometry.attributes.position
      expect(mesh.morphTargetInfluences).toEqual([1])
      expect(proxy.geometry.morphAttributes.position).toBeUndefined()
      expect(p.count).toBe(mesh.geometry.attributes.position.count)
      expect(positions.length < p.count).toBe(fitted)
      const q = new Vector3()
      for (let i = 0; i < p.count; i += 58) {
        mesh.applyBoneTransform(i, q.fromBufferAttribute(mesh.geometry.attributes.position, i))
        if (q.distanceTo(new Vector3().fromBufferAttribute(p, i)) > 0.0001)
          throw Error('Live simulation applied a baked offset')
      }
    }
    const top = actor.surfaces[0]
    function wind(force: number) {
      actor.reset()
      for (let i = 0; i < 8; i++) actor.update(1 / 60, force)
      return top.positions.reduce((sum, p, i) => sum + p.z - top.targets[i].z, 0) / top.positions.length
    }
    expect(wind(-16) - wind(16)).toBeGreaterThan(0.002)
    actor.dispose()
    for (const { mesh } of actor.surfaces) {
      expect(mesh.morphTargetInfluences).toEqual([1])
      expect(mesh.children).toHaveLength(0)
    }
  })

  it('rejects out-of-range cuff positions before allocating a fitted shell', () => {
    const scene = subject(1.75)
    dressHuman(scene, 'jacket')
    const top = scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
    top.geometry.attributes.position.setXYZ(0, 0.3, -1e6, 0)
    expect(createFabric(scene).count).toBe(0)
  })
})
