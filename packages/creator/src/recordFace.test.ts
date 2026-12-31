import { Matrix4 } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { withPortraitVideo } from '../demo/portraitVideo'
import { capturePerformance, duration } from '../demo/recordFace'

const detect = vi.hoisted(() => vi.fn())
vi.mock('../demo/portraitInput', () => ({
  faceReader: async () => ({ detect }),
  channels: (d: { jawOpen: number }) => ({ jawOpen: d.jawOpen }),
}))

// Model a paused local decoder. Seeks always finish asynchronously and can be
// cancelled before the next frame. All samples come from a linear test signal.
function decoder(seconds: number, missing = (_i: number) => false) {
  const controller = new AbortController()
  const seeks: number[] = []
  const video = new (class extends EventTarget {
    duration = seconds
    videoWidth = 1080
    videoHeight = 1920
    removeAttribute = vi.fn()
    load = vi.fn()
    set src(_url: string) {
      queueMicrotask(() => this.dispatchEvent(new Event('loadeddata')))
    }
    get currentTime() {
      return seeks.at(-1) ?? 0
    }
    set currentTime(time: number) {
      seeks.push(time)
      queueMicrotask(() => this.dispatchEvent(new Event('seeked')))
    }
  })()
  let frame = 0
  detect.mockImplementation(() => {
    if (missing(frame++)) return { faceLandmarks: [] }
    return {
      faceLandmarks: [[]],
      facialTransformationMatrixes: [{ data: new Matrix4().toArray() }],
      faceBlendshapes: [{}],
      jawOpen: video.currentTime / seconds,
    }
  })
  const canvas = { getContext: () => ({ drawImage: vi.fn() }) }
  vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'video' ? video : canvas) })
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const file = new File(['clip'], 'take.MOV', { type: 'video/quicktime' })
  const capture = (input = file) => capturePerformance(input, vi.fn(), controller.signal)
  return { capture, video, seeks, revoke, controller, file }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  detect.mockReset()
})

it('uses the source clock for fractional-length video throughout sampling and playback', async () => {
  const { capture, seeks, revoke, video } = decoder(4.018)
  const take = await capture()
  expect(duration(take)).toBeCloseTo(video.duration, 10)
  expect(take.observed).toBe(96)
  expect(seeks).toHaveLength(95)
  expect(seeks.at(-1)).toBeCloseTo((video.duration * 95) / 96, 10)
  expect(take.samples.at(-1)!.jawOpen).toBeCloseTo(95 / 96, 10)
  expect(video.removeAttribute).toHaveBeenCalledWith('src')
  expect(revoke).toHaveBeenCalledTimes(1)
})

it.each([0, 32, 84])(
  'fills a half-second loss at sample %i without shifting the take',
  async (at) => {
    const { capture } = decoder(4, (i) => i >= at && i < at + 12)
    const take = await capture()
    expect(take.observed).toBe(84)
    expect(take.samples).toHaveLength(96)
    for (const [i, sample] of take.samples.entries()) {
      const source = at === 0 ? Math.max(12, i) : at === 84 ? Math.min(83, i) : i
      expect(sample.jawOpen).toBeCloseTo(source / 96, 10)
    }
  },
)

it('stops on an extended face loss and releases the local decoder', async () => {
  const { capture, revoke, video } = decoder(4, (i) => i >= 6 && i <= 18)
  await expect(capture()).rejects.toThrow(/lost for too long/)
  expect(detect).toHaveBeenCalledTimes(19)
  expect(video.load).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledOnce()
})

it('recognizes local MOV files without a supplied MIME type and rejects audio-only media', async () => {
  const { capture, video } = decoder(0.5)
  expect((await capture(new File(['clip'], 'take.MOV'))).observed).toBe(12)
  video.videoWidth = video.videoHeight = 0
  await expect(capture()).rejects.toThrow(/video track/)
})

it('supports repeated seeks, end inspection and a second pass through the selected frames', async () => {
  const { file, controller, seeks, revoke } = decoder(3.5)
  await withPortraitVideo(file, controller.signal, async (video, seek) => {
    for (const time of [0, 0.5, 0.5, 3.5, 0]) await seek(time)
    expect(seeks).toEqual([0.5, 3.499, 0])
    expect(video.currentTime).toBe(0)
    expect(revoke).not.toHaveBeenCalled()
  })
  expect(revoke).toHaveBeenCalledOnce()
})

it('preserves the reason for cancellation while seeking and releases the decoder', async () => {
  const { file, controller, revoke, video } = decoder(3)
  const abort = new Error('closed preview')
  const task = withPortraitVideo(file, controller.signal, async (_, seek) => {
    const frame = seek(0.1)
    controller.abort(abort)
    await frame
  })
  await expect(task).rejects.toBe(abort)
  expect(video.load).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledOnce()
})

it('refuses long clips, non-video MIME types, groups and repeated short losses', async () => {
  const { capture, video } = decoder(13, (i) => i % 5 === 0)
  await expect(capture()).rejects.toThrow(/0.5–12 seconds/)
  video.duration = 3
  await expect(capture(new File(['text'], 'take.mov', { type: 'text/plain' }))).rejects.toThrow(
    /MP4/,
  )
  expect(detect).not.toHaveBeenCalled()
  detect.mockReturnValueOnce({ faceLandmarks: [[], []] })
  await expect(capture()).rejects.toThrow(/one person/)
  await expect(capture()).rejects.toThrow(/throughout/)
})

it('uses the absolute camera angle for lip motion even when a take starts in profile', async () => {
  const { capture } = decoder(0.5)
  const points = []
  points[61] = { x: 0.4, y: 0.6 }
  points[291] = { x: 0.6, y: 0.6 }
  for (const [upper, lower, x] of [
    [13, 14, 0.5],
    [82, 87, 0.48],
    [312, 317, 0.52],
  ]) {
    points[upper] = { x, y: 0.6 }
    points[lower] = { x, y: 0.615 }
  }
  for (const yaw of [0.8, 0]) {
    detect.mockReturnValueOnce({
      faceLandmarks: [points],
      facialTransformationMatrixes: [{ data: new Matrix4().makeRotationY(yaw).toArray() }],
      faceBlendshapes: [{}],
      jawOpen: 0.01,
    })
  }
  const { samples } = await capture()
  expect(samples[0].yaw).toBeCloseTo(0)
  expect(samples[0].jawOpen).toBe(0.01)
  expect(samples[1].yaw).toBeCloseTo(-0.8)
  expect(samples[1].jawOpen).toBeCloseTo(0.112)
})
