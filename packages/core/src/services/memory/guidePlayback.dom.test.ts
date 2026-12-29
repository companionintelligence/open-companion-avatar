import { afterEach, expect, it, vi } from 'vitest'
import { getAudioGraph, type SharedAudioGraph } from '../tts/audioGraph'
import { createTTSWorker } from '../tts/ttsService'
import { playGuideReply, speechLines, type GuideAudio } from './guidePlayback'

vi.mock('../tts/ttsService', () => ({ createTTSWorker: vi.fn() }))
vi.mock('../tts/audioGraph', () => ({ getAudioGraph: vi.fn() }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('preserves measurement precision and shortens long paragraphs for device engines', () => {
  const lines = speechLines('The gap is 1.20 m or 120 cm. '.repeat(14))
  expect(lines.length).toBeGreaterThan(1)
  expect(lines.every((line) => line.length <= 158)).toBe(true)
  expect(lines.join(' ')).toBe('The gap is 1.20 meters or 120 centimeters. '.repeat(14).trim())
})

const reply = { guide: 'iris', answer: 'Here is your reply.' } as const

it('stops a silent device that never reports playback, without opening the worker', async () => {
  vi.useFakeTimers()
  const cancel = vi.fn()
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ name: 'Hazel', lang: 'en-GB', localService: true }],
    speak: vi.fn(),
    cancel
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  const frame = vi.fn()
  const task = playGuideReply(reply, false, { signal: new AbortController().signal, frame, progress: vi.fn() })
  const check = expect(task).rejects.toThrow('Device playback failed')
  await vi.advanceTimersByTimeAsync(5001)
  await check
  expect(frame.mock.calls.flat().filter(Boolean)).toEqual([])
  expect(cancel).toHaveBeenCalledOnce()
  expect(createTTSWorker).not.toHaveBeenCalled()
})

it('uses the actual playback clock and PCM energy, stopping the source and worker together', async () => {
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('AudioContext', class {})
  const worker = { terminate: vi.fn(), postMessage: vi.fn(), onmessage: vi.fn() }
  vi.mocked(createTTSWorker).mockReturnValue(worker as unknown as Worker)
  const pcm = new Float32Array(2048)
  pcm.fill(0.2, 0, 512)
  const source = { playbackRate: { value: 1 }, start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: vi.fn() }
  const context = {
    state: 'running',
    currentTime: 4,
    createBufferSource: () => source,
    decodeAudioData: async () => ({ duration: 2, sampleRate: 1024, getChannelData: () => pcm })
  }
  vi.mocked(getAudioGraph).mockReturnValue({ context } as unknown as SharedAudioGraph)
  const job = new AbortController()
  const frame = vi.fn<(audio?: GuideAudio) => void>()
  const task = playGuideReply(reply, true, { signal: job.signal, frame, progress: vi.fn() })
  await vi.waitFor(() =>
    expect(worker.postMessage).toHaveBeenCalledWith({ id: 0, voice: 'en_GB-alba-medium', text: reply.answer })
  )
  expect(frame).not.toHaveBeenCalled()
  worker.onmessage({ data: { id: 0, audio: new ArrayBuffer(20) } })
  await vi.waitFor(() => expect(source.start).toHaveBeenCalledOnce())
  const first = frame.mock.calls[0][0]!
  expect(first.duration).toBeCloseTo(2 / 1.04)
  expect(first.energy?.()).toBe(1)
  context.currentTime = 5
  expect(first.position?.()).toBe(1)
  expect(first.energy?.()).toBe(0)
  job.abort()
  await expect(task).rejects.toThrow('Audio interrupted')
  expect(source.stop).toHaveBeenCalledOnce()
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(frame.mock.calls.at(-1)?.[0]).toBeUndefined()
})
