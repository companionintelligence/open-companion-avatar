import { describe, expect, it, vi } from 'vitest'
import { nativeSDK, pocketWave, type Exchange } from './pocketNative'
import { PocketModel } from './llmPocket'

describe('Pocket native streaming', () => {
  it('loads the engine once and does not split a multibyte character across phrases', async () => {
    const input = new TextEncoder().encode('Look at the café, just beyond the computer.')
    const wire = [input.slice(0, 16), input.slice(16, 20), input.slice(20)]
    const send = vi.fn<Exchange>(async (req) => {
      if (req.op !== 'next') return {}
      const bytes = wire.shift()!
      return { data: btoa(String.fromCharCode(...bytes)), done: !wire.length }
    })
    const sdk = nativeSDK(send)
    const brain = sdk.onDevice({ role: 'guide' })
    await Promise.all([brain.load(), sdk.onDevice().load()])
    const chunks: string[] = []
    for await (const text of brain('where?', [], new AbortController().signal)) chunks.push(text)
    expect(chunks).toEqual(['Look at the café,', 'just beyond the computer.'])
    brain.reset()
    brain.end()
    expect(send.mock.calls.map(([r]) => r.op)).toEqual(['warm', 'begin', 'next', 'next', 'next', 'reset', 'close'])
    expect(new Set(send.mock.calls.map(([r]) => r.session)).size).toBe(1)
    expect(send.mock.calls[0][0]).toMatchObject({ op: 'warm', system: 'guide' })
    expect(send.mock.calls[1][0]).toMatchObject({ system: 'guide', question: 'where?' })
  })

  it('plays a complete begin reply once without a trailing read', async () => {
    const send = vi.fn<Exchange>(async () => ({ data: btoa('Rome.'), done: true }))
    const brain = nativeSDK(send).onDevice()
    const turn = brain('where?', [], new AbortController().signal)
    expect((await turn.next()).value).toBe('Rome.')
    expect((await turn.next()).done).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toMatchObject({ op: 'begin', first: true })
  })

  it('preserves partial UTF-8 from begin and ignores cancelled first chunks', async () => {
    const send = vi.fn<Exchange>(async (r) => r.op === 'begin'
      ? { data: btoa('caf\xc3') } : { data: btoa('\xa9.'), done: true })
    const brain = nativeSDK(send).onDevice()
    const turn = brain('where?', [], new AbortController().signal)
    expect((await turn.next()).value).toBe('café.')
    expect((await turn.next()).done).toBe(true)
    const stop = new AbortController()
    const pending = brain('where?', [], stop.signal).next()
    stop.abort()
    expect((await pending).done).toBe(true)
    expect(send.mock.calls.map(([r]) => r.op)).toEqual(['begin', 'next', 'begin'])
  })

  it('drops an interrupted fragment and refuses empty progress', async () => {
    const stop = new AbortController()
    const brain = nativeSDK(async (r) => {
      if (r.op !== 'next') return {}
      if (stop.signal.aborted) return { data: '', done: false }
      stop.abort()
      return { data: btoa('late answer'), done: true }
    }).onDevice()
    expect((await brain('old', [], stop.signal).next()).done).toBe(true)
    await expect(brain('new', [], new AbortController().signal).next()).rejects.toThrow('Empty native')
  })

  it('lets an early question wait for the same local warmup and closes on provider change', async () => {
    const events: string[] = []
    const sdk = nativeSDK(async (req) => {
      events.push(req.op)
      return req.op === 'next' ? { done: true, data: btoa('Rome.') } : {}
    })
    const load = vi.fn(async () => sdk)
    const model = new PocketModel(load)
    model.prepare()
    model.prepare()
    const result = await model.answer({
      userMessage: 'The capital of Italy?', messages: [], latestInterrupt: 1, interrupt: 1,
      responseCallback: vi.fn(), updateMessages: vi.fn()
    }, 'June')
    expect(result.fullResponse).toBe('Rome.')
    model.dispose()
    expect(load).toHaveBeenCalledTimes(1)
    expect(events).toEqual(['warm', 'begin', 'next', 'reset', 'close'])
  })
})

it('wraps only complete 16 kHz mono samples for the existing lip-sync queue', async () => {
  const send = vi.fn<Exchange>(async () => ({ data: btoa('abcd') }))
  const buffer = await pocketWave('hello', 'male', send)
  expect(send).toHaveBeenCalledWith({ op: 'speech', session: 'speech', question: 'hello', turn: 1 })
  const view = new DataView(buffer!)
  expect(view.getUint32(24, true)).toBe(16000)
  expect(view.getUint32(40, true)).toBe(4)
  expect(new TextDecoder().decode(buffer!.slice(44))).toBe('abcd')
  expect(await pocketWave('hi', 'female', async () => ({ data: btoa('a') }))).toBeUndefined()
})
