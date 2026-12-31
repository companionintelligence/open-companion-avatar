import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { JUNE } from '../../components/scene/avatar/AvatarOptions'
import { resetActiveFace, setActiveFaceCompositor } from './faceCompositorRegistry'
import {
  ARKIT_52, DEFAULT_FACE_LAYERS, FACE_LAYERS, FaceCompositor, FaceFrameReceiver,
  MorphTargetFaceRig, canonicalMorphName
} from '@ci-avatar/engine/face'
import { JunePerformance } from './junePerformance'

describe('JunePerformance', () => {
  it('uses timed vowels rather than silence and retains phrasing on a backward seek', () => {
    const june = new JunePerformance()
    const timings = {
      words: [], wtimes: [], wdurations: [], revision: 1,
      visemes: ['sil', 'aa', 'PP', 'E', 'O'], vtimes: [0, 1200, 1600, 2500, 2600],
      vdurations: [1200, 200, 600, 100, 250]
    }
    const at = (elapsed: number) => june.line('Follow the tape to the reader.', elapsed, 4, timings)
    const first = at(1.23)
    expect(first.browOuterUpRight).toBeGreaterThan(0.45)
    expect(at(2.65).browOuterUpRight).toBeGreaterThan(0.45)
    expect(at(1.9).browOuterUpRight).toBeLessThan(0.12)
    expect(at(1.23)).toEqual(first)
    expect(at(4)).toEqual({})
  })

  it('follows browser word spans, releases a cancelled line and never holds a blink shut', () => {
    const june = new JunePerformance()
    const c = new FaceCompositor(DEFAULT_FACE_LAYERS)
    const timings = { words: ['A', 'computer'], wtimes: [0, 1100], wdurations: [100, 400], revision: 1 }
    c.begin()
    c.setAll(FACE_LAYERS.PROSODY, june.line('A computer.', 1.22, 2, timings))
    expect(c.resolve(1 / 90).get('browOuterUpRight')).toBeGreaterThan(0.45)
    june.reset()
    c.begin()
    c.setAll(FACE_LAYERS.PROSODY, june.line('', 0, 0))
    c.set(FACE_LAYERS.VITALITY, 'eyeBlinkRight', 1)
    expect(Object.fromEntries(c.resolve(1 / 90))).toMatchObject({ browOuterUpRight: 0, eyeBlinkRight: 1 })
  })

  it('tracks only an active remote voice, settles in a pause and retires on a clock reset', () => {
    const june = new JunePerformance()
    expect(june.live(1, false, 0)).toEqual({})
    expect(june.live(1.1, true, 0.3)).toEqual({})
    expect(june.live(1.32, true, 0.4).browOuterUpRight).toBeGreaterThan(0.4)
    expect(june.live(1.45, false, 0).browOuterUpRight).toBeGreaterThan(0)
    expect(june.live(1.8, false, 0)).toEqual({})
    expect(june.live(2, true, 0.5)).toEqual({})
    expect(june.live(2.22, true, 0.5).browOuterUpRight).toBeGreaterThan(0.4)
    expect(june.live(0, false, 0)).toEqual({})
  })
})


describe('June GLB and app barge-in', () => {
  afterEach(() => setActiveFaceCompositor(null))

  it('binds all channels by name and retires the held pose when the user interrupts', () => {
    const bytes = readFileSync(new URL(`../../../../..${JUNE}`, import.meta.url))
    const { meshes } = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
      meshes: { extras?: { targetNames?: string[] } }[]
    }
    const names = meshes.flatMap(mesh => mesh.extras?.targetNames ?? [])
    const mesh = {
      morphTargetDictionary: Object.fromEntries(names.map((name, index) => [name, index])),
      morphTargetInfluences: names.map(() => 0)
    }
    const rig = new MorphTargetFaceRig([mesh])
    const c = new FaceCompositor(DEFAULT_FACE_LAYERS)
    const frames = new FaceFrameReceiver()
    const weights = Object.fromEntries(ARKIT_52.map((name, i) => [name, (i + 1) / 64]))
    const frame = { schema: 'ci.face.v1', generation: 1, state: 'pose', sample: 0, weights }
    setActiveFaceCompositor(c, frames)
    expect(frames.accept(frame)).toBe(true)
    c.begin()
    frames.publish(c)
    c.applyTo(rig, 1 / 90)
    const keys = names.map(canonicalMorphName)
    for (const key of ARKIT_52) expect(mesh.morphTargetInfluences[keys.indexOf(key)], key).toBe(weights[key])
    resetActiveFace()
    expect(frames.accept({ ...frame, sample: 1 })).toBe(false)
    c.begin()
    frames.publish(c)
    c.applyTo(rig, 1 / 90)
    expect(mesh.morphTargetInfluences.every(weight => weight === 0)).toBe(true)
    expect(frames.accept({ ...frame, generation: 2 })).toBe(true)
  })
})
