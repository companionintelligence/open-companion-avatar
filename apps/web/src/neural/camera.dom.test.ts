import { afterEach, describe, expect, it, vi } from 'vitest'
import { capture, preview, visionFrame } from './camera'
import { localVoices } from './voice'

function fixture() {
  let resolve!: (stream: MediaStream) => void
  const promise = new Promise<MediaStream>((accept) => {
    resolve = accept
  })
  const camera = { promise, resolve }
  const getUserMedia = vi.fn(() => camera.promise)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  const video = document.createElement('video')
  video.play = vi.fn().mockResolvedValue(undefined)
  const track = Object.assign(new EventTarget(), { stop: vi.fn(), readyState: 'live' })
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
  const failed = vi.fn()
  const stop = preview(video, 'user', failed)
  return { camera, getUserMedia, video, track, stream, failed, stop }
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('private camera', () => {
  it('requests no microphone and stops a permission grant that arrives after close', async () => {
    const { camera, getUserMedia, video, track, stream, failed, stop } = fixture()
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: expect.objectContaining({ facingMode: { ideal: 'user' } })
    })
    stop()
    camera.resolve(stream)
    await camera.promise
    expect(track.stop).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
    expect(failed).not.toHaveBeenCalled()
  })
  it('detaches the camera immediately on hide and does not start it again', async () => {
    const { camera, getUserMedia, video, track, stream } = fixture()
    camera.resolve(stream)
    await camera.promise
    expect(video.srcObject).toBe(stream)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(track.stop).toHaveBeenCalledOnce()
    expect(video.srcObject).toBeNull()
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(getUserMedia).toHaveBeenCalledOnce()
  })
  it('reports lost cameras, including during startup', async () => {
    const { camera, track, stream, failed } = fixture()
    camera.resolve(stream)
    await camera.promise
    track.dispatchEvent(new Event('ended'))
    expect(failed).toHaveBeenCalledWith(expect.stringContaining('stopped'))
  })
  it('limits portrait and inference resolution and refuses an empty preview', async () => {
    const video = document.createElement('video')
    const drawImage = vi.fn()
    const canvas = { getContext: () => ({ drawImage }) } as unknown as HTMLCanvasElement
    expect(capture(video, canvas)).toBe(false)
    Object.defineProperties(video, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
      readyState: { value: 3 }
    })
    expect(capture(video, canvas)).toBe(true)
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1024, 576)
    vi.stubGlobal('createImageBitmap', vi.fn())
    await visionFrame(canvas)
    expect(createImageBitmap).toHaveBeenCalledWith(
      canvas,
      expect.objectContaining({ resizeWidth: 384, resizeHeight: 216 })
    )
  })
  it('never picks a remote voice for text or camera answers', () => {
    const good = { localService: true, lang: 'en-US' }
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ lang: 'en-US', localService: false }, good, { localService: true, lang: 'fr' }]
    })
    expect(localVoices()).toEqual([good])
  })
})
