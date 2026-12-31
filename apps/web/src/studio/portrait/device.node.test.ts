import { afterEach, describe, expect, it, vi } from 'vitest'
import { directPortrait, hasPortrait, pinPortrait, validateSelection } from './device'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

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

describe('recovering a pin after WebView exits before flushing localStorage', () => {
  const marker = 'ci.studio.portrait.pinned.v1'
  const onboarding = 'ci_avatar_onboarded'
  function profile() {
    vi.resetModules()
    const hints = new Map([[onboarding, 'true']])
    const localStorage = {
      getItem: (k: string) => hints.get(k) ?? null,
      setItem: (k: string, v: string) => hints.set(k, v),
      removeItem: (k: string) => hints.delete(k)
    }
    const location = { pathname: '/', search: '?studio=1&portrait=1' }
    const self = {}
    const events = new EventTarget()
    vi.stubGlobal('window', { self, top: self, location, localStorage, addEventListener: events.addEventListener.bind(events) })
    vi.stubGlobal('localStorage', localStorage)
    const stored = new Map<string, unknown>()
    const get = vi.fn((k: string) => ({ result: stored.get(k) }))
    const put = vi.fn((value: unknown, k: string) => stored.set(k, value))
    const remove = vi.fn((k: string) => stored.delete(k))
    const abort = vi.fn()
    const transaction = vi.fn(() => {
      const tx = { objectStore: () => ({ get, put, delete: remove }), abort, oncomplete: () => {} }
      queueMicrotask(() => tx.oncomplete())
      return tx
    })
    const databases = vi.fn(async () => [{ name: 'ci.studio.local' }])
    const open = vi.fn(() => {
      const req = { result: { transaction, close: vi.fn() }, onsuccess: () => {} }
      queueMicrotask(() => req.onsuccess())
      return req
    })
    vi.stubGlobal('indexedDB', { open, databases })
    return { hints, location, stored, databases, open, transaction, get, put, abort, events }
  }

  it('commits permission with the pack and recovers before requesting any files', async () => {
    const { hints, transaction, get, stored } = profile()
    await pinPortrait([new File(['head'], 'head.glb')])
    expect(transaction).toHaveBeenCalledExactlyOnceWith('portraits', 'readwrite', { durability: 'strict' })
    expect(stored.get(marker)).toBe(true)
    hints.delete(marker)
    const storage = await import('./read')
    await storage.recoveringShortcut
    expect(storage.restoreAtLaunch).toBe(true)
    expect(get.mock.calls).toEqual([[marker], ['june']])
    expect(await storage.claimFiles()).toBe(stored.get('june'))
    expect(storage.hasPortrait()).toBe(true)

    await storage.forgetPortrait()
    expect(stored.size).toBe(0)
    expect(storage.hasPortrait()).toBe(false)
    get.mockClear()
    vi.resetModules()
    const after = await import('./read')
    await after.recoveringShortcut
    expect(get.mock.calls).toEqual([[marker]])
    expect(after.claimFiles()).toBeUndefined()
  })

  it('aborts the transaction and rolls back the hint if queuing the file write throws', async () => {
    const { put, abort } = profile()
    put.mockImplementationOnce(() => new Map()).mockImplementationOnce(() => { throw Error('quota') })
    await expect(pinPortrait([new File(['head'], 'head.glb')])).rejects.toThrow('quota')
    expect(abort).toHaveBeenCalledOnce()
    expect(hasPortrait()).toBe(false)
  })

  it('cannot infer permission from a stored file alone', async () => {
    const { stored, get } = profile()
    stored.set('june', [new File(['head'], 'head.glb')])
    const storage = await import('./read')
    await storage.recoveringShortcut
    expect(get.mock.calls).toEqual([[marker]])
    expect(storage.restoreAtLaunch).toBe(false)
    expect(storage.claimFiles()).toBeUndefined()
  })

  it('does not create storage on a new profile', async () => {
    const { open, databases } = profile()
    databases.mockResolvedValue([])
    await (await import('./read')).recoveringShortcut
    expect(open).not.toHaveBeenCalled()
  })

  it('keeps the database closed when onboarding was cleared', async () => {
    const { hints, databases, stored } = profile()
    hints.delete(onboarding)
    stored.set(marker, true)
    await (await import('./read')).recoveringShortcut
    expect(databases).not.toHaveBeenCalled()
  })

  it('returns to the ordinary page after a stalled database listing and ignores its late result', async () => {
    vi.useFakeTimers()
    const { databases, open } = profile()
    let resume!: () => void
    databases.mockReturnValue(new Promise(resolve => { resume = () => resolve([{ name: 'ci.studio.local' }]) }))
    const storage = await import('./read')
    await vi.advanceTimersByTimeAsync(500)
    await storage.recoveringShortcut
    expect(storage.restoreAtLaunch).toBe(false)
    resume()
    await Promise.resolve()
    expect(open).not.toHaveBeenCalled()
  })

  it.each([true, false])('discards a late database open on pagehide with hint=%s', async pinned => {
    const { open, transaction, hints, events } = profile()
    if (pinned) hints.set(marker, '1')
    const close = vi.fn()
    const request = { result: { transaction, close }, onsuccess: () => {} }
    open.mockReturnValue(request)
    const storage = await import('./read')
    expect(open).toHaveBeenCalledOnce()
    events.dispatchEvent(new Event('pagehide'))
    await storage.recoveringShortcut
    request.onsuccess()
    expect(close).toHaveBeenCalledOnce()
    expect(transaction).not.toHaveBeenCalled()
    expect(storage.claimFiles()).toBeUndefined()
    expect(storage.hasPortrait()).toBe(pinned)
  })

  it('offers deletion in Foundry without attaching a portrait outside the saved link', async () => {
    const { location, get, stored } = profile()
    location.search = '?studio=1'
    stored.set(marker, true)
    const storage = await import('./read')
    expect(storage.recoveringShortcut).toBeUndefined()
    expect(await storage.storedPermission()).toBe(true)
    expect(get.mock.calls).toEqual([[marker]])
    expect(storage.claimFiles()).toBeUndefined()
    await storage.forgetPortrait()
    expect(await storage.storedPermission()).toBe(false)
  })

  it('clears a stale hint when the deletion committed just before a force stop', async () => {
    const { hints } = profile()
    hints.set(marker, '1')
    const storage = await import('./read')
    await storage.claimFiles()
    expect(storage.hasPortrait()).toBe(false)
  })
})
