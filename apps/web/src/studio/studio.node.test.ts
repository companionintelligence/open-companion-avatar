import { neuralBodyFor } from '../../../../packages/core/src/components/scene/avatar/orb/orbCatalog'
import { afterEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { characterFor, StudioPerformance } from '@ci-avatar/core/services/studio'
import { rolePrompt } from '../../../../packages/core/src/services/llm/config/guide'
import { bodies, looks, outfitCount, parsePack, portablePack, readShelf, readPackFile, styles } from './format'
import { base, initial, perform, start } from './guides'
import { inspect, issues, pawCount } from './inspect'
const catalog = JSON.parse(readFileSync(new URL('../../public/studio/catalog.json', import.meta.url), 'utf8'))
afterEach(() => StudioPerformance.set({}))
describe('portable guides', () => {
  it.each(bodies)('maps every approved outfit and voice for %s', (id) => {
    const c = base(id)
    expect(c.id).toBe(id)
    expect(outfitCount[id] ?? 1).toBe(c.outfits?.length ?? 1)
    for (let outfit = 0; outfit < (c.outfits?.length ?? 1); outfit++) {
      const p = readPackFile(JSON.stringify({ ...start(id), outfit }))
      const exported = portablePack(p)
      expect(readPackFile(JSON.stringify(exported))).toEqual(p)
      expect(exported.assets[0].ref).toBe(
        id.startsWith('neural-') ? neuralBodyFor(c.source) : perform(p).character.source
      )
      expect(exported.assets.every((a) => /^[a-f0-9]{64}$/.test(a.sha256))).toBe(true)
      exported.assets[0].sha256 = 'bad'
      expect(() => readPackFile(JSON.stringify(exported))).toThrow()
      expect(characterFor(perform(p).character.source)?.id).toBe(id)
      expect(perform(p).character.voice).toEqual(c.voice)
      expect(initial(perform(p).character.source)).toMatchObject({ body: id, outfit })
    }
  })
  it.each([
    ['maine-coon', 'Maine Coon', 'maine-coon-cat'],
    ['labrador-retriever', 'Labrador Retriever', 'labrador-retriever'],
    ['alpaca', 'Alpaca', 'alpaca']
  ] as const)('preserves the bundled %s attribution and a custom voice across export and import', (id, name, file) => {
    const p = parsePack({ ...start(id), name: 'Ginger', voice: 'june' })
    const pack = portablePack(p)
    expect(pack.assets).toHaveLength(1)
    expect(pack.assets[0].rights).toBe(
      name + ' by grab3d.com (CC0-1.0 per GLB metadata). This pack references the bundled model.'
    )
    const loaded = perform(readPackFile(JSON.stringify(pack)))
    expect(loaded.character.source).toBe('/assets/avatars/' + file + '-rigged.glb')
    expect(loaded.character.voice).toEqual(base('june').voice)
    expect(initial(loaded.character.source, loaded)).toEqual(p)
    pack.assets[0].rights = 'Different terms'
    expect(() => readPackFile(JSON.stringify(pack))).toThrow()
  })

  it('only applies the reviewed role on its own body and restores it on reopen', () => {
    const p = parsePack({
      ...start('neural-jane'),
      name: 'Ada',
      role: 'Planner',
      voice: 'theo',
      example: 'Example excluded',
      direction: 'Ask for one example.',
      manner: 'calm',
      light: 'warm_amber'
    })
    const role = perform(p)
    expect(role.character.voice).toEqual(base('theo').voice)
    const source = role.character.source
    expect(rolePrompt(undefined, source)).not.toContain('Ada')
    StudioPerformance.set({ current: role })
    expect(rolePrompt(undefined, source)).toContain('Ada, Planner')
    expect(rolePrompt(undefined, source)).toContain(p.direction)
    expect(rolePrompt(undefined, source)).not.toContain(p.example)
    expect(rolePrompt(undefined, base('june').source)).not.toContain('Ada')
    expect(initial(source, role)).toEqual(p)
    expect(initial(base('june').source, role).name).toBe('June')
  })
  it('validates the shipped catalog, appearance and manner enums', () => {
    expect(readShelf(catalog).length).toBeGreaterThan(1)
    for (const light of looks)
      for (const manner of styles)
        expect(parsePack({ ...catalog[0], light, manner })).toMatchObject({ light, manner })
  })
  it.each([
    { version: 2 },
    { role: '\u202eHidden' },
    { role: '<markup>' },
    { outfit: -1 },
    { outfit: 1 },
    { name: 'A\nB' },
    { voice: 'remote' },
    { token: 'bad' },
    { direction: 'file:///private' },
    { body: 'orb:local-1' },
    { role: 'A'.repeat(73) },
    { light: 0 },
    { manner: 'none' }
  ])('rejects disallowed pack fields %#', (mod) => {
    expect(() => parsePack({ ...catalog[0], ...mod })).toThrow()
  })
  it('bounds files and collections', () => {
    expect(() => readPackFile(' '.repeat(8193))).toThrow()
    expect(() => readPackFile('{')).toThrow()
    expect(() => readShelf(Array(49).fill(catalog[0]))).toThrow()
    expect(() => readShelf({})).toThrow()
  })
})
function blob(scene: unknown) {
  const raw = JSON.stringify(scene)
  const n = Math.ceil(raw.length / 4) * 4
  const words = new Uint32Array([0x46546c67, 2, n + 20, n, 0x4e4f534a])
  return new Blob([words, raw.padEnd(n)])
}
describe('audition', () => {
  it.each([
    ['maine-coon-cat', true],
    ['labrador-retriever', false],
    ['alpaca', false]
  ] as const)('identifies the supplied %s skeleton in a local GLB inspection', async (name, jaw) => {
    const file = new URL('../../../../assets/avatars/' + name + '-rigged.glb', import.meta.url)
    const animal = await inspect(new Blob([new Uint8Array(readFileSync(file))]))
    expect(animal.quadruped).toBe(true)
    expect(pawCount(animal.slots)).toBe(4)
    expect(animal.slots.includes('jaw')).toBe(jaw)
  })

  it('counts each foot once with either the original or the sanitized bindings', () => {
    expect(pawCount(['frontFootL', 'frontFootR', 'rearFootL', 'rearFootR'])).toBe(4)
    expect(pawCount(['frontToeL', 'frontToeR', 'rearToeL', 'rearToeR'])).toBe(4)
    expect(pawCount(['frontFoot.L', 'frontToe.L', 'frontToe.R', 'rearFoot.L'])).toBe(3)
    expect(pawCount(['leftHand', 'rightHand', 'leftFoot', 'rightFoot'])).toBe(0)
  })

  it('matches loader names and distinguishes approximations on a Turntable rig', async () => {
    const joints = [
      'Hips', 'Spine', 'Spine1', 'Spine2', 'Head', 'Neck', 'LeftEye', 'RightEye',
      'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand'
    ]
    const targetNames = [
      'jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight', 'browOuterUpLeft',
      'browOuterUpRight', 'browInnerUp', 'browDownLeft', 'browDownRight', 'cheekSquintLeft', 'cheekSquintRight',
      'mouthClose', 'mouthPucker'
    ]
    const result = await inspect(blob({
      asset: { version: '2.0' },
      nodes: joints.map((name) => ({ name: 'mixamorig:' + name })),
      skins: [{ joints: joints.map((_, i) => i) }],
      meshes: [{ extras: { targetNames } }]
    }))
    expect(result.slots).toHaveLength(16)
    expect(issues(result.slots)).toEqual([])
    expect(result).toMatchObject({ quadruped: false, shapes: 15, direct: 0 })
  })

  it('reports dedicated speech shapes on June’s shipped rig', async () => {
    const file = new URL('../../../../assets/avatars/rocketbox/Female_Adult_07.hd.glb', import.meta.url)
    const result = await inspect(new Blob([new Uint8Array(readFileSync(file))]))
    expect(result).toMatchObject({ direct: 15, shapes: 15 })
    expect(issues(result.slots)).toEqual([])
  })

  it('resolves an explicit humanoid binding and reports missing slots', async () => {
    const result = await inspect(
      blob({
        asset: { version: '2.0' },
        nodes: [{ name: 'Rig01' }, { name: 'Headphones' }],
        skins: [{ joints: [0, 1] }],
        extensions: {
          VRMC_vrm: { humanoid: { humanBones: { head: { node: 0 } } }, expressions: { preset: { aa: {} } } }
        }
      })
    )
    expect(result.slots).toEqual(['head'])
    expect(issues(result.slots)).toContain('neck')
    expect(result.names).toHaveLength(1)
    expect(result.vrm).toBe(true)
  })
  it('counts only cues routed by a VRM expression manager when mesh controls also exist', async () => {
    const result = await inspect(
      blob({
        asset: { version: '2.0' },
        nodes: [{ name: 'Hips' }],
        skins: [{ joints: [0] }],
        meshes: [{ extras: { targetNames: ['viseme_sil', 'jawOpen'] } }],
        extensions: {
          VRMC_vrm: {
            expressions: { preset: { aa: {}, ee: {}, ih: {}, oh: {}, ou: {} }, custom: { PP: {} } }
          }
        }
      })
    )
    expect(result.names).toEqual(['aa', 'ee', 'ih', 'oh', 'ou', 'PP'])
    expect(result).toMatchObject({ vrm: true, shapes: 14, direct: 2 })
  })

  it('rejects broken files and out of range joints', async () => {
    await expect(inspect(new Blob(['short']))).rejects.toThrow()
    await expect(
      inspect(blob({ asset: { version: '2.0' }, nodes: [{}], skins: [{ joints: [-1] }] }))
    ).rejects.toThrow()
    await expect(inspect(blob({ asset: { version: '1.0' } }))).rejects.toThrow()
  })
})
