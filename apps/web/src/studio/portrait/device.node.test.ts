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

describe('early portrait storage', () => {
  function browser(search: string, pinned = true, embedded = false) {
    const location = { pathname: '/', search }
    const localStorage = { getItem: (k: string) => k === 'ci_avatar_onboarded' ? 'true' : pinned ? '1' : null }
    const self = {}
    const open = vi.fn(() => { throw Error('read denied') })
    vi.stubGlobal('window', { self, top: embedded ? {} : self, location, localStorage, addEventListener: vi.fn() })
    vi.stubGlobal('localStorage', localStorage)
    vi.stubGlobal('indexedDB', { open })
    return open
  }

  it('starts only one read before the app can claim the saved files', async () => {
    vi.resetModules()
    const open = browser('?studio=1&portrait=1')
    const storage = await import('./read')
    expect(open).toHaveBeenCalledWith('ci.studio.local', 1)
    expect((await import('./read')).claimFiles).toBe(storage.claimFiles)
    // A failed read is handled without an unhandled rejection or second read.
    await expect(storage.claimFiles()).resolves.toBeNull()
    expect(storage.claimFiles()).toBeUndefined()
    expect(open).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['?studio=1', true, false],
    ['?studio=1&portrait=1', false, false],
    ['?studio=1&portrait=1', true, true],
    ['?studio=1&portrait=1&walk', true, false]
  ] as const)('leaves IndexedDB closed for %s pinned=%s embedded=%s', async (search, pinned, embedded) => {
    vi.resetModules()
    const open = browser(search, pinned, embedded)
    expect((await import('./read')).claimFiles()).toBeUndefined()
    expect(open).not.toHaveBeenCalled()
  })
})
