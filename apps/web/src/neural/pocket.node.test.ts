import { describe, expect, it, vi } from 'vitest'
import { LocalChat, type Turn } from './pocket'

function fixture(pause?: Promise<void>) {
  const turns: { prompt: string; history: Turn[]; frame?: ImageBitmap }[] = []
  const end = vi.fn()
  const load = vi.fn(async () => {})
  const client = new LocalChat(
    {
      missing: vi.fn(),
      createAvatar: vi.fn(),
      useAssets: vi.fn(),
      onDevice({ look }) {
        return Object.assign(
          async function* (prompt: string, history: Turn[]) {
            const frame = prompt.includes('joke') ? undefined : await look()
            turns.push({ prompt, history, frame })
            yield 'A'
            if (pause) await pause
            yield frame ? 'photo.' : 'sentence.'
          },
          { ready: async () => ({ able: true, here: true }), load, end }
        )
      }
    },
    'Jane'
  )
  const controller = new AbortController()
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap
  return { client, turns, controller, signal: controller.signal, bitmap, load, end }
}

describe('Pocket Avatar session', () => {
  it('keeps four text replies and isolates the one-frame turn both ways', async () => {
    const { client, turns, signal, bitmap } = fixture()
    for (const word of ['a', 'b', 'c', 'd', 'e']) await client.reply(word, signal)
    expect(await client.reply('What color?', signal, bitmap)).toBe('A photo.')
    expect(turns[5]).toEqual({ prompt: 'Look at this! What color?', history: [], frame: bitmap })
    expect(await client.reply('What did I say?', signal)).toBe('A sentence.')
    expect(turns[6].frame).toBeUndefined()
    expect(turns[6].history.map((t) => t.q)).toEqual(['b', 'c', 'd', 'e'])
  })
  it('streams text fragments but holds photo answers until the frame is verified', async () => {
    const { client, signal, bitmap } = fixture()
    const emit = vi.fn()
    await client.reply('Say something', signal, undefined, emit)
    expect(emit.mock.calls.flat()).toEqual(['A', ' sentence.'])
    emit.mockClear()
    await client.reply('What color?', signal, bitmap, emit)
    await expect(client.reply('Tell a joke', signal, bitmap, emit)).rejects.toThrow('skipped')
    expect(emit).not.toHaveBeenCalled()
  })
  it('refuses to present a text-only reply as camera evidence', async () => {
    const { client, signal, bitmap, turns } = fixture()
    await expect(client.reply('Tell a joke', signal, bitmap)).rejects.toThrow('skipped')
    expect(bitmap.close).toHaveBeenCalledOnce()
    await client.reply('Next', signal)
    expect(turns[1]).toEqual({ prompt: 'Next', history: [], frame: undefined })
  })
  it('disposes a rejected frame and never runs two inferences at once', async () => {
    const { client, signal, bitmap, turns } = fixture()
    const a = client.reply('First', signal)
    await expect(client.reply('Second', signal, bitmap)).rejects.toThrow('progress')
    await a
    expect(turns).toHaveLength(1)
    expect(bitmap.close).toHaveBeenCalledOnce()
  })
  it('waits for an interrupted iterator before accepting a follow-up', async () => {
    let release!: () => void
    const paused = new Promise<void>((resolve) => {
      release = resolve
    })
    const { client, signal, controller, turns } = fixture(paused)
    let started!: () => void
    const streaming = new Promise<void>((resolve) => {
      started = resolve
    })
    const first = client.reply('First', signal, undefined, () => started())
    await streaming
    controller.abort()
    const next = client.reply('Follow up', new AbortController().signal)
    expect(turns).toHaveLength(1)
    release()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    await expect(next).resolves.toBe('A sentence.')
    expect(turns[1]).toEqual({ prompt: 'Follow up', history: [], frame: undefined })
  })
  it('does not start a cancelled load or hand over a cancelled frame', async () => {
    const { client, controller, signal, bitmap, load, turns, end } = fixture()
    const starting = client.load(vi.fn(), signal)
    controller.abort()
    await expect(starting).rejects.toMatchObject({ name: 'AbortError' })
    await expect(client.reply('Cancelled', signal, bitmap)).rejects.toMatchObject({ name: 'AbortError' })
    expect(bitmap.close).toHaveBeenCalledOnce()
    expect(load).not.toHaveBeenCalled()
    expect(turns).toHaveLength(0)
    client.end()
    expect(end).toHaveBeenCalledOnce()
  })
})
