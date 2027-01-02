import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Downloads, answerDownload, createDownloads, retryDownload, type Manifest } from './downloads'
import type { FileStore } from './fileStore'

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('base64')
const person = new Uint8Array([1, 2, 3, 4])
const voice = [new Uint8Array(12_000_000).fill(7), new Uint8Array(12_000_000).fill(8)]
const manifest: Manifest = {
  origin: 'https://site.test',
  groups: { avatar: { label: 'this avatar' }, voice: { label: 'the voices', together: true, recurring: true } },
  files: {
    '/assets/a.glb': [sha(person), 4, 'avatar'],
    '/assets/v0.bin': [sha(voice[0]), voice[0].length, 'voice'],
    '/assets/v1.bin': [sha(voice[1]), voice[1].length, 'voice']
  }
}
const bodies: Record<string, Uint8Array> = { '/assets/a.glb': person, '/assets/v0.bin': voice[0], '/assets/v1.bin': voice[1] }

function memory() {
  const kept = new Map<string, ArrayBuffer>()
  const store: FileStore = {
    get: async (key) => kept.get(key),
    has: async (key) => kept.has(key),
    put: async (key, bytes) => void kept.set(key, bytes),
    keep: async (keys) => [...kept.keys()].forEach((key) => keys.includes(key) || kept.delete(key))
  }
  return { kept, store }
}
const site = () =>
  vi.fn<typeof fetch>(async (input) => {
    const body = bodies[new URL(String(input), 'https://site.test').pathname]
    return body ? new Response(body.slice()) : new Response('no', { status: 404 })
  })
const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 })

beforeEach(() => {
  Downloads.set({ active: [] })
  vi.stubGlobal('location', new URL('capacitor://localhost/index.html'))
  vi.stubGlobal('navigator', { onLine: true })
})
afterEach(() => vi.unstubAllGlobals())

describe('files a phone app leaves on the website', () => {
  it('fetches one from the website once, without saying who asks, and keeps it', async () => {
    const request = site()
    const { store, kept } = memory()
    const get = createDownloads(manifest, request, store).fetch
    const [first, second] = await Promise.all([get('/assets/a.glb'), get(new Request('http://localhost/other').url)])
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(person)
    expect(first.headers.get('content-type')).toBe('model/gltf-binary')
    expect(second.status).toBe(404)
    expect(request.mock.calls.find(([url]) => url === 'https://site.test/assets/a.glb')?.[1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    })
    expect(kept.size).toBe(1)
    request.mockClear()
    // Another start of the app
    await createDownloads(manifest, request, store).fetch('/assets/a.glb')
    expect(request).not.toHaveBeenCalled()
    expect(Downloads.get().active).toEqual([])
  })

  it('leaves every other request as it was', async () => {
    const request = site()
    const get = createDownloads(manifest, request, memory().store).fetch
    const init = { method: 'POST' }
    await get('/assets/a.glb', init)
    await get('https://elsewhere.test/assets/a.glb')
    await get('blob:capacitor://localhost/assets/a.glb').catch(() => {})
    expect(request.mock.calls.slice(0, 2)).toEqual([['/assets/a.glb', init], ['https://elsewhere.test/assets/a.glb', undefined]])
    expect(request.mock.calls.some(([url]) => String(url).startsWith('https://site.test'))).toBe(false)
  })

  it('does not take a file that is not the one of this version', async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([9, 9, 9, 9])))
    const { store, kept } = memory()
    const result = createDownloads(manifest, request, store).fetch('/assets/a.glb')
    const failed = expect(result).rejects.toThrow('Not the file of this version')
    await until(() => expect(Downloads.get().trouble).toEqual({ label: 'this avatar', offline: false }))
    retryDownload(false)
    await failed
    expect(request).toHaveBeenCalledTimes(3)
    expect(kept.size).toBe(0)
  })

  it('says so offline, and goes on from there once there is a connection', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const online = site()
    const request = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('offline')).mockImplementation(online)
    const result = createDownloads(manifest, request, memory().store).fetch('/assets/a.glb')
    await until(() => expect(Downloads.get().trouble).toEqual({ label: 'this avatar', offline: true }))
    retryDownload(true)
    expect((await result).ok).toBe(true)
    expect(Downloads.get().trouble).toBeUndefined()
  })

  it('asks once about a model in parts, for all of it, and not again for a while after no', async () => {
    const request = site()
    const files = createDownloads(manifest, request, memory().store)
    const both = Promise.allSettled([files.fetch('/assets/v0.bin'), files.fetch('/assets/v1.bin')])
    await until(() => expect(Downloads.get().question).toEqual({ label: 'the voices', bytes: 24_000_000 }))
    answerDownload(false)
    expect((await both).map(({ status }) => status)).toEqual(['rejected', 'rejected'])
    await expect(files.fetch('/assets/v0.bin')).rejects.toThrow('Not downloaded')
    expect(Downloads.get().question).toBeUndefined()
    expect(request).not.toHaveBeenCalled()
  })

  it('downloads after yes, and does not ask on Wi-Fi', async () => {
    const files = createDownloads(manifest, site(), memory().store)
    const both = Promise.all([files.fetch('/assets/v0.bin'), files.fetch('/assets/v1.bin')])
    await until(() => expect(Downloads.get().question).toBeDefined())
    answerDownload(true)
    expect((await both).every(({ ok }) => ok)).toBe(true)
    vi.stubGlobal('navigator', { onLine: true, connection: { type: 'wifi' } })
    expect((await createDownloads(manifest, site(), memory().store).fetch('/assets/v0.bin')).ok).toBe(true)
  })

  it('is one question when all the parts of a model fail', async () => {
    vi.stubGlobal('navigator', { onLine: false, connection: { type: 'wifi' } })
    const request = vi.fn<typeof fetch>(async () => Promise.reject(new TypeError('offline')))
    const files = createDownloads(manifest, request, memory().store)
    const both = Promise.allSettled([files.fetch('/assets/v0.bin'), files.fetch('/assets/v1.bin')])
    await until(() => expect(Downloads.get().trouble).toBeDefined())
    await until(() => expect(request).toHaveBeenCalledTimes(2))
    retryDownload(false)
    await both
    expect(Downloads.get().trouble).toBeUndefined()
  })

  it('lets one reader go without stopping the download', async () => {
    const files = createDownloads(manifest, site(), memory().store)
    const reader = new AbortController()
    const left = files.fetch('/assets/a.glb', { signal: reader.signal })
    const stays = files.fetch('/assets/a.glb')
    reader.abort()
    await expect(left).rejects.toThrow()
    expect((await stays).ok).toBe(true)
  })

  it('forgets the files of an earlier version', async () => {
    const { store, kept } = memory()
    kept.set('old', new ArrayBuffer(1)).set(sha(person), new ArrayBuffer(4))
    createDownloads(manifest, site(), store)
    await until(() => expect([...kept.keys()]).toEqual([sha(person)]))
  })
})
