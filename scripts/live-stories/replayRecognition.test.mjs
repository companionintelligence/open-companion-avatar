import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { replayRecognition } from './replayRecognition.mjs'
import { serialSpeech } from './speechWorkers.mjs'

// Two sounds separated by a 500 ms pause and followed by 80 ms of silence.
function input() {
  const pcm = Buffer.alloc(681 * 32)
  pcm.writeInt16LE(500, 101 * 32)
  pcm.writeInt16LE(-500, 601 * 32)
  return pcm
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('decodes once at release, including the partial last frame and internal pauses', async () => {
  const pcm = input()
  const decode = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 75))
    return { text: 'Show me the room' }
  })
  const pending = replayRecognition(pcm, decode)
  await vi.advanceTimersByTimeAsync(680)
  expect(decode).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(decode).toHaveBeenCalledOnce()
  expect(decode.mock.calls[0][0]).toEqual(pcm)
  await vi.advanceTimersByTimeAsync(75)
  expect((await pending).timing).toEqual({
    firstMs: 101, lastMs: 601, durationMs: 681, releaseMs: 681, readyMs: 756, afterSpeechMs: 155, frameDelayMs: 0
  })
})

it('never submits a discarded clip', async () => {
  const controller = new AbortController()
  const decode = vi.fn()
  const pending = replayRecognition(input(), decode, { signal: controller.signal })
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await vi.advanceTimersByTimeAsync(300)
  controller.abort()
  await vi.advanceTimersByTimeAsync(20)
  await rejected
  expect(decode).not.toHaveBeenCalled()
})

it('withholds partial results and rejects silence and malformed input', async () => {
  const decode = vi.fn(async () => ({ text: 'Show', partial: true }))
  const partial = expect(replayRecognition(input(), decode)).rejects.toThrow('Invalid voice result')
  const silent = expect(replayRecognition(Buffer.alloc(8000), decode)).rejects.toThrow('No audible')
  await vi.advanceTimersByTimeAsync(681)
  await Promise.all([partial, silent])
  await expect(replayRecognition(Buffer.alloc(8001), decode)).rejects.toThrow('PCM16LE')
  expect(decode).toHaveBeenCalledOnce()
})

it('keeps the clip on the primary if it is warm and ready before the deadline', async () => {
  const backup = vi.fn()
  const write = vi.fn()
  const read = vi.fn().mockResolvedValueOnce({ ready: true }).mockResolvedValueOnce({ text: 'Complete' })
  const worker = serialSpeech(read, write)
  await worker.ready
  const pending = replayRecognition(input(), (frames, signal) => worker.call(frames, signal), { backup })
  await vi.advanceTimersByTimeAsync(900)
  expect((await pending).result.text).toBe('Complete')
  expect(write).toHaveBeenCalledOnce()
  expect(backup).not.toHaveBeenCalled()
})

it('uses the ready backup after 100 ms and cancels a primary still loading', async () => {
  let resolve
  const promise = new Promise((ready) => {
    resolve = ready
  })
  const write = vi.fn()
  const worker = serialSpeech(() => promise, write)
  const primary = vi.fn((frames, signal) => worker.call(frames, signal))
  const backup = vi.fn(async () => ({ text: 'Private spare', worker: 'backup' }))
  const pending = replayRecognition(input(), primary, { backup })
  await vi.advanceTimersByTimeAsync(780)
  expect(backup).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect((await pending).result.worker).toBe('backup')
  expect(primary.mock.calls[0][1].aborted).toBe(true)
  resolve({ ready: true })
  await worker.ready
  expect(write).not.toHaveBeenCalled()
})

it.each([10, 110])('aborts during recognition at release + %i ms, even if a decoder stalls', async (delay) => {
  const controller = new AbortController()
  const primary = vi.fn(() => new Promise(() => {}))
  const backup = vi.fn(() => new Promise(() => {}))
  const pending = replayRecognition(input(), primary, { backup, signal: controller.signal })
  const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  await vi.advanceTimersByTimeAsync(681 + delay)
  controller.abort()
  await rejected
  await vi.advanceTimersByTimeAsync(500)
  expect(primary.mock.calls[0][1].aborted).toBe(true)
  if (delay < 100) expect(backup).not.toHaveBeenCalled()
  else expect(backup.mock.calls[0][1].aborted).toBe(true)
})
