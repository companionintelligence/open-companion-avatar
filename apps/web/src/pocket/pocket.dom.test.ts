import { afterEach, expect, it, vi } from 'vitest'
import { Preview } from './camera'
import { PocketSession, type SDK } from './client'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
function fakeCamera() {
  const video = document.createElement('video')
  vi.spyOn(video, 'play').mockResolvedValue()
  const permission = vi.fn()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: permission } })
  const change = vi.fn()
  const camera = new Preview(video, change)
  const track = { stop: vi.fn(), onended: () => {} }
  const stream = { getTracks: () => [track], getVideoTracks: () => [track], active: true }
  return { camera, track, stream, permission, video, change }
}
it('drops a camera permission that arrives after closing', async () => {
  const { camera, permission, video, track, stream } = fakeCamera()
  permission.mockResolvedValue(stream)
  const opening = camera.start(true)
  camera.stop()
  await opening
  expect(permission).toHaveBeenCalledWith(expect.objectContaining({ audio: false }))
  expect(track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
  expect(video.play).not.toHaveBeenCalled()
})
it('closes the old camera before switching and clears ended tracks', async () => {
  const { camera, permission, video, track, stream, change } = fakeCamera()
  permission.mockResolvedValueOnce(stream).mockRejectedValueOnce(Error('denied'))
  await camera.start(true)
  expect(change).toHaveBeenLastCalledWith(true)
  await expect(camera.start(false)).rejects.toThrow('denied')
  expect(track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
  permission.mockResolvedValueOnce(stream)
  await camera.start(false)
  track.onended()
  expect(change).toHaveBeenLastCalledWith(false)
  expect(() => camera.capture(512)).toThrow()
})
it('releases the stream when preview playback fails', async () => {
  const { camera, permission, video, track, stream } = fakeCamera()
  permission.mockResolvedValue(stream)
  vi.mocked(video.play).mockRejectedValue(Error('cannot play'))
  await expect(camera.start(false)).rejects.toThrow()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
})
const mara = { id: 'mara', name: 'Mara', voice: 'af_heart' }
async function rig(mode: 'actor' | 'text' | 'unstarted' = 'actor') {
  const history: number[] = [],
    looks: (() => Promise<ImageBitmap | undefined>)[] = []
  const actor = {
    speak: vi.fn(async (s: string | AsyncIterable<string>) => {
      for await (const l of s) expect(l).toBeTruthy()
    }),
    play: vi.fn(),
    change: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn()
  }
  const ready = vi.fn(async () => ({ able: true, here: false })),
    end = vi.fn(),
    load = vi.fn(),
    createAvatar = vi.fn(async () => actor)
  const sdk: SDK = {
    useAssets: vi.fn(),
    missing: async () => undefined,
    createAvatar,
    onDevice: ({ look }) =>
      Object.assign(
        async function* (_q: string, h: unknown[]) {
          history.push(h.length)
          looks.push(look)
          yield (await look()) ? 'red' : 'text'
        },
        { ready, load, end }
      )
  }
  const s = new PocketSession(vi.fn(), async () => sdk)
  if (mode === 'actor') await s.start(document.createElement('div'), mara)
  if (mode === 'text') await s.startText(mara)
  return { s, sdk, history, actor, looks, ready, end, load, createAvatar }
}
it('shares one selected frame once, leaves text-only turns blind and clears history on portrait change', async () => {
  const { s, history, actor, looks, end, load, createAvatar } = await rig()
  const frame = document.createElement('canvas')
  const toBitmap = vi.fn(async () => ({ close: vi.fn() }))
  vi.stubGlobal('createImageBitmap', toBitmap)
  const answer = vi.fn()
  expect(load).not.toHaveBeenCalled()
  await s.prepare()
  await s.ask('What color is this?', frame, answer)
  expect(answer).toHaveBeenLastCalledWith('red', true)
  expect(await looks[0]()).toBeUndefined()
  await s.ask('What is this?', undefined, answer)
  expect(answer).toHaveBeenLastCalledWith('text', false)
  expect(toBitmap).toHaveBeenCalledExactlyOnceWith(frame)
  await s.change({ id: 'leo', name: 'Leo', voice: 'am_michael' })
  expect(actor.change).toHaveBeenCalledWith({ character: 'leo', voice: 'am_michael' })
  await s.ask('Welcome me', undefined, answer)
  expect(history).toEqual([0, 1, 0])
  expect(createAvatar).toHaveBeenCalledOnce()
  s.dispose()
  expect(end).toHaveBeenCalledOnce()
  expect(actor.destroy).toHaveBeenCalledOnce()
})
it('keeps urgent replies out of the vision model', async () => {
  const { s, history } = await rig()
  const answer = vi.fn()
  await s.ask('I want to kill myself', document.createElement('canvas'), answer)
  expect(answer).toHaveBeenCalledWith(expect.any(String), false)
  expect(history).toEqual([])
  s.dispose()
})
it('closes a bitmap completed after interruption without displaying a stale answer', async () => {
  const { s } = await rig()
  const close = vi.fn(),
    answer = vi.fn()
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => {
      s.cancel()
      return { close }
    })
  )
  await s.ask('Read this', document.createElement('canvas'), answer)
  expect(close).toHaveBeenCalledOnce()
  expect(answer).not.toHaveBeenCalled()
  s.dispose()
})
it('streams text with bounded memory and no animated portrait, voice or camera', async () => {
  const { s, history, load, createAvatar, actor, end } = await rig('text')
  const toBitmap = vi.fn()
  vi.stubGlobal('createImageBitmap', toBitmap)
  const answer = vi.fn()
  for (let i = 0; i < 6; i++) await s.ask('Question ' + i, undefined, answer)
  expect(history).toEqual([0, 1, 2, 3, 4, 4])
  expect(answer).toHaveBeenLastCalledWith('text', false)
  s.clear()
  await s.ask('First turn again', undefined, answer)
  await s.change({ id: 'leo', name: 'Leo', voice: 'am_michael' })
  await s.ask('Who are you?', undefined, answer)
  expect(history.slice(-2)).toEqual([0, 0])
  expect(load).toHaveBeenCalledOnce()
  expect(createAvatar).not.toHaveBeenCalled()
  expect(actor.speak).not.toHaveBeenCalled()
  expect(toBitmap).not.toHaveBeenCalled()
  s.dispose()
  expect(end).toHaveBeenCalledOnce()
})
it('refuses an incapable device before loading the model', async () => {
  const { s, ready, createAvatar, load } = await rig('unstarted')
  ready.mockResolvedValueOnce({ able: false, here: false })
  await expect(s.startText(mara)).rejects.toThrow('webgpu')
  expect(createAvatar).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  s.dispose()
})
it('keeps urgent prompts and prior context out of the next text answer', async () => {
  const { s, history } = await rig('text')
  const answer = vi.fn()
  await s.ask('Tell me a story', undefined, answer)
  await s.ask('I want to kill myself', undefined, answer)
  expect(answer).toHaveBeenLastCalledWith(expect.not.stringMatching(/^text$/), false)
  await s.ask('What is a tape drive?', undefined, answer)
  expect(history).toEqual([0, 0])
  s.dispose()
})
it('clear discards an interrupted generation before accepting a new question', async () => {
  const { s, history } = await rig('text')
  const late = vi.fn()
  const first = s.ask('Start', undefined, late)
  s.clear()
  await first
  await s.ask('New', undefined, vi.fn())
  expect(history.at(-1)).toBe(0)
  expect(late).not.toHaveBeenCalled()
  s.dispose()
})
