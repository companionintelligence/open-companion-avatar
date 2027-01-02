import { describe, expect, it } from 'vitest'
import { orbDesignFor } from '../orbCatalog'
import { createOrbUniforms, type PortraitSignal } from '../orbUniforms'
import { neuralFace } from './useNeuralFace'

function rig() {
  const { face, updateFace } = neuralFace(new Float32Array(36))
  const uniforms = createOrbUniforms(orbDesignFor('orb:jane').palette)
  const visemes = ['aa', 'U', 'PP', 'E', 'FF', 'sil']
  const signal: PortraitSignal = {
    audio: null,
    startTime: 1,
    elapsed: 0,
    duration: 2,
    text: 'open',
    reducedMotion: true,
    timings: {
      words: [],
      wtimes: [],
      wdurations: [],
      visemes,
      vtimes: visemes.map((_, i) => i * 300),
      vdurations: visemes.map(() => 300),
      revision: 1
    }
  }
  uniforms.portrait.value = signal
  function tick(t: number, x = 0, y = 0, shut = 0) {
    signal.elapsed = t
    for (let i = 0; i < 10; i++) updateFace(uniforms, { shut, syllable: 1 }, 1 / 60, x, y)
  }
  return { face, tick, signal, uniforms, updateFace }
}

describe('Gaussian articulation', () => {
  it('blends a phrase smile without displacing rounded lips or closures and clears it on interrupt', () => {
    const { face, tick, signal } = rig()
    signal.expression = { pitch: 0, roll: 0, smile: 0.17 }
    tick(0.15)
    const quiet = face.smile
    expect(face.blink).toBe(0)
    signal.reducedMotion = false
    tick(0.15)
    expect(face.smile).toBeGreaterThan(quiet + 0.15)
    expect(face.blink).toBeGreaterThan(0.05)
    tick(0.45)
    expect(face.smile).toBeCloseTo(0.055, 2)
    expect(face.extra[2]).toBeGreaterThan(0.45)
    tick(0.75)
    expect(face.smile).toBeLessThan(0.01)
    expect(face.jaw).toBeLessThan(0.01)
    tick(1.05)
    signal.startTime = -1
    signal.expression = undefined
    tick(0)
    tick(0)
    expect(face.smile).toBeCloseTo(0.055, 2)
    expect(face.blink).toBe(0)
  })

  it('uses the playback clock for open, round, closed, wide and lower-lip shapes', () => {
    const { face, tick, signal } = rig()
    tick(0.15)
    expect(face.jaw).toBeCloseTo(0.5, 2)
    tick(0.45)
    expect(face.extra[1]).toBeGreaterThan(0.5)
    expect(face.extra[2]).toBeGreaterThan(0.45)
    tick(0.75)
    expect(face.extra[0]).toBeGreaterThan(0.25)
    expect(face.jaw).toBeLessThan(0.01)
    tick(1.05)
    expect(face.smile).toBeGreaterThan(0.35)
    expect(face.extra[3]).toBeGreaterThan(0.24)
    tick(1.35)
    expect(face.extra[4]).toBeGreaterThan(0.25)
    signal.audio = {
      energy: 1,
      isSpeaking: true,
      lowBand: 1,
      midBand: 1,
      highBand: 1
    }
    tick(1.65)
    expect(face.jaw).toBeLessThan(0.01)
    expect([...face.extra].every((v) => v < 0.01)).toBe(true)
  })

  it('drops a previous schedule after interruption and accepts the next utterance at the same revision', () => {
    const { face, tick, signal } = rig()
    tick(0.15)
    signal.startTime = 0
    tick(0.15)
    expect(face.jaw).toBeLessThan(0.01)
    signal.startTime = 10
    signal.timings!.visemes![0] = 'U'
    tick(0.15)
    expect(face.extra[2]).toBeGreaterThan(0.45)
  })

  it('estimates articulation from timed words or the text when phonemes are missing', () => {
    const { face, tick, signal } = rig()
    signal.text = 'a'
    signal.timings = {
      words: ['bee'],
      wtimes: [500],
      wdurations: [600],
      revision: 2
    }
    tick(0.1)
    expect(face.jaw).toBeLessThan(0.01)
    tick(0.89)
    expect(face.smile).toBeGreaterThan(0.1)
    signal.timings = null
    signal.startTime = 10
    tick(0.1)
    expect(face.jaw).toBeGreaterThan(0.3)
  })

  it('uses acoustic bands when speech has no playback metadata', () => {
    const { face, tick, signal } = rig()
    signal.startTime = 0
    signal.timings = null
    signal.audio = {
      energy: 1,
      isSpeaking: true,
      lowBand: 1,
      midBand: 0,
      highBand: 0
    }
    tick(Infinity)
    expect(face.jaw).toBeCloseTo(0.5, 2)
    expect(face.extra[1]).toBeGreaterThan(0.45)
    signal.audio.isSpeaking = false
    tick(Infinity)
    expect(face.jaw).toBeLessThan(0.01)
  })

  it('softens its initial listening smile, keeps a closed mouth and steadies fixation', () => {
    const { face, signal, uniforms, updateFace } = rig()
    signal.startTime = 0
    signal.reducedMotion = false
    uniforms.uListen.value = 1
    const frame = () => updateFace(uniforms, { shut: 0, syllable: 0 }, 1 / 60)
    for (let i = 0; i < 12; i++) frame()
    const initial = face.smile
    for (let i = 0; i < 300; i++) frame()
    expect(face.smile).toBeLessThan(initial - 0.08)
    expect(face.smile).toBeGreaterThan(0.1)
    expect(face.jaw).toBe(0)
    expect(Math.max(...face.extra.slice(5))).toBeLessThan(0.052)
  })

  it('tracks both eye axes independently of speech and retracts the irises during a blink', () => {
    const { face, tick } = rig()
    tick(0.15, 0.2, -0.2)
    expect(face.extra[5]).toBeGreaterThan(0.8)
    expect(face.extra[8]).toBeGreaterThan(0.8)
    tick(0.15, -0.2, 0.2)
    expect(face.extra[6]).toBeGreaterThan(0.8)
    expect(face.extra[7]).toBeGreaterThan(0.8)
    tick(0.15, -0.2, 0.2, 1)
    expect(face.blink).toBe(1)
    expect(face.extra[6]).toBeLessThan(0.01)
    expect(face.jaw).toBeCloseTo(0.5, 2)
  })

  it('blinks during long replies and respects reduced motion', () => {
    const { face, uniforms, signal, updateFace } = rig()
    uniforms.uSpeak.value = 1
    for (const reduced of [true, false]) {
      signal.reducedMotion = reduced
      let blink = 0
      for (let i = 0; i < 300; i++) {
        updateFace(uniforms, { shut: 0, syllable: 0 }, 1 / 60)
        blink = Math.max(blink, face.blink)
      }
      expect(blink > 0.95).toBe(!reduced)
    }
  })
})

describe('mounted portrait expressions', () => {
  it('follows live body weights, distinguishes a smile from surprise and releases on disable', () => {
    const { face, tick, signal } = rig()
    signal.startTime = 0
    const look: Record<string, number> = { mouthSmile: 0.6 }
    signal.emotionTargets = look
    tick(Infinity)
    expect(face.smile).toBeGreaterThan(0.55)
    expect(face.jaw).toBeLessThan(0.01)
    Object.assign(look, { mouthSmile: 0, eyeWideLeft: 0.6, eyeWideRight: 0.6, browInnerUp: 0.7 })
    tick(Infinity)
    expect(face.jaw).toBeCloseTo(0.33, 2)
    expect(face.extra[1]).toBeGreaterThan(0.4)
    expect(face.smile).toBeLessThan(0.06)
    signal.emotionTargets = undefined
    tick(Infinity)
    expect(face.jaw).toBeLessThan(0.01)
    expect(face.extra[1]).toBeLessThan(0.01)
    expect(face.smile).toBeCloseTo(0.055, 2)
  })

  it('reserves phonetic closures, pauses and acoustic speech for the voice', () => {
    const { face, tick, signal } = rig()
    signal.emotionTargets = { mouthSmile: 0.6, eyeWideLeft: 0.6, eyeWideRight: 0.6, browInnerUp: 0.7 }
    tick(0.75)
    expect(face.jaw).toBeLessThan(0.01)
    expect(face.smile).toBeLessThan(0.01)
    expect(face.extra[0]).toBeGreaterThan(0.25)
    tick(1.65)
    expect(face.jaw).toBeLessThan(0.01)
    expect(face.extra[1]).toBeLessThan(0.01)
    signal.startTime = 0
    signal.audio = { isSpeaking: true, energy: 0.01, lowBand: 0, midBand: 0, highBand: 0 }
    tick(Infinity)
    expect(face.jaw).toBeLessThan(0.03)
    expect(face.smile).toBeLessThan(0.1)
  })
})
