import { afterEach, describe, expect, it, vi } from 'vitest'
import { directPortrait, hasPortrait, pinPortrait, validateSelection } from './device'

afterEach(() => vi.unstubAllGlobals())

describe('local portrait launch', () => {
  it('only restores on a dedicated Studio link', () => {
    for (const url of ['', '?portrait=1', '?studio=1', '?studio=1&portrait=jane',
      '?studio=1&portrait=1&roomReplay=1', '?studio=1&portrait=1&walk']) {
      expect(directPortrait(url)).toBe(false)
    }
    expect(directPortrait('?studio=1&portrait=1')).toBe(true)
    expect(directPortrait('?portrait=1&studio=1&qa=trial')).toBe(true)
  })

  it('fails closed when browser storage is blocked', () => {
    vi.stubGlobal('localStorage', { getItem() { throw Error('blocked') } })
    expect(hasPortrait()).toBe(false)
  })

  it('rejects missing, oversized or extra members before loading a stored model', () => {
    const file = new File(['test'], 'head.glb')
    const oversized = new File(['test'], 'large.glb')
    Object.defineProperty(oversized, 'size', { value: 24 * 1024 * 1024 })
    for (const bad of [undefined, [], [new File([], 'empty')], [{}], Array(5).fill(file), [oversized, file]]) {
      expect(() => validateSelection(bad)).toThrow()
    }
    expect(() => validateSelection([file])).not.toThrow()
  })

  it('does not leave an active shortcut when IndexedDB cannot commit', async () => {
    const items = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => items.get(k),
      setItem: (k: string, v: string) => items.set(k, v),
      removeItem: (k: string) => items.delete(k)
    })
    vi.stubGlobal('indexedDB', { open() { throw Error('blocked') } })
    await expect(pinPortrait([new File(['test'], 'head.glb')])).rejects.toThrow('blocked')
    expect(hasPortrait()).toBe(false)
  })
})
