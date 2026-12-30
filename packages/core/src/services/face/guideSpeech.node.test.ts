import { DEFAULT_FACE_LAYERS, FACE_LAYERS, FaceCompositor, MOUTH_REGIONS } from '@ci-avatar/engine'
import { describe, expect, it } from 'vitest'

import { AvatarOptions } from '../../components/scene/avatar/AvatarOptions'
import { characterFor } from '../characters/characters'
import { recordingOf } from '../tts/recordings'
import type { VisemeWeights } from '../visemes/visemeTable'
import { guideFor, guideMouth, GuideVisemes, TURNTABLE_RIG } from './guideSpeech'
import { ScheduledSpeechSource, selectSpeechSource } from './speechSource'

describe('guide recordings', () => {
  it('recognises both outfits and leaves other characters alone', () => {
    const guide = (source: string) => guideFor(characterFor(source)?.id)
    expect(guide(AvatarOptions['Rocketbox Male 07'])).toBe('oscar')
    expect(guide(AvatarOptions['Rocketbox Male 07 Navy'])).toBe('oscar')
    expect(guide(AvatarOptions['Rocketbox Female 02'])).toBe('iris')
    expect(guide(AvatarOptions['Rocketbox Female 07'])).toBe('june')
    expect(guide(AvatarOptions['Rocketbox Female 01'])).toBeUndefined()
    expect(guide('custom')).toBeUndefined()
  })

  it('keeps the reference mouth on local fits without profiling unrelated imports', () => {
    expect(guideFor(undefined, 'blob:http://localhost/model' + TURNTABLE_RIG)).toBe('june')
    expect(guideFor(undefined, 'blob:http://localhost/other#/rocketbox/guide.glb')).toBeUndefined()
    expect(guideFor(undefined, 'https://example.org/other.glb' + TURNTABLE_RIG)).toBeUndefined()
    expect(guideFor('iris', 'blob:http://localhost/model' + TURNTABLE_RIG)).toBe('iris')
  })

  it('clears the last scheduled vowel once if playback ends without a trailing silence', () => {
    const track = new GuideVisemes()
    track.finish({ 'viseme:aa': 0.5, 'viseme:E': 0.1 })
    const next = { 'viseme:E': 0.6 }
    track.finish(next, false)
    expect(next).toEqual({ 'viseme:aa': 0, 'viseme:E': 0.6 })
    const rest = {}
    track.finish(rest, false)
    expect(rest).toEqual({})
  })

  it('distinguishes rounded and spread vowels without amplifying overlapping shapes', () => {
    const vowels = { 'viseme:O': 1, 'viseme:E': 1, 'viseme:I': 0.7 }
    const oscar = guideMouth('oscar', vowels)
    const june = guideMouth('june', vowels)
    const iris = guideMouth('iris', vowels)
    expect(oscar['viseme:O']).toBeGreaterThan(june['viseme:O'])
    expect(iris['viseme:E']).toBeGreaterThan(june['viseme:E'])
    for (const mouth of [oscar, june, iris]) {
      expect(Object.values(mouth).reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(1.00001)
    }
  })

  const takes = [
    ['oscar', 'A black hole’s gravity is so strong that nothing gets back out past the edge, not even light.'],
    ['june', 'That low hum is the cooling system.'],
    ['iris', 'A star is only a pinprick of light, and moving air keeps nudging it.']
  ] as const

  it.each(takes)('keeps %s’s lips together on p/b/m and rests throughout authored silences', (guide, line) => {
    const { timings } = recordingOf(guide, line)!
    const { vtimes, vdurations, visemes } = timings
    const source = new ScheduledSpeechSource()
    const loaded = source.update({ ...timings, revision: 1 })
    for (const hz of [24, 60, 90]) {
      const track = new GuideVisemes()
      const face = new FaceCompositor(DEFAULT_FACE_LAYERS)
      let closures = 0
      let silences = 0
      const duration = vtimes.at(-1)! + vdurations.at(-1)!
      for (let i = 0; i / hz < duration / 1000; i++) {
        const seconds = i / hz
        const speech = selectSpeechSource({
          scheduled: { source, loaded, playbackSeconds: seconds },
          acoustic: { jawOpen: 0.8 } as VisemeWeights,
          isSpeaking: true
        })
        const weights = guideMouth(guide, speech.contributions)
        track.finish(weights)
        face.begin()
        face.setAll(FACE_LAYERS.SPEECH, weights)
        if (speech.claimsMouth) face.claim(FACE_LAYERS.SPEECH, MOUTH_REGIONS)
        const visible = [...face.resolve(1 / hz)].filter(([, weight]) => weight > 0.001)
        const slot = vtimes.findIndex((t, j) => seconds >= t / 1000 && seconds < (t + vdurations[j]) / 1000)
        if (visemes[slot] === 'PP') {
          expect(visible).toEqual([['viseme:PP', 1]])
          closures++
        } else if (visemes[slot] === 'sil') {
          expect(speech.kind).toBe('none')
          expect(speech.claimsMouth).toBe(false)
          expect(visible).toEqual([])
          silences++
        }
      }
      expect(closures).toBeGreaterThan(0)
      expect(silences).toBeGreaterThan(0)
    }
  })
})
