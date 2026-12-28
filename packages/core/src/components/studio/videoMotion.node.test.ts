import { AnimationMixer, Quaternion, Vector3 } from 'three'
import { expect, it, vi } from 'vitest'
import { frames } from './capture'
import { motionFromFrames, type PoseFrame } from './videoMotion'
import { measuredRig, rig, reopen } from './motionFixtures.node'
import { retarget } from './retarget'
import { turning } from './trajectory'

it('decodes a fixed 20 Hz performance clock and releases the local decoder on cancellation', async () => {
  class Decoder extends EventTarget {
    position = 0
    duration = 7.76
    released = false
    load() {
      this.released = true
    }
    removeAttribute() {}
    set src(value: string) {
      if (value.startsWith('blob:')) queueMicrotask(() => this.dispatchEvent(new Event('loadeddata')))
    }
    set currentTime(at: number) {
      this.position = at
      queueMicrotask(() => this.dispatchEvent(new Event('seeked')))
    }
  }
  const decoder = new Decoder()
  vi.stubGlobal('document', { createElement: () => decoder })
  try {
    const file = new File(['test'], 'take.webm', { type: 'video/webm' })
    const times: number[] = []
    const task = new AbortController()
    await frames(
      file,
      400,
      task.signal,
      async (_video, _width, _height, index, total) => {
        expect(index).toBe(times.length)
        expect(total).toBe(155)
        times.push(decoder.position)
      },
      'performance'
    )
    expect(times).toHaveLength(155)
    expect(times[0]).toBe(0)
    expect(times[154]).toBeCloseTo(7.703, 4)
    expect(decoder.released).toBe(true)
    decoder.duration = 0.5
    await expect(frames(file, 400, task.signal, async () => {}, 'performance')).rejects.toThrow(/1 to 20/)
    decoder.duration = 2
    decoder.released = false
    let samples = 0
    await expect(
      frames(
        file,
        400,
        task.signal,
        async () => {
          if (++samples === 3) task.abort()
        },
        'performance'
      )
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(samples).toBe(3)
    expect(decoder.released).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

const up = new Vector3(0, 1, 0)
// Orthographic camera at the performer's waist. Anatomical left
// appears on screen right during the initial front view.
function frame(turn = 0, travel = 0, raise = 0, look = 0, lift = 0): PoseFrame {
  const p = Array.from({ length: 33 }, () => new Vector3(0, 0.8, 0))
  p[0].set(0, 0, 0.12).applyAxisAngle(up, look).y = 0.71
  for (const side of [0, 1]) {
    const s = side === 0 ? 1 : -1
    p[7 + side].set(s * 0.075, 0.71, 0).applyAxisAngle(up, look)
    p[11 + side].set(s * 0.19, 0.5, 0)
    p[13 + side].set(s * 0.33, 0.25, 0)
    p[15 + side].set(s * 0.4, 0, 0.08)
    if (!side) {
      const a = Math.PI * raise
      p[13].set(0.19 + 0.28 * Math.sin(a), 0.5 - 0.28 * Math.cos(a), 0)
      p[15].set(0.19 + 0.53 * Math.sin(a), 0.5 - 0.53 * Math.cos(a), 0)
    }
    p[23 + side].set(s * 0.09, 0, 0)
    p[25 + side].set(s * 0.11, -0.43, 0.01)
    p[27 + side].set(s * 0.12, -0.86, 0)
    p[29 + side].set(s * 0.12, -0.91, -0.04)
    p[31 + side].set(s * 0.12, -0.91, 0.16)
  }
  const world = p.map((v) => {
    const { x, y, z } = v.applyAxisAngle(up, turn)
    return { x, y: -y, z: -z, visibility: 1 }
  })
  const screen = world.map((v) => ({ ...v, x: 0.5 + 0.37 * (v.x + travel), y: 0.5 + 0.37 * (v.y - lift) }))
  return { world, screen, aspect: 1 }
}

it('retains timing, handedness, lateral travel and head yaw through a missed detection and a GLB round trip', async () => {
  const input = Array.from({ length: 60 }, (_, i) => frame(0, (0.45 * i) / 59, Math.min(1, i / 22), 0.4))
  const take = motionFromFrames(input.map((p, i) => (i >= 12 && i < 15 ? null : p)))
  expect(take).toMatchObject({ source: 'Video', frames: 60, fps: 20, video: { tracked: 57, repaired: 3 } })
  expect(take.joints[59 * 66] - take.joints[0]).toBeCloseTo(0.45, 1)
  expect(take.joints[40 * 66 + 61]).toBeGreaterThan(take.joints[40 * 66 + 64] + 0.75)
  const scan = measuredRig()
  for (const source of [scan, await rig('Cara'), await rig('Toby')]) {
    const clip = retarget(take, source)
    const { scene, playback } = source === scan ? await reopen(source, clip) : { scene: source, playback: clip }
    expect(playback.duration).toBe(3)
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(playback).play()
    const pos = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    mixer.setTime(2)
    expect(pos('LeftHand').y).toBeGreaterThan(pos('LeftArm').y + 0.3)
    expect(pos('RightHand').y).toBeLessThan(pos('RightArm').y - 0.25)
    const gaze = new Vector3(0, 0, 1).applyQuaternion(
      scene.getObjectByName('Head')!.getWorldQuaternion(new Quaternion())
    )
    expect(gaze.x).toBeGreaterThan(0.2)
    mixer.stopAllAction()
  }
}, 30000)

it('smooths alternating pose noise without losing a full turn, contact or the arc of a jump', () => {
  const rotations = Array.from({ length: 80 }, (_, i) => frame((2 * Math.PI * i) / 79 + 0.05 * (-1) ** i))
  const take = motionFromFrames(rotations)
  expect(turning(take, 0, 80).arc).toBeCloseTo(2 * Math.PI, 0)
  const q = (i: number) => new Quaternion().fromArray(take.rotations, 88 * i)
  for (let i = 4; i < 76; i++) expect(q(i).angleTo(q(i + 1))).toBeLessThan(0.125)
  const jumping = motionFromFrames(
    Array.from({ length: 60 }, (_, i) => frame(0, 0, 0, 0, Math.max(0, 0.26 - 4.905 * ((i - 30) / 20) ** 2)))
  )
  expect(Array.from(jumping.contacts.slice(32, 36))).toEqual([1, 1, 1, 1])
  expect(Array.from(jumping.contacts.slice(120, 124))).toEqual([0, 0, 0, 0])
  expect(jumping.joints[30 * 66 + 1] - jumping.joints[1]).toBeCloseTo(0.26, 1)
})

it('keeps the feet down through perspective drift and a noisy profile view', () => {
  const take = motionFromFrames(
    Array.from({ length: 100 }, (_, i) => {
      const p = frame((Math.PI * i) / 99)
      // A change in the projected floor and a short detector error at
      // both shoe tips. The pelvis does not take off.
      for (let j = 27; j <= 32; j++) p.screen[j].y -= ((0.08 * i) / 100 + (i > 43 && i < 50 ? 0.13 : 0)) * 0.37
      return p
    })
  )
  for (let f = 0; f < take.frames; f++) {
    const y = (j: number) => take.joints[f * 66 + j * 3 + 1]
    expect(Math.min(y(10) - 0.025, y(11) - 0.025, y(7) - 0.08, y(8) - 0.08)).toBeCloseTo(0, 4)
  }
})

it('rejects missing performers, cuts, cropped feet and sustained tracking loss', () => {
  const p = frame()
  expect(() => motionFromFrames(Array(40).fill(null))).toThrow(/full body|track/i)
  expect(() => motionFromFrames(Array.from({ length: 80 }, (_, i) => (i > 30 && i < 42 ? null : p)))).toThrow(/track/i)
  const cropped = frame()
  cropped.screen[27].y = 1.2
  expect(() => motionFromFrames(Array(40).fill(cropped))).toThrow(/feet|body|track/i)
  expect(() => motionFromFrames(Array.from({ length: 40 }, (_, i) => (i >= 20 ? frame(0, 0.95) : p)))).toThrow(
    /cut|jump/i
  )
})
