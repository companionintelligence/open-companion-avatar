import { describe, expect, it, vi } from 'vitest'
import { createPocketMicController, type PocketMic } from './pocketMic'

function setup() {
  let send!: Parameters<PocketMic['addListener']>[1]
  const remove = vi.fn()
  const plugin = {
    start: vi.fn(async (_: { session: string }) => ({ ready: true })),
    stop: vi.fn(async (_: { session: string }) => {}),
    addListener: vi.fn<PocketMic['addListener']>((_, f) => { send = f; return { remove } })
  }
  const hooks = {
    listening: vi.fn(), start: vi.fn(), end: vi.fn(), confirmed: vi.fn(),
    misfire: vi.fn(), unavailable: vi.fn()
  }
  const mic = createPocketMicController(plugin, hooks)
  return { plugin, hooks, mic, remove, events: () => send }
}

describe('Pocket microphone ownership', () => {
  it('keeps preload inert, joins requests and filters duplicates, malformed and foreign events', async () => {
    const { plugin, hooks, mic, events } = setup()
    await mic.load()
    expect(plugin.addListener).not.toHaveBeenCalled()
    await Promise.all([mic.start(), mic.start()])
    expect(plugin.start).toHaveBeenCalledOnce()
    const { session } = plugin.start.mock.calls[0][0]
    const send = events()
    send({ session: 'other', turn: 1, type: 'start' })
    send({ session, turn: NaN, type: 'start' })
    send({ session, turn: 1, type: 'end', text: 'early' })
    for (const type of ['start', 'start', 'confirmed', 'confirmed', 'end', 'end'] as const) {
      send({ session, turn: 1, type, text: ' hello ' })
    }
    send({ session, turn: 2, type: 'start' })
    send({ session, turn: 1, type: 'end', text: 'late' })
    send({ session, turn: 2, type: 'misfire' })
    send({ session, turn: 2, type: 'end', text: 'noise' })
    expect(hooks.start).toHaveBeenCalledTimes(2)
    expect(hooks.confirmed).toHaveBeenCalledOnce()
    expect(hooks.end.mock.calls).toEqual([['hello']])
    expect(hooks.misfire).toHaveBeenCalledOnce()
  })

  it('stops during listener registration without opening capture', async () => {
    const { plugin, mic, remove } = setup()
    let attach!: () => void
    plugin.addListener.mockImplementationOnce(() => new Promise(resolve => {
      attach = () => resolve({ remove })
    }))
    const pending = mic.start()
    await mic.release()
    attach()
    await pending
    expect(remove).toHaveBeenCalledOnce()
    expect(plugin.start).not.toHaveBeenCalled()
  })

  it('cancels a pending permission request and ignores late grants and transcripts', async () => {
    const { plugin, hooks, mic, events, remove } = setup()
    let grant!: () => void
    plugin.start.mockImplementationOnce(() => new Promise(resolve => { grant = () => resolve({ ready: true }) }))
    const pending = mic.start()
    await Promise.resolve()
    const first = plugin.start.mock.calls[0][0]
    const old = events()
    old({ ...first, type: 'start', turn: 1 })
    await mic.stop()
    await mic.start()
    old({ ...first, turn: 1, type: 'end', text: 'late' })
    grant()
    await pending
    expect(plugin.stop).toHaveBeenCalledWith(first)
    expect(plugin.start.mock.calls[1][0]).not.toEqual(first)
    expect(remove).toHaveBeenCalledOnce()
    expect(hooks.end).not.toHaveBeenCalled()
    expect(hooks.listening.mock.calls).toEqual([[false], [true]])
  })

  it('disarms on denial and closes the listener on decoder failure', async () => {
    const { plugin, hooks, mic, events, remove } = setup()
    plugin.start.mockRejectedValueOnce({ code: 'PERMISSION_DENIED' })
    await mic.start()
    expect(hooks.unavailable).toHaveBeenCalledWith(expect.objectContaining({ name: 'NotAllowedError' }))
    expect(mic.isWanted()).toBe(false)
    await mic.start()
    const { session } = plugin.start.mock.calls[1][0]
    events()({ session, type: 'error', turn: 0 })
    expect(mic.isWanted()).toBe(false)
    expect(remove).toHaveBeenCalledTimes(2)
    expect(hooks.unavailable).toHaveBeenCalledTimes(2)
  })
})
