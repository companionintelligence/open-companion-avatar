import { afterEach, expect, test, vi } from 'vitest'
import { cueSpeech } from './hostPlayback'
import { makeMara } from './hostMara'

const createAvatar = vi.hoisted(() => vi.fn())
vi.mock('../neural/pocket', () => ({ pocketSDK: async () => ({ createAvatar }) }))

function sentence(samples = new Float32Array(24000)) {
  return {
    sampleRate: 24000,
    numberOfChannels: 1,
    length: samples.length,
    duration: samples.length / 24000,
    getChannelData: () => samples,
  } as unknown as AudioBuffer
}

async function fixture(externalVoice = true) {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  const face = {
    appear: vi.fn(),
    change: vi.fn(),
    follow: vi.fn(),
    followed: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn(),
    stats: { cost: 100 },
  }
  createAvatar.mockResolvedValueOnce(face)
  const mara = await makeMara({} as HTMLElement, externalVoice)
  return { face, mara, voice: vi.fn(), controller: new AbortController() }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('Mara plans the next phrase before the running 24 kHz timeline ends', async () => {
  const { face, mara, voice, controller } = await fixture()
  const first = sentence()
  const second = sentence()
  const playing = mara.speak('Good morning.', voice, controller.signal, first)
  await vi.advanceTimersByTimeAsync(250)
  await playing
  expect(voice).toHaveBeenCalledWith(first, expect.any(Number))
  const next = mara.speak('How are you?', voice, controller.signal, second)
  await vi.advanceTimersByTimeAsync(350)
  expect(face.follow).toHaveBeenCalledTimes(2)
  expect(face.follow.mock.calls[0][0]).toBe(first.getChannelData(0))
  expect(face.follow.mock.calls[1][0]).toBe(second.getChannelData(0))
  expect(face.follow.mock.calls[1][1] - face.follow.mock.calls[0][1]).toBeCloseTo(1000)
  expect(voice).toHaveBeenCalledOnce()
  expect(face.followed).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(480)
  // The second packet is available to the phone before the first ends.
  expect(voice).toHaveBeenLastCalledWith(second, expect.any(Number))
  expect(voice.mock.calls[1][1] - performance.now()).toBeCloseTo(155, 0)
  await vi.advanceTimersByTimeAsync(170)
  await next
  await vi.advanceTimersByTimeAsync(1000)
  expect(face.followed).toHaveBeenCalledOnce()
  mara.close()
})

test('an interrupted phrase cannot emit stale speech or delay the replacement', async () => {
  const { face, mara, voice, controller } = await fixture()
  const intro = mara.speak('First.', voice, controller.signal, sentence())
  await vi.advanceTimersByTimeAsync(250)
  await intro
  const pending = mara.speak('Stop!', voice, controller.signal, sentence())
  await vi.advanceTimersByTimeAsync(30)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(face.stop).toHaveBeenCalledOnce()
  const fresh = mara.speak('Restart.', voice, new AbortController().signal, sentence())
  await vi.advanceTimersByTimeAsync(250)
  await fresh
  expect(voice).toHaveBeenCalledTimes(2)
  mara.close()
  await vi.advanceTimersByTimeAsync(2000)
  expect(face.followed).not.toHaveBeenCalled()
  expect(face.destroy).toHaveBeenCalledOnce()
})

test('Mara rejects missing or non-mono host PCM before animation', async () => {
  const { face, mara, voice, controller } = await fixture()
  await expect(mara.speak('Missing.', voice, controller.signal)).rejects.toThrow()
  const bad = Object.assign(sentence(), { numberOfChannels: 2 })
  await expect(mara.speak('Invalid.', voice, controller.signal, bad)).rejects.toThrow()
  expect(face.follow).not.toHaveBeenCalled()
  expect(voice).not.toHaveBeenCalled()
  mara.close()
})

test('the local warm-up stays private and trimming preserves quiet trailing consonants', async () => {
  const audio = new Float32Array(12000)
  audio.fill(0.02, 0, audio.length - 3600)
  vi.stubGlobal('location', { origin: 'http://127.0.0.1' })
  const voiceJobs: number[] = []
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (msg: { data: unknown }) => void
      postMessage({ voice, job }: { voice?: string; job?: number }) {
        if (job === undefined) return this.onmessage?.({ data: { voice } })
        voiceJobs.push(job)
        this.onmessage?.({ data: { sound: audio, job } })
        this.onmessage?.({ data: { end: true, job } })
      }
      terminate() {}
    }
  )
  vi.stubGlobal(
    'AudioBuffer',
    class {
      constructor({ length }: { length: number }) {
        return sentence(new Float32Array(length))
      }
    }
  )
  const { face, mara, voice, controller } = await fixture(false)
  expect(face.follow).not.toHaveBeenCalled()
  const a = mara.speak('Hi.', voice, controller.signal)
  await vi.advanceTimersByTimeAsync(700)
  await a
  expect(voice.mock.calls[0][0].length).toBe(9600)
  audio[audio.length - 1] = 0.0002
  const b = mara.speak('Thanks!', voice, controller.signal)
  await vi.advanceTimersByTimeAsync(700)
  await b
  expect(voice.mock.calls[1][0].length).toBe(12000)
  expect(voiceJobs).toEqual([0, 1, 2])
  mara.close()
})

test('Mara gives Pocket enough notice to animate the final three withheld frames', async () => {
  const { face, mara, voice, controller } = await fixture()
  const playing = mara.speak('Five.', voice, controller.signal, sentence())
  await vi.advanceTimersByTimeAsync(250)
  await playing
  // With a 100 ms plan, Pocket can schedule from ~200 ms ahead, rounded
  // up by up to 40 ms. The unsent tail starts 120 ms before the end.
  await vi.advanceTimersByTimeAsync(615)
  expect(face.followed).toHaveBeenCalledOnce()
  mara.close()
})

test('standby pauses Pocket planning and resumes the same face before a reply', async () => {
  const { face, mara, voice, controller } = await fixture()
  await mara.appear(false)
  await vi.advanceTimersByTimeAsync(10000)
  await mara.appear(true)
  expect(face.appear.mock.calls).toEqual([
    [false, 1],
    [true, 1],
  ])
  expect(face.stop).not.toHaveBeenCalled()
  const playing = mara.speak('Hello.', voice, controller.signal, sentence())
  await vi.advanceTimersByTimeAsync(250)
  await playing
  expect(voice).toHaveBeenCalledOnce()
  mara.close()
})

test('only the public Mara JPEG primes local guest fitting, with no persistence key', async () => {
  vi.stubGlobal('window', globalThis)
  const face = { appear: vi.fn(), change: vi.fn(), destroy: vi.fn() }
  createAvatar.mockResolvedValueOnce(face)
  const jpeg = new Blob(['stock'], { type: 'image/jpeg' })
  const fetch = vi.fn(async () => new Response(jpeg))
  vi.stubGlobal('fetch', fetch)
  const mara = await makeMara({} as HTMLElement, true, undefined, true)
  expect(fetch).toHaveBeenCalledWith('/pocket/files/people/mara-big.jpg')
  const initial = createAvatar.mock.calls.at(-1)![1]
  expect(await initial.photo.text()).toBe('stock')
  expect(initial.keep).toBeUndefined()
  await mara.appear(false)
  await mara.change('/9j/2Q==')
  expect(face.change).toHaveBeenCalledOnce()
  mara.close()
})

test('a guest claims a hidden unused Pocket engine once and only sends pixels to change()', async () => {
  const { face, mara } = await fixture()
  await expect(mara.change('/9j/2Q==')).rejects.toThrow()
  await mara.appear(false)
  await mara.change('/9j/2Q==')
  expect(face.change).toHaveBeenCalledOnce()
  const [{ photo }] = face.change.mock.calls[0]
  expect(face.change.mock.calls[0][0]).toEqual({ photo })
  expect(photo.type).toBe('image/jpeg')
  expect(new Uint8Array(await photo.arrayBuffer())).toEqual(new Uint8Array([255, 216, 255, 217]))
  await expect(mara.change('/9j/2Q==')).rejects.toThrow()
  await mara.appear(true)
  expect(face.appear.mock.calls).toEqual([
    [false, 1],
    [true, 1],
  ])
  mara.close()
})

test('an unsuccessful guest change cannot be reused by another caller', async () => {
  const { face, mara } = await fixture()
  face.change.mockRejectedValueOnce(Error('No face'))
  await mara.appear(false)
  await expect(mara.change('/9j/2Q==')).rejects.toThrow('No face')
  await expect(mara.change('/9j/2Q==')).rejects.toThrow()
  expect(face.change).toHaveBeenCalledOnce()
  mara.close()
})

test('only an opted-in guest exports a bounded memory fit and a fresh guest accepts it as a Blob', async () => {
  const { face, mara } = await fixture()
  const deliver = vi.fn()
  vi.stubGlobal('deliverFit', deliver)
  await mara.appear(false)
  await mara.change('/9j/2Q==', { learn: true })
  const [request] = face.change.mock.calls[0]
  expect(request.keep).toBeUndefined()
  request.learnt(new Blob(['fitted']))
  await vi.advanceTimersByTimeAsync(1)
  expect(deliver).toHaveBeenCalledWith(btoa('fitted'))
  mara.close()
  createAvatar.mockResolvedValueOnce(face)
  const next = await makeMara({} as HTMLElement, true, '/9j/2Q==', false, { made: btoa('fitted') })
  const options = createAvatar.mock.calls.at(-1)![1]
  expect(await options.made.text()).toBe('fitted')
  expect(options.learnt).toBeUndefined()
  expect(options.keep).toBeUndefined()
  next.close()
})

test('a warmed opening can use part of the phone queue without advancing the portrait clock', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  const send = vi.fn()
  const start = performance.now() + 100
  const cue = cueSpeech(start, false, new AbortController().signal, send, true)
  await vi.advanceTimersByTimeAsync(81)
  expect(send).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(send).toHaveBeenCalledWith(start)
  await expect(cue).resolves.toBe(start)
})
