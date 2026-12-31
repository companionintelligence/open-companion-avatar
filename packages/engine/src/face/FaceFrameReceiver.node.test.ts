import { describe, expect, it } from 'vitest'
import fixture from './conformance.json'
import {
  ARKIT_52, DEFAULT_FACE_LAYERS, FACE_LAYERS, FaceCompositor, FaceFrameReceiver,
  MOUTH_REGIONS, MorphTargetFaceRig
} from './index'

const pose = { schema: 'ci.face.v1', generation: 1, sample: 0, state: 'pose', weights: { jawOpen: 0.5 } }

describe('ci.face.v1', () => {
  it('replays the shared engine fixture, including exact release on a shuffled rig', () => {
    expect(fixture.channels).toEqual(ARKIT_52)
    expect(new Set(fixture.channels).size).toBe(52)
    const channels = [...fixture.channels].reverse()
    const mesh = {
      morphTargetDictionary: Object.fromEntries(channels.map((name, index) => [name, index])),
      morphTargetInfluences: channels.map(() => 0)
    }
    const receiver = new FaceFrameReceiver()
    const compositor = new FaceCompositor(DEFAULT_FACE_LAYERS)
    const rig = new MorphTargetFaceRig([mesh])
    let expected: Record<string, number> = {}
    for (const { name, frame, accept } of fixture.cases) {
      expect(receiver.accept(JSON.stringify(frame)), name).toBe(accept)
      if (accept) expected = { ...frame.weights } as Record<string, number>
      expect(receiver.weights, name).toEqual(expected)
      compositor.begin()
      receiver.publish(compositor)
      compositor.applyTo(rig, 1 / 90)
      expect(mesh.morphTargetInfluences, name).toEqual(channels.map(key => expected[key] ?? 0))
    }
    expect(receiver.accept(pose)).toBe(false)
    receiver.reset()
    expect(receiver.accept(pose)).toBe(true)
  })

  it('retains an immutable snapshot when an invalid new generation arrives', () => {
    const receiver = new FaceFrameReceiver()
    const weights = { jawOpen: 0.7 }
    expect(receiver.accept({ ...pose, weights })).toBe(true)
    weights.jawOpen = 0.3
    expect(Object.isFrozen(receiver.weights)).toBe(true)
    for (const invalid of [null, [], 0, false, new Date(), { jawOpen: NaN }, { jawOpen: Infinity },
      { 'viseme:aa': 1 }, { [Symbol('odd')]: 1 }, { constructor: 1 }]) {
      expect(receiver.accept({ ...pose, generation: 3, weights: invalid })).toBe(false)
    }
    for (const invalid of ['{', null, '{}', [], 42, { ...pose, sample: 2147483648 }, { ...pose, state: 'STOP' }]) {
      expect(receiver.accept(invalid)).toBe(false)
    }
    expect(receiver.weights).toEqual({ jawOpen: 0.7 })
    expect(receiver.accept({ ...pose, sample: 1 })).toBe(true)
  })

  it('yields to bilabial closure and an autonomous blink, then restores ongoing expression', () => {
    const receiver = new FaceFrameReceiver()
    const c = new FaceCompositor(DEFAULT_FACE_LAYERS)
    receiver.accept({ ...pose, weights: { jawOpen: 0.9, mouthSmileLeft: 1, eyeWideLeft: 0.7, browInnerUp: 0.2 } })
    c.begin()
    receiver.publish(c)
    expect(c.resolve(1 / 60).get('jawOpen')).toBe(0.9)
    c.begin()
    c.set(FACE_LAYERS.EMOTION, 'browInnerUp', 0.4)
    c.setAll(FACE_LAYERS.VITALITY, { eyeBlinkLeft: 1, eyeLookUpLeft: 0.4 })
    c.set(FACE_LAYERS.SPEECH, 'viseme:PP', 1)
    c.claim(FACE_LAYERS.SPEECH, MOUTH_REGIONS)
    receiver.publish(c)
    expect(Object.fromEntries(c.resolve(1 / 60))).toMatchObject({
      jawOpen: 0, mouthSmileLeft: 0, eyeWideLeft: 0, eyeBlinkLeft: 1, eyeLookUpLeft: 0.4,
      browInnerUp: 0.2, 'viseme:PP': 1
    })
    expect(receiver.accept({ ...pose, state: 'stop', weights: {} })).toBe(true)
    c.begin()
    c.set(FACE_LAYERS.EMOTION, 'browInnerUp', 0.4)
    receiver.publish(c)
    expect(c.resolve(1 / 60).get('browInnerUp')).toBe(0.4)
  })

  it('keeps the direct PP viseme when a sampled mouthClose yields on an Oculus-only head', () => {
    const receiver = new FaceFrameReceiver()
    const c = new FaceCompositor(DEFAULT_FACE_LAYERS)
    const mesh = {
      morphTargetDictionary: { viseme_aa: 0, viseme_PP: 1 },
      morphTargetInfluences: [0, 0]
    }
    const rig = new MorphTargetFaceRig([mesh])
    receiver.accept({ ...pose, weights: { mouthClose: 0.3 } })
    c.begin()
    receiver.publish(c)
    c.applyTo(rig, 1 / 90)
    expect(mesh.morphTargetInfluences[1]).toBe(0.3)
    c.begin()
    c.claim(FACE_LAYERS.SPEECH, MOUTH_REGIONS)
    c.set(FACE_LAYERS.SPEECH, 'viseme:PP', 1)
    receiver.publish(c)
    c.applyTo(rig, 1 / 90)
    expect(mesh.morphTargetInfluences[1]).toBe(1)
  })
})
