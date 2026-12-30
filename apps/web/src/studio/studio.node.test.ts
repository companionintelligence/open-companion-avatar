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
  it('exports a cat guide by reference without granting rights to the model', () => {
    const p = parsePack({ ...start('maine-coon'), name: 'Ginger', voice: 'june' })
    const pack = portablePack(p)
    expect(pack.assets).toHaveLength(1)
    expect(pack.assets[0].rights).toContain('CC0-1.0')
    expect(pack.assets[0].rights).not.toContain('Rocketbox')
    const loaded = perform(readPackFile(JSON.stringify(pack)))
    expect(loaded.character.source).toBe('/assets/avatars/maine-coon-cat-rigged.glb')
    expect(initial(loaded.character.source, loaded)).toEqual(p)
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
  it('identifies the supplied animal skeleton in a local GLB inspection', async () => {
    const file = new URL('../../../../assets/avatars/maine-coon-cat-rigged.glb', import.meta.url)
    const cat = await inspect(new Blob([new Uint8Array(readFileSync(file))]))
    expect(cat.quadruped).toBe(true)
    expect(pawCount(cat.slots)).toBe(4)
    expect(cat.slots).toContain('jaw')
    expect(pawCount(['frontFootL', 'frontFootR', 'rearFootL', 'rearFootR'])).toBe(4)
    expect(pawCount(['leftHand', 'rightHand', 'leftFoot', 'rightFoot'])).toBe(0)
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
  it('rejects broken files and out of range joints', async () => {
    await expect(inspect(new Blob(['short']))).rejects.toThrow()
    await expect(
      inspect(blob({ asset: { version: '2.0' }, nodes: [{}], skins: [{ joints: [-1] }] }))
    ).rejects.toThrow()
    await expect(inspect(blob({ asset: { version: '1.0' } }))).rejects.toThrow()
  })
})
