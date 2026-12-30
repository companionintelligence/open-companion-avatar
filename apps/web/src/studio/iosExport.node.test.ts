import { afterEach, describe, expect, it, vi } from 'vitest'
import { filesHandler, saveToFiles } from './iosExport'

describe('Studio Save to Files', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('restricts the native handler to the local app origin', () => {
    const handler = { postMessage: vi.fn() }
    vi.stubGlobal('window', { webkit: { messageHandlers: { studioFiles: handler } } })
    for (const url of ['https://localhost/', 'capacitor://other/', 'https://opencompanion.org/']) {
      vi.stubGlobal('location', new URL(url))
      expect(filesHandler()).toBeUndefined()
    }
    vi.stubGlobal('location', new URL('capacitor://localhost/'))
    expect(filesHandler()).toBe(handler)
  })

  it('preserves binary data and waits for each transfer before sending another', async () => {
    const bytes = Uint8Array.from({ length: 400001 }, (_, i) => i % 256)
    const chunks: Buffer[] = []
    let pending = false
    const postMessage = vi.fn(async ({ op, data }: Record<string, string | number>) => {
      expect(pending).toBe(false)
      pending = true
      if (op === 'append') {
        const chunk = Buffer.from(String(data), 'base64')
        expect(chunk.byteLength).toBeLessThanOrEqual(192 * 1024)
        chunks.push(chunk)
      }
      await Promise.resolve()
      pending = false
      return op !== 'save'
    })
    const saved = saveToFiles({ postMessage }, 'portrait-job.zip', new Blob([bytes]))
    await expect(saveToFiles({ postMessage }, 'job.json', new Blob(['{}']))).rejects.toThrow('previous file')
    expect(await saved).toBe(false)
    expect(postMessage).toHaveBeenCalledWith({ op: 'start', name: 'portrait-job.zip', size: bytes.length })
    expect(postMessage.mock.calls.map(([m]) => m.op)).toEqual(['start', 'append', 'append', 'append', 'save'])
    expect(Buffer.concat(chunks).equals(bytes)).toBe(true)
  })

  it('cleans up after failure and allows retry', async () => {
    const postMessage = vi
      .fn()
      .mockResolvedValue(true)
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(Error())
    await expect(saveToFiles({ postMessage }, 'job.json', new Blob(['{}']))).rejects.toThrow('save to Files')
    expect(postMessage).toHaveBeenLastCalledWith({ op: 'cancel' })
    expect(await saveToFiles({ postMessage }, 'job.json', new Blob(['{}']))).toBe(true)
  })
})
