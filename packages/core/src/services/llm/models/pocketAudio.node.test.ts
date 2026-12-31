import { describe, expect, it, vi } from 'vitest'
import { convertPocketAudio } from './pocketAudio'
import { createAudioConverter } from './pocketAudioClient'

function setup() {
  const create = vi.fn(() => ({ terminate: vi.fn(), postMessage: vi.fn() } as unknown as Worker))
  const client = createAudioConverter(create)
  const get = () => create.mock.results.at(-1)!.value as Worker
  const deliver = (id: number, wave?: ArrayBuffer) => {
    const data = { id, wave }
    get().onmessage?.({ data } as MessageEvent)
  }
  return { client, create, get, deliver }
}

describe('local synthesizer post-processing', () => {
  it('reuses its worker and matches each WAV to the right phrase', async () => {
    const { client, create, deliver, get } = setup()
    const first = client.convert('AAABAA==')
    const last = client.convert('AAACAA==')
    expect(get().postMessage).toHaveBeenCalledWith({ id: 2, encoded: 'AAACAA==' })
    const short = new ArrayBuffer(44)
    deliver(2, short)
    deliver(1)
    expect(await first).toBeUndefined()
    expect(await last).toBe(short)
    expect(create).toHaveBeenCalledOnce()
    client.close()
  })

  it('retires a failed worker without accepting stale results', async () => {
    const { client, create, deliver, get } = setup()
    const prior = client.convert('AQACAA==')
    const old = get()
    old.onmessageerror?.({} as MessageEvent)
    expect(await prior).toBeUndefined()
    expect(old.terminate).toHaveBeenCalledOnce()
    const fresh = client.convert('AQACAA==')
    old.onmessage?.({ data: { id: 2, wave: new ArrayBuffer(200) } } as MessageEvent)
    deliver(2, new ArrayBuffer(123))
    expect((await fresh)?.byteLength).toBe(123)
    expect(create).toHaveBeenCalledTimes(2)
    const third = client.convert('AQACAA==')
    client.close()
    expect(await third).toBeUndefined()
  })

  it('does not strand the playback queue after a worker stalls', async () => {
    vi.useFakeTimers()
    try {
      const { client, get } = setup()
      const pending = client.convert('AQACAA==')
      vi.advanceTimersByTime(10001)
      expect(await pending).toBeUndefined()
      expect(get().terminate).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })

  it('discards invalid input and preserves 16 kHz speech at the selected base tempo', () => {
    expect(convertPocketAudio(btoa('a'))).toBeUndefined()
    expect(convertPocketAudio(btoa('\0\0'))).toBeUndefined()
    expect(convertPocketAudio('a'.repeat(2560001))).toBeUndefined()
    const audio = convertPocketAudio(btoa('\0@'.repeat(16000)))
    const view = new DataView(audio!)
    expect(view.getUint32(24, true)).toBe(16000)
    expect(view.getUint32(40, true)).toBe(Math.round(16000 / 1.2) * 2)
  })
})
