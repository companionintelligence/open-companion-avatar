import { describe, expect, it } from 'vitest'
import { parsePack, portablePack, readPackFile } from './format'
import { parseLocalGuide, start, selectionFor } from './guides'

describe('private Studio appearances', () => {
  it('keeps a browser-only reference out of portable guide files', () => {
    const pack = start('june')
    const workshop = 'studio:' + 'abc123'.repeat(4) + ':1'
    const guide = { ...pack, workshop }
    expect(parseLocalGuide(guide)).toEqual(guide)
    expect(() => parsePack(guide)).toThrow()
    expect(() => readPackFile(JSON.stringify(guide))).toThrow()
    expect(() => portablePack(guide)).toThrow()
    expect(parseLocalGuide(pack)).toEqual(pack)
    for (const value of [
      'blob:test',
      'studio:../abc:1',
      'local-rig:123',
      'https://example.org',
      null,
      {},
      1
    ]) {
      expect(() => parseLocalGuide({ ...pack, workshop: value })).toThrow()
    }
    expect(() => parseLocalGuide({ ...guide, recipe: {} })).toThrow()
  })
  it('retains a tab-only selection across audition and editing, without turning it into a URL', () => {
    for (const source of ['orb:local-portrait', 'blob:test', 'local-rig:123'])
      expect(selectionFor(source)).toBe(source)
    for (const source of ['orb:jane', '/avatar.glb', 'studio:123:1'])
      expect(selectionFor(source)).toBeUndefined()
  })
})
