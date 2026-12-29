import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { localInputAssets } from './headsetStore'

vi.mock('./Inputs', () => ({ Controller: () => null, Hand: () => null }))
vi.mock('@react-three/xr', () => ({}))

const web = new URL('../../../../../../apps/web/', import.meta.url)
const directory = new URL('public/xr-input/', web)

function entry(href: string, content?: string) {
  return {
    location: new URL(href),
    querySelector: (selector: string) => (selector === 'meta[name="ci-avatar-xr-input"]' && content ? { content } : null)
  } as unknown as Document
}

describe('locally served WebXR hand and controller assets', () => {
  it('opts the web app into its own pack without changing unmarked or native entry points', () => {
    const html = readFileSync(new URL('index.html', web), 'utf8')
    expect(html).toContain('<meta name="ci-avatar-xr-input" content="/xr-input/"')
    const url = 'https://example.test:8443/room/'
    expect(localInputAssets(entry(url, '/xr-input/'))).toEqual({ baseAssetPath: 'https://example.test:8443/xr-input/' })
    expect(localInputAssets(entry(url))).toEqual({})
    expect(localInputAssets(entry(url, '//other.test/xr-input/'))).toEqual({})
    expect(localInputAssets(entry('capacitor://localhost/', '/xr-input/'))).toEqual({})
  })

  it('resolves every layout locally, including unknown controllers via generic-trigger', () => {
    const index = JSON.parse(readFileSync(new URL('profilesList.json', directory), 'utf8'))
    expect(Object.keys(index).sort()).toEqual([
      'generic-hand', 'generic-trigger', 'meta-quest-touch-plus', 'pico-4', 'pico-4u', 'pico-g2', 'pico-neo2', 'pico-neo3'
    ])
    const files = new Map<string, number>()
    for (const name of Object.keys(index)) {
      expect(index[name].path).toBe(name + '/profile.json')
      const url = new URL(index[name].path, directory)
      const profile = JSON.parse(readFileSync(url, 'utf8'))
      expect(profile.profileId).toBe(name)
      const expected = name === 'generic-trigger' ? ['left', 'right', 'none'] : ['left', 'right']
      for (const side of expected) expect(profile.layouts[side]).toBeDefined()
      for (const layout of Object.values(profile.layouts) as { assetPath: string }[]) {
        expect(layout.assetPath).toMatch(/^(left|right|none)\.glb$/)
        const model = new URL(layout.assetPath, url)
        const bytes = readFileSync(model)
        expect(bytes.toString('ascii', 0, 4)).toBe('glTF')
        expect(bytes.readUInt32LE(8)).toBe(bytes.length)
        files.set(model.href, bytes.length)
      }
    }
    expect([...files.values()].reduce((sum, n) => sum + n, 0)).toBeLessThan(8_000_000)
    expect(readFileSync(new URL('LICENSE.md', directory), 'utf8')).toContain('Copyright (c) 2019 Amazon')
  })
})
