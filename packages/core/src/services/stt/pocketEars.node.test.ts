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
  it('sends immediately when idle and batches only waiting PCM in exact sample order', async () => {
    vi.useFakeTimers()
    let release!: () => void
    const blocked = new Promise<void>(resolve => { release = resolve })
    const blocks: Buffer[] = []
    const ear = createPocketEars(vi.fn(), async ({ op, data }) => {
      if (op === 'feed') {
        blocks.push(Buffer.from(data!, 'base64'))
        if (blocks.length === 2) await blocked
      }
      return { text: 'ok' }
    })
    const expected = Buffer.alloc(43 * 512 * 2)
    const samples = new Float32Array(512)
    ear.begin()
    for (let i = 0; i < 43; i++) {
      for (let j = 0; j < samples.length; j++) {
        const index = i * samples.length + j
        samples[j] = (index - 11000) / 32768
        expected.writeInt16LE(index - 11000, index * 2)
      }
      ear.frame(samples)
      if (i === 3 || i === 7) {
        await vi.advanceTimersByTimeAsync(0)
        expect(blocks).toHaveLength((i + 1) / 4)
      }
    }
    const reply = ear.finish(new AbortController().signal)
    await vi.advanceTimersByTimeAsync(0)
    expect(blocks).toHaveLength(2)
    release()
    expect(await reply).toEqual({ ok: true, text: 'ok' })
    expect(blocks.map(b => b.length)).toEqual([4096, 4096, 16384, 16384, 3072])
    expect(Buffer.concat(blocks).equals(expected)).toBe(true)
    ear.close()
  })
  it('separates pre-roll, first packets and canceled turns even behind a busy worker', async () => {
    const calls: string[] = []
    const sessions = new Set<string>()
    const ear = createPocketEars(vi.fn(), async ({ op, turn, session, data }) => {
      sessions.add(session)
      calls.push(op + turn + (data ? ':' + atob(data).length : ''))
      return {}
    })
    for (let i = 0; i < 2; i++) {
      ear.frame(new Float32Array(512))
      ear.begin()
      for (let j = 0; j < 12; j++) ear.frame(new Float32Array(512))
      if (!i) ear.cancel()
    }
    await ear.finish(new AbortController().signal)
    expect(calls).toEqual([
      'warm0', 'begin1', 'feed1:1024', 'feed1:4096', 'feed1:8192', 'cancel1',
      'begin2', 'feed2:1024', 'feed2:4096', 'feed2:8192', 'finish2'
    ])
    expect(sessions.size).toBe(1)
    ear.close()
  })
  it('counts every queued packet toward 96 and releases its full charge after dispatch', async () => {
    vi.useFakeTimers()
    const failed = vi.fn()
    const ear = createPocketEars(failed, async () => ({}))
    const packet = () => {
      for (let i = 0; i < 4; i++) ear.frame(new Float32Array(512))
    }
    ear.begin()
    for (let i = 0; i < 94; i++) packet() // warm + begin + 94
    expect(failed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 96; i++) packet()
    expect(failed).not.toHaveBeenCalled()
    packet()
    expect(failed).toHaveBeenCalledTimes(1)
    expect((await ear.finish(new AbortController().signal)).ok).toBe(false)
  })
  it('times out a stalled batch after 8 seconds and discards later audio and finish', async () => {
    vi.useFakeTimers()
    const failed = vi.fn()
    const calls: string[] = []
    const ear = createPocketEars(failed, async ({ op, data }) => {
      calls.push(op)
      if (data && atob(data).length === 16384) await new Promise(() => {})
      return { text: 'stale' }
    })
    ear.begin()
    for (let i = 0; i < 24; i++) ear.frame(new Float32Array(512))
    const reply = ear.finish(new AbortController().signal)
    await vi.advanceTimersByTimeAsync(7999)
    expect(failed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await reply).toEqual({ ok: false, text: '' })
    expect(failed).toHaveBeenCalledTimes(1)
    expect(calls).toEqual(['warm', 'begin', 'feed', 'feed', 'close'])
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
