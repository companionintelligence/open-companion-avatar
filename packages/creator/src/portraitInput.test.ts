import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFace, readFaceFrame, posePenalty } from '../demo/portraitInput'

const detect = vi.hoisted(() =>
  vi.fn(() => ({
    faceLandmarks: [
      Array.from({ length: 478 }, (_, i) => ({
        x: i % 2 ? 0.3 : 0.7,
        y: i % 2 ? 0.25 : 0.75,
      })),
    ],
    faceBlendshapes: [],
  })),
)
vi.mock('../demo/photographs', () => ({
  installed: () => true,
  detect: async () => ({ detect }),
}))

function setup(width: number, height: number, complete = true) {
  class LocalImage {
    naturalWidth = width
    naturalHeight = height
    onload?: () => void
    onerror?: () => void
    set src(_url: string) {
      if (complete) queueMicrotask(() => (width ? this.onload?.() : this.onerror?.()))
    }
    removeAttribute() {}
  }
  vi.stubGlobal('Image', LocalImage)
  const drawImage = vi.fn()
  const getContext = () => ({
    drawImage,
    fillRect() {},
    getImageData() {
      return {}
    },
  })
  vi.stubGlobal('document', { createElement: () => ({ getContext }) })
  return { drawImage, revoke: vi.spyOn(URL, 'revokeObjectURL') }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  detect.mockClear()
})

describe('local portrait sources', () => {
  it('prefers relaxed lips and open eyes without rejecting consistently high pucker scores', () => {
    expect(posePenalty({})).toBe(0)
    expect(posePenalty({ jawOpen: 0.8 })).toBe(0.8)
    for (const key of [
      'mouthFunnel',
      'mouthPucker',
      'mouthRollLower',
      'mouthStretchLeft',
      'eyeBlinkRight',
    ]) {
      const p = posePenalty({ [key]: 1 })
      expect(p).toBeGreaterThan(posePenalty({ jawOpen: 0.2 }))
      expect(p).toBeLessThan(0.72)
    }
  })
  it('reads native HEIC and extension-only JPEG, cropping from the original phone image', async () => {
    const { drawImage, revoke } = setup(6048, 8064)
    for (const file of [
      new File(['x'], 'a.HEIC', { type: 'image/heic' }),
      new File(['x'], 'b.JPG'),
    ]) {
      const face = await readFace(file)
      expect([face.width, face.height, face.expression]).toEqual([1392, 1392, 0])
    }
    expect(drawImage.mock.calls[0].slice(1)).toEqual([0, 0, 6048, 8064, 0, 0, 720, 960])
    expect(drawImage.mock.calls[1][3]).toBeGreaterThan(5000)
    expect(revoke).toHaveBeenCalledTimes(2)
  })
  it('explains how to convert a phone image locally if the browser cannot read it', async () => {
    const { revoke } = setup(0, 0)
    await expect(readFace(new File(['x'], 'IMG.HEIF'))).rejects.toThrow(/Preview.*JPEG/)
    expect(revoke).toHaveBeenCalledOnce()
    expect(detect).not.toHaveBeenCalled()
  })
  it('rejects excessive dimensions before drawing and ignores a conflicting suffix', async () => {
    const { drawImage, revoke } = setup(16000, 16000)
    await expect(readFace(new File(['x'], 'IMG.JPG'))).rejects.toThrow(/64 megapixels/)
    await expect(readFace(new File(['x'], 'IMG.JPG', { type: 'text/html' }))).rejects.toThrow(
      /JPEG/,
    )
    expect(drawImage).not.toHaveBeenCalled()
    expect(revoke).toHaveBeenCalledOnce()
  })
  it('releases a pending photo immediately on cancellation', async () => {
    const { revoke } = setup(960, 1280, false)
    const controller = new AbortController()
    const reading = readFace(new File(['x'], 'IMG.JPG'), controller.signal)
    controller.abort()
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
    expect(revoke).toHaveBeenCalledOnce()
    expect(detect).not.toHaveBeenCalled()
  })
  it('times out a stalled decoder and detaches its cancellation listener', async () => {
    vi.useFakeTimers()
    const { revoke } = setup(960, 1280, false)
    const { signal } = new AbortController()
    const removed = vi.spyOn(signal, 'removeEventListener')
    const check = expect(readFace(new File(['x'], 'IMG.JPG'), signal)).rejects.toThrow(
      /Cannot read/,
    )
    await vi.advanceTimersByTimeAsync(20000)
    await check
    expect(removed).toHaveBeenCalledWith('abort', expect.any(Function))
    expect(revoke).toHaveBeenCalledOnce()
  })
  it('takes a crop from the video frame without converting it to a file', async () => {
    const { drawImage, revoke } = setup(0, 0)
    const video = { videoWidth: 1920, videoHeight: 1080 } as HTMLVideoElement
    const face = await readFaceFrame(video)
    expect(face.landmarks).toHaveLength(478)
    expect(drawImage.mock.calls[0]).toEqual([video, 0, 0, 1920, 1080, 0, 0, 960, 540])
    expect(revoke).not.toHaveBeenCalled()
  })
})
