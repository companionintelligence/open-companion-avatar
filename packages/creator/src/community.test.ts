import { expect, it } from 'vitest'
import { Bone, MeshPhysicalMaterial, SkinnedMesh, Vector3 } from 'three'
import {
  isPack,
  readPack,
  isRecipe,
  withPack,
  stackFor,
  editPack,
  importPacks,
  outfitPack,
  creditForPacks,
  combinedPack,
  packsFor,
  examplePacks,
  createAvatar,
  disposeAvatar,
  starter,
  type WorkshopPack,
  materials,
  poseAvatar
} from './index'

it('keeps old one-pack recipes and merges only enabled parts with their matching materials', () => {
  const [coat, crown, audio] = examplePacks
  const legacy = { ...starter('person'), pack: coat }
  expect(isRecipe(legacy)).toBe(true)
  expect(combinedPack(legacy)).toEqual(coat)
  const design = withPack(withPack(withPack(starter('elf'), coat), crown), audio)
  expect(packsFor(design)).toEqual([coat, crown, audio])
  expect(withPack(design, crown)).toEqual(design)
  const edited = { ...design, top: '#123456' }
  expect(editPack(edited, 2, 'up').top).toBe('#123456')
  const hidden = editPack(edited, 0, 'toggle')
  expect(hidden.top).toBe('#123456')
  expect(combinedPack(hidden)?.parts).toEqual([...crown.parts, ...audio.parts])
  const rig = createAvatar(hidden)
  try {
    expect((rig.getObjectByName('Pack_0') as SkinnedMesh).material).toMatchObject({ metalness: 0.68 })
    expect(rig.getObjectByName('Pack_' + (crown.parts.length + audio.parts.length))).toBeUndefined()
    for (const p of [coat, crown, audio]) expect(creditForPacks(hidden)).toContain(p.name)
  } finally {
    disposeAvatar(rig)
  }
  const moved = editPack(hidden, 0, 'down')
  expect(moved.disabledPacks).toEqual([1])
  const removed = editPack(moved, 0, 'remove')
  expect(removed.pack).toEqual(coat)
  expect(removed.disabledPacks).toEqual([0])
  expect(removed.top).toBe(starter('elf').top)
  expect(combinedPack(editPack(removed, 1, 'toggle'))).toBeUndefined()
  expect(editPack(removed, 0, 'toggle').top).toBe(coat.wardrobe!.top)
})

it('round trips a stack without sharing wearer traits and restores the receiving wardrobe', async () => {
  const wearer = { ...starter('bear'), top: '#ab0055', seated: true }
  const base = outfitPack(wearer, 'Camp', 'Tester', 'CC-BY-4.0')
  expect(base.parts).toHaveLength(0)
  expect(() => outfitPack(wearer, 'Camp', '', 'MIT')).toThrow()
  const recipe = withPack(withPack(wearer, base), examplePacks[1])
  const saved = JSON.parse(JSON.stringify(stackFor(editPack(recipe, 1, 'toggle'))))
  for (const key of ['family', 'skin', 'seated', 'packBase']) expect(saved).not.toHaveProperty(key)
  const file = new File([JSON.stringify(saved)], 'wardrobe.packs.json')
  const receiver = starter('robot')
  const imported = await importPacks(receiver, file)
  expect(stackFor(imported)).toEqual(saved)
  expect(imported.top).toBe(wearer.top)
  expect(editPack(imported, 0, 'toggle').top).toBe(receiver.top)
  expect(editPack(imported, 1, 'toggle').top).toBe(examplePacks[1].wardrobe!.top)
  expect(isRecipe(JSON.parse(JSON.stringify(imported)))).toBe(true)
  await expect(importPacks(starter('wolf'), file)).rejects.toThrow()
})

it('rejects orphaned layers, invalid switch indices and over-budget stacks even if hidden', async () => {
  const [coat] = examplePacks
  const wearer = starter('fox')
  const recipe = withPack(wearer, coat)
  for (const extra of [{ layers: [coat] }, { disabledPacks: [0] }, { packBase: coat.wardrobe }])
    expect(isRecipe({ ...wearer, ...extra })).toBe(false)
  for (const patch of [
    { layers: null },
    { layers: [null] },
    { layers: [{ ...coat, url: 'no' }] },
    { layers: Array(8).fill(coat) },
    { disabledPacks: [0, 0] },
    { disabledPacks: [1] },
    { disabledPacks: '0' },
    { disabledPacks: [0.5] },
    { disabledPacks: [-1] },
    { packBase: { ...coat.wardrobe, author: 'extra' } }
  ])
    expect(isRecipe({ ...recipe, ...patch })).toBe(false)
  const large = {
    ...coat,
    parts: Array.from({ length: 5 }, () => ({
      ...coat.parts[0],
      shape: 'mesh' as const,
      vertices: [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0]
      ],
      triangles: Array(1950).fill([0, 1, 2])
    }))
  }
  expect(isPack(large)).toBe(true)
  expect(isRecipe({ ...recipe, pack: large, layers: [{ ...large, name: 'Other' }], disabledPacks: [0, 1] })).toBe(false)
  const extra = { ...stackFor(recipe), url: 'extra' }
  await expect(importPacks(wearer, new File([JSON.stringify(extra)], 'bad.json'))).rejects.toThrow()
})

it('validates declarative packs before geometry creation and rejects nested extras', async () => {
  const base = examplePacks[0]
  for (const pack of examplePacks) {
    expect(await readPack(new File([JSON.stringify(pack)], 'pack.json'))).toEqual(pack)
    const design = withPack(starter('person'), pack)
    expect(isRecipe(design)).toBe(true)
    expect(withPack(design, undefined).pack).toBeUndefined()
  }
  for (const patch of [
    { rig: 'other' },
    { source: '' },
    { author: '<script>' },
    { version: 3 },
    { onLoad: 'x' },
    { license: 'proprietary' },
    { parts: Array(33).fill(base.parts[0]) },
    { wardrobe: { ...base.wardrobe, href: 'https://example.org' } }
  ])
    expect(isPack({ ...base, ...patch })).toBe(false)
  for (const patch of [
    { size: [2, 1, 1] },
    { color: 'url(file)' },
    { shape: 'code' },
    { slot: 'Root' },
    { offset: [1, 2, 3] },
    { vertices: [] },
    { src: 'blob:' },
    { rotate: [NaN, 0, 0] }
  ]) {
    const pack = { ...base, parts: [{ ...base.parts[0], ...patch }] }
    expect(isPack(pack)).toBe(false)
    expect(isRecipe({ ...starter('fox'), pack })).toBe(false)
  }
  await expect(readPack(new File([new Uint8Array(131073)], 'big.json'))).rejects.toThrow(/128 KiB/)
  expect(() => withPack(starter('wolf'), base)).toThrow()
})
it('binds custom garment panels to the spine with bounded triangle indices', () => {
  const pack: WorkshopPack = {
    ...examplePacks[0],
    parts: [
      {
        slot: 'torso',
        shape: 'mesh',
        offset: [0, 0, 0.168],
        size: [0.16, 0.19, 0.1],
        rotate: [0, 0, 0],
        color: 'top',
        vertices: [
          [-1, -1, 0],
          [1, -1, 0],
          [1, 1, 0],
          [-1, 1, 0]
        ],
        triangles: [
          [0, 1, 2],
          [2, 3, 0]
        ]
      }
    ]
  }
  const model = createAvatar(withPack(starter('person'), pack))
  const m = model.getObjectByName('Pack_0') as SkinnedMesh
  const a = m.getVertexPosition(0, new Vector3()),
    b = m.getVertexPosition(2, new Vector3())
  model.getObjectByName('Spine2')!.rotateX(0.31)
  model.updateMatrixWorld(true)
  expect(m.getVertexPosition(0, new Vector3()).distanceTo(a)).toBeLessThan(0.00001)
  expect(m.getVertexPosition(2, new Vector3()).distanceTo(b)).toBeGreaterThan(0.03)
  for (const ids of [
    [1, 2, 4],
    [0, 1, 0],
    [-1, 0, 1],
    [0.5, 1, 2]
  ])
    expect(isPack({ ...pack, parts: [{ ...pack.parts[0], triangles: [ids] }] })).toBe(false)
  disposeAvatar(model)
})
it('changes skeleton and garments together at the extremes of both width controls', () => {
  function size(sign: number) {
    const rig = createAvatar({ ...starter('person'), shoulders: 100 * sign, hips: -100 * sign })
    const width = (name: string) => (rig.getObjectByName(name) as Bone).getWorldPosition(new Vector3()).x
    const arm = width('LeftArm'),
      leg = width('LeftUpLeg')
    const m = rig.getObjectByName('Top') as SkinnedMesh
    const pos = m.geometry.attributes.position
    for (let i = 0; i < pos.count; i += 31) {
      expect(m.getVertexPosition(i, new Vector3()).distanceTo(new Vector3().fromBufferAttribute(pos, i))).toBeLessThan(
        1e-5
      )
    }
    poseAvatar(rig, 1, 'walk')
    expect(m.getVertexPosition(3, new Vector3()).toArray().every(Number.isFinite)).toBe(true)
    disposeAvatar(rig)
    return { arm, leg }
  }
  const a = size(-1),
    b = size(1)
  expect(a.arm).toBeLessThan(b.arm - 0.04)
  expect(a.leg).toBeGreaterThan(b.leg + 0.04)
})
it('authors distinct physical fabric properties, a coated eye and independent pack finishes', () => {
  const values = new Set<string>()
  for (const material of materials) {
    const rig = createAvatar({ ...withPack(starter('person'), examplePacks[1]), material })
    const finish = (s: string) => (rig.getObjectByName(s) as SkinnedMesh).material as MeshPhysicalMaterial
    const m = finish('Top')
    expect(m.isMeshPhysicalMaterial).toBe(true)
    expect(finish('Eyes').clearcoat).toBeGreaterThan(0.5)
    expect(finish('Pack_0').metalness).toBeGreaterThan(0.55)
    values.add([m.roughness, m.metalness, m.sheen].join(','))
    disposeAvatar(rig)
  }
  expect(values.size).toBe(4)
})
it('accepts original recipes and bounds the new optional controls', () => {
  const r = starter('person')
  expect(isRecipe(r)).toBe(true)
  for (const patch of [
    { age: -101 },
    { faceWidth: 0.1 },
    { shoulders: 120 },
    { hips: Infinity },
    { freckles: '1' },
    { facialHair: 'other' },
    { hairMotion: -1 },
    { hairMotion: 101 },
    { material: 'weave' },
    { seated: 0 }
  ]) {
    expect(isRecipe({ ...r, ...patch })).toBe(false)
  }
})
