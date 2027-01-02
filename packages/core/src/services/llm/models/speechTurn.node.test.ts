import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadQwen, prepareSpeech, speechModel } from './speechTurn'
import { spokenOpening } from './spokenOpening'

const url = '/api/chat'
const history = [{ role: 'system' as const, content: 'Speak briefly' }]
const ticket = 'c'.repeat(64)
const start = () => prepareSpeech(url, history[0].content)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Hub voice reservations', () => {
  it('has one owner even when two commits race', async () => {
    const send = vi.fn(async () => Response.json({ ticket }))
    vi.stubGlobal('fetch', send)
    const turn = start()
    const claim = () => turn.claim(url, speechModel, history, new AbortController().signal)
    const results = await Promise.all([claim(), claim()])
    expect(results.filter(Boolean)).toHaveLength(1)
    await turn.cancel()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    [409, 'other'],
    [503, 'voice_slot_busy']
  ] as const)('keeps the normal chat fallback on unrelated refusals (%s, %s)', async (status, code) => {
    const send = vi.fn(async () => Response.json({ error: { code } }, { status }))
    vi.stubGlobal('fetch', send)
    const turn = start()
    expect(await turn.claim(url, speechModel, history, new AbortController().signal)).toBeUndefined()
    await turn.cancel()
    expect(send).toHaveBeenCalledOnce()
  })

  it('never blocks a recognized turn on an unresponsive worker and releases the late ticket', async () => {
    vi.useFakeTimers()
    let finish!: () => void
    const send = vi.fn().mockReturnValueOnce(new Promise<Response>(resolve => {
      finish = () => resolve(Response.json({ ticket }))
    })).mockResolvedValue(new Response())
    vi.stubGlobal('fetch', send)
    const turn = start()
    const claim = turn.claim(url, speechModel, history, new AbortController().signal)
    await vi.advanceTimersByTimeAsync(121)
    expect(await claim).toBeUndefined()
    finish()
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledTimes(2)
    expect(JSON.parse(send.mock.calls[1][1].body).voice).toMatchObject({ action: 'cancel', ticket })
  })

  it.each(['aborted', 'expired', 'edited', 'new-server', 'new-model'])('discards a stale %s reservation', async cause => {
    vi.useFakeTimers()
    const send = vi.fn().mockResolvedValueOnce(Response.json({ ticket })).mockResolvedValue(new Response())
    vi.stubGlobal('fetch', send)
    const turn = start()
    const ctl = new AbortController()
    if (cause === 'expired') await vi.advanceTimersByTimeAsync(11001)
    if (cause === 'aborted') ctl.abort()
    expect(await turn.claim(cause === 'new-server' ? 'https://other.example/api/chat' : url,
      cause === 'new-model' ? 'other' : speechModel,
      cause === 'edited' ? [{ role: 'system', content: 'Changed' }] : history, ctl.signal)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1][0]).toBe(url)
    expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({ messages: [], voice: { action: 'cancel', ticket } })
  })

  it('snapshots only wire fields and cancels if the prepared exchange changes', async () => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({ ticket })).mockResolvedValue(new Response())
    vi.stubGlobal('fetch', send)
    const pair = [{ role: 'user' as const, content: 'Name?', private: 'omit' },
      { role: 'assistant' as const, content: 'Sasha' }]
    const turn = prepareSpeech(url, history[0].content, pair)
    expect(JSON.parse(send.mock.calls[0][1].body).messages).toEqual([...history, { role: 'user', content: 'Name?' }, pair[1]])
    pair[1].content = 'Changed'
    expect(await turn.claim(url, speechModel, [...history, ...pair], new AbortController().signal)).toBeUndefined()
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(JSON.parse(send.mock.calls[1][1].body).voice).toMatchObject({ action: 'cancel', ticket })
  })

  it('sends no conversation to Ollama on load and never waits for loading before allowing chat', async () => {
    const send = vi.fn().mockReturnValue(new Promise(() => {}))
    vi.stubGlobal('fetch', send)
    const turn = loadQwen(url)
    const init = send.mock.calls[0][1]
    expect(JSON.parse(init.body)).toEqual({ model: 'qwen4:35b-a3b', messages: [], voice: { action: 'load', session: turn.loadSession } })
    expect(await turn.claim(url, 'qwen4:35b-a3b', history, new AbortController().signal)).toBeUndefined()
    await turn.cancel()
    expect(init.signal.aborted).toBe(true)
  })

  it('speaks complete words early without dropping a word, splitting a decimal or repeating the tail', () => {
    const split = spokenOpening()
    expect(split('It is a', false)).toEqual([])
    const first = split(' fine day', false)
    expect(first).toEqual(['It is a'])
    const rest = [' at 12.', '5 degrees', ' outside'].flatMap(x => split(x, false))
    expect([...first, ...rest, ...split('', true)].join('')).toBe('It is a fine day at 12.5 degrees outside')
    expect(split('', true)).toEqual([])
  })
})
