import { describe, expect, it, vi } from 'vitest'
import { FaceFrameReceiver, FaceTrackPlayer } from './index'

const pose = (generation: number, sample: number, browInnerUp = 0.25) =>
  ({ schema: 'ci.face.v1', generation, sample, state: 'pose', weights: { browInnerUp } })
const stop = (generation: number, sample: number) =>
  ({ schema: 'ci.face.v1', generation, sample, state: 'stop', weights: {} })

describe('FaceTrackPlayer', () => {
  it('validates every frame before changing the destination, including late malformed JSON and duplicates', () => {
    const receiver = new FaceFrameReceiver()
    receiver.accept(pose(1, 0))
    for (const frames of [
      [], [pose(2, 12), '{'], [pose(2, 10), pose(2, 10)], [pose(2, 4), pose(2, 3)],
      [pose(2, 4), stop(1, 10)], [stop(2, 0), pose(2, 1)], [pose(2, 8), stop(2, 3)],
      [pose(2, 0), pose(3, 0, NaN)], [pose(2, 0), { ...pose(3, 0), weights: { brow: 0.5 } }]
    ]) {
      expect(() => new FaceTrackPlayer(frames, receiver)).toThrow(TypeError)
      expect(receiver.weights).toEqual({ browInnerUp: 0.25 })
    }
    expect(receiver.accept(pose(1, 1))).toBe(true)
  })

  it('holds until the 24 kHz sample is audible and skips dropped renders without replaying old poses', () => {
    const receiver = new FaceFrameReceiver()
    const frames = [pose(1, 480), pose(1, 960, 0.5), pose(1, 1440, 0.75), stop(1, 24000)]
    const track = new FaceTrackPlayer(frames.map(frame => JSON.stringify(frame)), receiver)
    const accept = vi.spyOn(receiver, 'accept')
    for (const sample of [NaN, -1, 0.5, Infinity, 2147483648, 479]) expect(track.advance(1, sample)).toBe(false)
    expect(accept).not.toHaveBeenCalled()
    expect(track.advance(1, 480)).toBe(true)
    expect(receiver.weights.browInnerUp).toBe(0.25)
    expect(track.advance(1, 480)).toBe(false)
    expect(track.advance(1, 23999)).toBe(true)
    expect(receiver.weights.browInnerUp).toBe(0.75)
    expect(accept).toHaveBeenCalledTimes(2)
    expect(track.advance(1, 960)).toBe(false)
    expect(track.advance(1, 24000)).toBe(true)
    expect(receiver.weights).toEqual({})
    expect(track.advance(1, 25000)).toBe(false)
    expect(accept).toHaveBeenCalledTimes(3)
  })

  it('copies inputs and makes stop win over a pose at the same sample', () => {
    const receiver = new FaceFrameReceiver()
    const first = pose(1, 0)
    const track = new FaceTrackPlayer([first, pose(1, 1), stop(1, 1), pose(3, 0)], receiver)
    first.weights.browInnerUp = 0.8
    expect(track.advance(1, 0)).toBe(true)
    expect(receiver.weights.browInnerUp).toBe(0.25)
    expect(track.advance(1, 1)).toBe(true)
    expect(receiver.weights).toEqual({})
    expect(track.advance(3, 0)).toBe(true)
    expect(track.advance(1, 0)).toBe(false)
    expect(receiver.weights.browInnerUp).toBe(0.25)
  })

  it('cancels during playback or leading silence and allows a subsequent generation', () => {
    const receiver = new FaceFrameReceiver()
    const track = new FaceTrackPlayer([pose(1, 0), pose(1, 48), pose(2, 100), pose(3, 0, 1)], receiver)
    expect(track.advance(1, 0)).toBe(true)
    track.cancel()
    expect(receiver.weights).toEqual({})
    expect(track.advance(1, 48)).toBe(false)
    expect(receiver.accept(pose(1, 100))).toBe(false)
    expect(track.advance(2, 99)).toBe(false)
    track.cancel()
    expect(track.advance(2, 100)).toBe(false)
    expect(receiver.accept(pose(2, 101))).toBe(false)
    expect(track.advance(3, 0)).toBe(true)
    expect(receiver.weights.browInnerUp).toBe(1)
  })

  it('releases the previous generation in a gap and cannot overwrite a newer live turn', () => {
    const receiver = new FaceFrameReceiver()
    const track = new FaceTrackPlayer([pose(1, 0), pose(2, 10), stop(2, 100), pose(3, 0)], receiver)
    track.advance(1, 0)
    track.advance(2, 9)
    expect(receiver.weights).toEqual({})
    expect(track.advance(2, 10)).toBe(true)
    expect(receiver.accept(pose(4, 0, 1))).toBe(true)
    track.cancel()
    expect(track.advance(3, 0)).toBe(false)
    expect(receiver.weights.browInnerUp).toBe(1)
  })
})
