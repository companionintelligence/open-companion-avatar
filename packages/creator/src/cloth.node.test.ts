import { Quaternion, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createAvatar, disposeAvatar, exportGlb, starter, updateCloth, outfits, createFabric } from './index'
import { exportVrm } from './vrm'
const moving = { ...starter('person'), hair: 'braids' as const, clothMotion: 100 }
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

it('does not grow the skeleton on older designs', () => {
  const scene = createAvatar(starter('person'))
  expect(scene.getObjectByName('Hem_0_0')).toBeUndefined()
  expect(createFabric(scene).count).toBe(0)
  disposeAvatar(scene)
})
it.each(outfits)('reloads the %s body and sleeves as one live surface with attached trim', async (outfit) => {
  const { scene } = await new GLTFLoader().parseAsync(await exportGlb({ ...moving, outfit }, 'live'), '')
  const actor = createFabric(scene)
  expect(actor.count).toBe(1)
  const surface = actor.surfaces[0]
  expect(surface.fitted).toBe(true)
  const trim = scene.getObjectByName('Details') as SkinnedMesh
  const arm = scene.getObjectByName('LeftArm')!
  arm.rotation.x = 0.2
  actor.reset()
  for (let i = 0; i < 12; i++) actor.update(1 / 60, -15)
  const movement = (mesh: SkinnedMesh, part: (x: number, y: number) => boolean) => {
    const proxy = mesh.getObjectByName(mesh.name + '_Fabric') as SkinnedMesh
    const { position } = proxy.geometry.attributes
    const source = mesh.geometry.attributes.position
    const p = new Vector3(),
      q = new Vector3()
    let peak = 0
    for (let i = 0; i < position.count; i++)
      if (part(source.getX(i), source.getY(i)))
        peak = Math.max(peak, mesh.getVertexPosition(i, p).distanceTo(q.fromBufferAttribute(position, i)))
    return peak
  }
  expect(movement(surface.mesh, (x, y) => y < 1.1 && Math.abs(x) < 0.1)).toBeGreaterThan(0.001)
  expect(movement(surface.mesh, (x) => x > 0.37)).toBeGreaterThan(0.001)
  expect(movement(trim, (_, y) => y > 0.7 && y < 1.1)).toBeGreaterThan(0.001)
  expect(movement(trim, (_, y) => y < 0.6)).toBeLessThan(0.0001)
  actor.dispose()
  expect(trim.children).toHaveLength(0)
})
it.each(outfits)('keeps %s trims weighted to the garment and responds to new hip movement', (outfit) => {
  for (const size of [-100, 100]) {
    const scene = createAvatar({ ...moving, outfit, build: size, hips: -size, height: size })
    const joint = scene.getObjectByName('Hem_0_0')!
    const waist = scene.getObjectByName('Hips')!
    const tip = scene.getObjectByName('Hem_0_2')!
    const parent = joint.position.clone()
    const length = tip.position.length()
    for (const name of ['Top', 'Details']) {
      const m = scene.getObjectByName(name) as SkinnedMesh
      const { skinIndex, skinWeight, position } = m.geometry.attributes
      let mobile = 0
      for (let i = 0; i < position.count; i++) {
        let total = 0
        for (let k = 0; k < 4; k++) {
          const w = skinWeight.getComponent(i, k)
          const bone = m.skeleton.bones[skinIndex.getComponent(i, k)]
          total += w
          if (bone.name.startsWith('Hem_') && w > 0) {
            mobile++
            if (position.getY(i) > 0.915) throw new Error('Unpinned waist')
          }
        }
        if (Math.abs(total - 1) > 1e-6) throw new Error('Invalid weight sum')
      }
      expect(mobile).toBeGreaterThan(36)
    }
    updateCloth(scene, 0)
    waist.position.x += 0.032
    updateCloth(scene, 1 / 60)
    expect(joint.quaternion.angleTo(new Quaternion())).toBeGreaterThan(0.01)
    expect(joint.position.equals(parent)).toBe(true)
    expect(tip.position.length()).toBeCloseTo(length, 6)
    for (let i = 2; i < 120; i++) updateCloth(scene, i / 60)
    expect(joint.quaternion.angleTo(new Quaternion())).toBeLessThan(0.12)
    updateCloth(scene, 0, true)
    expect(joint.quaternion.angleTo(new Quaternion())).toBeCloseTo(0)
    disposeAvatar(scene)
  }
})
it('exports simultaneous spring layers in GLB and VRM and ordinary joint tracks in animated GLBs', async () => {
  for (const binary of [await exportGlb(moving), await exportVrm(moving, 'Test')]) {
    const { parser } = await new GLTFLoader().parseAsync(binary, '')
    const data = parser.json
    const ext = data.extensions.VRMC_springBone
    expect(ext.springs).toHaveLength(14)
    for (const s of ext.springs) {
      const group = ext.colliderGroups[s.colliderGroups[0]]
      const names = group.colliders.map((i: number) => data.nodes[ext.colliders[i].node].name)
      expect(names).toEqual(s.name.startsWith('Hair') ? ['Head', 'Spine2'] : ['Hips', 'LeftUpLeg', 'RightUpLeg'])
    }
  }
  const { animations } = await new GLTFLoader().parseAsync(await exportGlb({ ...moving, hair: 'none' }, true), '')
  for (const clip of animations) {
    const tracks = clip.tracks.filter((t) => t.name.startsWith('Hem_'))
    expect(tracks.length).toBeGreaterThan(0)
    for (const track of tracks) {
      const a = new Quaternion().fromArray(track.values).normalize()
      const b = new Quaternion().fromArray(track.values, track.values.length - 4).normalize()
      expect(a.angleTo(b)).toBeLessThan(0.015)
      expect(track.values.every(Number.isFinite)).toBe(true)
    }
  }
})
it('leaves live guides free for new motion on a reloaded animated GLB', async () => {
  const { parser, scene, animations } = await new GLTFLoader().parseAsync(
    await exportGlb({ ...moving, outfit: 'tunic' }, 'live'),
    ''
  )
  expect(parser.json.extensions.VRMC_springBone.springs).toHaveLength(14)
  expect(animations).toHaveLength(4)
  for (const clip of animations) {
    expect(clip.tracks.some((t) => /^(Hair|Hem_)/.test(t.name))).toBe(false)
    expect(clip.tracks.some((t) => t.name === 'Hips.position')).toBe(true)
  }
  const top = scene.getObjectByName('Top') as SkinnedMesh
  const hips = scene.getObjectByName('Hips')!
  const sample = () => hips.worldToLocal(top.getVertexPosition(0, new Vector3()).applyMatrix4(top.matrixWorld))
  const sweep = (fps: number) => {
    const points: Vector3[] = []
    for (let i = 0; i <= fps; i++) {
      const t = i / fps
      hips.position.x = 0.044 * Math.sin(t * 7)
      hips.rotation.y = 0.18 * Math.sin(t * 9)
      scene.updateMatrixWorld(true)
      updateCloth(scene, t, i === 0)
      if (i % (fps / 6) === 0) points.push(sample())
    }
    return points
  }
  const slow = sweep(24),
    fast = sweep(120)
  expect(Math.max(...slow.map((p) => p.distanceTo(slow[0])))).toBeGreaterThan(0.002)
  for (let i = 0; i < fast.length; i++) expect(fast[i].distanceTo(slow[i])).toBeLessThan(0.005)
})
