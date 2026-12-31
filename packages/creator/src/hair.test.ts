import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { exportVrm } from './vrm'
import { Vector3, Quaternion, SkinnedMesh } from 'three'
import { expect, it, vi } from 'vitest'
import { createAvatar, starter, animationClips, exportGlb, poseAvatar } from './index'
import { hairSprings, updateHair } from './hair'

it.each(['braids', 'bob', 'short', 'crest', 'curls'] as const)('anchors, damps and resets moving %s', (hair) => {
  const r = { ...starter('person'), hair, hairMotion: 100 }
  const scene = createAvatar(r)
  const mesh = scene.getObjectByName('Hairstyle') as SkinnedMesh
  const nodes = mesh.skeleton.bones
  const config = hairSprings(nodes, r)!
  expect(config.springs.length).toBeGreaterThan(0)
  const joint = nodes[config.springs[0].joints[0].node]
  const origin = joint.position.clone()
  const angle = () => joint.quaternion.angleTo(new Quaternion())
  const target = scene.getObjectByName('Head')!
  updateHair(scene, 0)
  target.position.x += 0.045
  updateHair(scene, 1 / 60)
  expect(angle()).toBeGreaterThan(0.02)
  expect(angle()).toBeLessThan(0.46)
  const displaced = joint.quaternion.clone()
  target.rotation.z = 0.6
  for (let i = 2; i <= 120; i++) updateHair(scene, i / 60)
  expect(angle()).toBeGreaterThan(0.0001)
  expect(joint.quaternion.angleTo(displaced)).toBeGreaterThan(0.012)
  expect(joint.position.equals(origin)).toBe(true)
  target.position.x -= 0.045
  target.rotation.z = 0
  updateHair(scene, 0, true)
  expect(angle()).toBeCloseTo(0, 6)
  expect(animationClips(scene).every((c) => c.tracks.some((t) => t.name === joint.name + '.quaternion'))).toBe(true)
  const position = mesh.geometry.attributes.position
  const p = new Vector3()
  for (let i = 0; i < position.count; i++) {
    const diff = mesh.getVertexPosition(i, p).distanceTo(new Vector3().fromBufferAttribute(position, i))
    if (diff > 1e-6) throw new Error('Bind pose drift ' + diff)
  }
})
it('leaves rigid styles and zero motion without extra joints', () => {
  for (const r of [
    { ...starter('person'), hair: 'wrap' as const },
    { ...starter('person'), hair: 'braids' as const, hairMotion: 0 }
  ]) {
    const scene = createAvatar(r)
    const nodes = (scene.getObjectByName('Hairstyle') as SkinnedMesh).skeleton.bones
    expect(nodes.some((n) => n.name.startsWith('Hair'))).toBe(false)
    expect(hairSprings(nodes, r)).toBeUndefined()
  }
})

it('reopens animated hair and facial hair from GLB and addresses the same joints from VRM', async () => {
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(b: Blob) {
        this.result = await b.arrayBuffer()
        this.onloadend?.()
      }
    }
  )
  try {
    const r = {
      ...starter('elf'),
      hair: 'braids' as const,
      facialHair: 'beard' as const,
      age: 98,
      faceWidth: 85,
      freckles: true
    }
    const { scene, animations } = await new GLTFLoader().parseAsync(await exportGlb(r, true), '')
    const name = 'HairLeft_0'
    const bone = scene.getObjectByName(name)!
    const mesh = scene.getObjectByName('Hairstyle') as SkinnedMesh
    expect(mesh.skeleton.bones).toContain(bone)
    for (const clip of animations) {
      const track = clip.tracks.find((t) => t.name === name + '.quaternion')!
      const q = new Quaternion().fromArray(track.values).normalize()
      const tail = new Quaternion().fromArray(track.values, track.values.length - 4).normalize()
      expect(q.angleTo(tail)).toBeLessThan(0.003)
    }
    const face = scene.getObjectByName('FacialHair') as SkinnedMesh
    expect(face.morphTargetDictionary?.jawOpen).toBeDefined()
    const p = new Vector3(),
      before = new Vector3()
    const joint = mesh.skeleton.bones.findIndex((b) => b.name === 'HairLeft_3')
    const skin = mesh.geometry.attributes.skinIndex
    let tip = -1
    for (let i = 0; i < skin.count; i++) if (skin.getX(i) === joint) tip = i
    expect(tip).toBeGreaterThan(-1)
    updateHair(scene, 0)
    mesh.getVertexPosition(tip, before)
    scene.getObjectByName('Head')!.position.x += 0.045
    updateHair(scene, 1 / 60)
    mesh.getVertexPosition(tip, p)
    expect(Math.abs(p.x - before.x - 0.045)).toBeGreaterThan(0.01)
    const data = await exportVrm(r, 'Test')
    const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, new DataView(data).getUint32(12, true))))
    const ext = doc.extensions.VRMC_springBone
    expect(ext.springs).toHaveLength(2)
    expect(doc.nodes[ext.springs[0].joints[0].node].name).toBe('HairRight_0')
    expect(doc.nodes[ext.colliders[0].node].name).toBe('Head')
    expect(doc.nodes[ext.colliders[1].node].name).toBe('Spine2')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps simulated braid tips consistent across live and export refresh rates', () => {
  const scene = createAvatar({ ...starter('person'), hair: 'braids' })
  const tip = scene.getObjectByName('HairLeft_4')!
  const sample = (fps: number) => {
    poseAvatar(scene, 0, 'rest')
    const positions: Vector3[] = []
    for (let i = 0; i <= 2 * fps; i++) {
      poseAvatar(scene, i / fps, 'walk')
      if (i >= fps && i % (fps / 30) === 0) positions.push(tip.getWorldPosition(new Vector3()))
    }
    return positions
  }
  const offline = sample(30),
    live = sample(120)
  for (const [i, point] of offline.entries()) expect(point.distanceTo(live[i])).toBeLessThan(0.01)
})
