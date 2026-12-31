import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPocketEars, usesPocketEars } from './pocketEars'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('Android Pocket dictation', () => {
  it('pins the local route to Pocket in the Android shell even without a model', () => {
    const shell = { location: { origin: 'https://localhost' }, Capacitor: { getPlatform: () => 'android' } }
    vi.stubGlobal('window', shell)
    expect(usesPocketEars(true)).toBe(true)
    expect(usesPocketEars(false)).toBe(false)
    shell.location.origin = 'https://example.invalid'
    expect(usesPocketEars(true)).toBe(false)
    shell.location.origin = 'https://localhost'
    shell.Capacitor.getPlatform = () => 'ios'
    expect(usesPocketEars(true)).toBe(false)
  })
  it('keeps bounded pre-roll, delivers PCM16 in order, and starts before the endpoint', async () => {
    const received: { op: string; data?: string; turn: number }[] = []
    const ear = createPocketEars(vi.fn(), async packet => {
      received.push(packet)
      return { text: packet.op === 'finish' ? '  Rome  ' : undefined }
    })
    for (let i = 0; i < 14; i++) ear.frame(new Float32Array(512).fill((i + 1) / 32768))
    ear.begin()
    for (let i = 0; i < 4; i++) ear.frame(new Float32Array(512).fill(-1))
    await vi.waitFor(() => expect(received).toHaveLength(4))
    ear.frame(new Float32Array(512).fill(1))
    const result = await ear.finish(new AbortController().signal)
    expect(result).toEqual({ ok: true, text: 'Rome' })
    expect(received.map(p => p.op)).toEqual(['warm', 'begin', 'feed', 'feed', 'feed', 'finish'])
    const blocks = received.filter(p => p.op === 'feed').map(p => Buffer.from(p.data!, 'base64'))
    expect(blocks.map(b => b.length)).toEqual([9216, 4096, 1024])
    expect(blocks.map(b => b.readInt16LE())).toEqual([6, -32768, 32767])
    ear.close()
    expect(received.at(-1)?.op).toBe('close')
  })
  it('rejects a stale result and never sends queued audio after close', async () => {
    let release!: () => void
    const blocked = new Promise<void>(resolve => { release = resolve })
    const ops: string[] = []
    const ear = createPocketEars(vi.fn(), async ({ op }) => {
      ops.push(op)
      if (op === 'warm') await blocked
      return { text: 'old words' }
    })
    ear.begin()
    ear.frame(new Float32Array(512))
    const finished = ear.finish(new AbortController().signal)
    await vi.waitFor(() => expect(ops).toEqual(['warm']))
    ear.close()
    expect((await finished).ok).toBe(false)
    release()
    expect(ops).toEqual(['warm', 'close'])
  })
  it('fails closed when native recognition is missing, keeping recorded audio private', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://localhost' }, Capacitor: {
      getPlatform: () => 'android', Plugins: {}
    } })
    expect(usesPocketEars(true)).toBe(true)
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    const failed = vi.fn()
    const ear = createPocketEars(failed)
    ear.begin()
    ear.frame(new Float32Array(512))
    expect((await ear.finish(new AbortController().signal)).ok).toBe(false)
    expect(failed).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
  })
  it('discards a misfire, then starts a new turn and honors Stop during finalization', async () => {
    const ops: string[] = []
    const abort = new AbortController()
    const ear = createPocketEars(vi.fn(), async ({ op, turn }) => {
      ops.push(op + turn)
      if (op === 'finish') abort.abort()
      return { text: 'old words' }
    })
    ear.begin()
    ear.cancel()
    ear.begin()
    expect((await ear.finish(abort.signal)).ok).toBe(false)
    expect(ops).toEqual(['warm0', 'begin1', 'cancel1', 'begin2', 'finish2'])
    ear.close()
  })
})

it('fails closed if a native worker never responds', async () => {
  vi.useFakeTimers()
  const failed = vi.fn()
  const ear = createPocketEars(failed, async () => new Promise(() => {}))
  ear.begin()
  const text = ear.finish(new AbortController().signal)
  await vi.advanceTimersByTimeAsync(20001)
  expect((await text).ok).toBe(false)
  expect(failed).toHaveBeenCalledTimes(1)
})

it('feeds a final buffer locally only if the detector did not deliver a stream', async () => {
  const lengths: number[] = []
  const ear = createPocketEars(vi.fn(), async ({ data }) => {
    if (data) lengths.push(atob(data).length)
    return { text: 'Rome' }
  })
  const signal = new AbortController().signal
  const end = new Float32Array(16384).buffer
  ear.begin()
  expect((await ear.finish(signal, end)).text).toBe('Rome')
  expect(lengths).toEqual([32000, 768])
  ear.begin()
  ear.frame(new Float32Array(512))
  expect((await ear.finish(signal, end)).text).toBe('Rome')
  expect(lengths).toEqual([32000, 768, 1024])
  ear.close()
})
