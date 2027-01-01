import { PATH_MAP } from '@diffusionstudio/vits-web'
import { describe, expect, it } from 'vitest'

import { defaultTTSConfig, type TTSMode } from '../tts/ttsConfig'
import { CAST, castVoice, characterById, characterFor, greg, sceneVoice } from '.'

const [june] = CAST
const settings = (mode: TTSMode, change = {}) => ({ ...defaultTTSConfig, mode, voice: '', ...change })

describe('the voice of a character', () => {
  it('gives Greg recordings in a scripted room without overriding the visitor or the resident', () => {
    const browser = settings('browser')
    expect(sceneVoice(browser, greg.source, undefined, true).recordings).toBe('greg')
    expect(sceneVoice(browser, june.source, june.source, true).recordings).toBe('june')
    expect(sceneVoice(browser, greg.source, june.source, true).recordings).toBeUndefined()
    expect(sceneVoice(browser, greg.source, undefined, false).recordings).toBeUndefined()
    const own = settings('browser', { voice: 'My voice' })
    expect(sceneVoice(own, greg.source, undefined, true)).toBe(own)
    for (const mode of ['local', 'headtts', 'pocket', 'remote'] as const) {
      const other = settings(mode)
      expect(sceneVoice(other, greg.source, undefined, true)).toBe(other)
    }
  })

  it('is recorded only where every word is written in advance', () => {
    expect(castVoice(settings('browser'), june, true).recordings).toBe('june')
    expect(castVoice(settings('browser'), june, false).recordings).toBeUndefined()
  })

  it('has their gender and accent in a voice of the device', () => {
    for (const character of CAST) {
      const { gender, accent } = character.voice
      expect(castVoice(settings('browser'), character, false)).toMatchObject({ voice: gender, accent })
    }
  })

  it('is their own Kokoro voice in HeadTTS, and is kept apart from one that was chosen', () => {
    for (const character of CAST) {
      const { voice, kokoro } = castVoice(settings('headtts'), character, true)
      expect([voice, kokoro]).toEqual(['', character.voice.kokoro])
    }
  })

  it('is one the local engine has, a different one for each gender and accent', () => {
    const voices = new Map(
      CAST.map((character) => [
        `${character.voice.gender} ${character.voice.accent}`,
        castVoice(settings('local'), character, true).voice
      ])
    )
    for (const [who, voice] of voices) {
      expect(Object.hasOwn(PATH_MAP, voice), voice).toBe(true)
      expect(voice.startsWith(who.endsWith('en-GB') ? 'en_GB-' : 'en_US-'), `${who}: ${voice}`).toBe(true)
    }
    expect(new Set(voices.values()).size).toBe(voices.size)
  })

  it('is one of Pocket TTS’s own', () => {
    const { pocketTts } = castVoice(settings('pocket'), june, true)
    expect(pocketTts).toEqual({ ...defaultTTSConfig.pocketTts, voice: 'fantine' })
  })

  it.each(['remote', 'synthetic'] as const)('is not sent to an engine that may not know it: %s', (mode) => {
    const theirs = settings(mode)
    expect(castVoice(theirs, june, true)).toBe(theirs)
  })

  it.each(['browser', 'headtts', 'local', 'remote', 'synthetic'] as const)(
    'gives way to one the person chose: %s',
    (mode) => {
      const chosen = settings(mode, { voice: 'Samantha' })
      expect(castVoice(chosen, june, true)).toBe(chosen)
    }
  )

  it('gives way to one the person chose: pocket', () => {
    const chosen = settings('pocket', { pocketTts: { serverUrl: 'http://localhost:8000', voice: 'alba' } })
    expect(castVoice(chosen, june, true)).toBe(chosen)
  })

  it.each([
    ['orb:jane', 'af_heart'],
    ['orb:john', 'bm_george'],
    ['orb:sasha', 'bf_emma'],
    ['orb:jack', 'am_michael']
  ])('keeps the neural presenter’s own voice on %s unless a voice is chosen', (source, kokoro) => {
    const presenter = characterFor(source)
    expect(presenter?.source).toBe(source)
    expect(castVoice(settings('headtts'), presenter, false).kokoro).toBe(kokoro)
    expect(castVoice(settings('browser'), presenter, false).recordings).toBeUndefined()
    const chosen = settings('headtts', { voice: 'af_bella' })
    expect(castVoice(chosen, presenter, false)).toBe(chosen)
  })

  it('leaves an avatar outside the cast as it was', () => {
    for (const mode of ['browser', 'headtts', 'local', 'pocket', 'remote'] as const) {
      const theirs = settings(mode)
      expect(castVoice(theirs, undefined, true)).toBe(theirs)
    }
  })
})

describe('Locus voices', () => {
  it('distinguishes each guide on one device and uses voices the configured engines support', async () => {
    const { LOCUS_SCENES } = await import('../../components/gallery/locusScenes')
    const { suggestedGuide } = await import('../../components/scene/environment/locus/personas')
    const { kokoroVoices, pocketVoices } = await import('../tts/voiceNames')
    const browser = new Map<string, string>()
    const local = new Set<string>()
    const head = new Set<string>()
    const pocket = new Set<string>()
    for (const { id } of LOCUS_SCENES) {
      const model = suggestedGuide(id)
      const voice = (mode: TTSMode) => sceneVoice(settings(mode, { pitch: 1, speed: 1 }), model, undefined, false, id)
      const device = voice('browser')
      const identity = [device.speed, device.profile?.pitch].join('/')
      if (browser.has(model)) expect(identity).toBe(browser.get(model))
      browser.set(model, identity)
      expect(device.recordings).toBeUndefined()
      expect(device.profile?.sample).toBeTruthy()
      const piper = voice('local').voice
      expect(Object.hasOwn(PATH_MAP, piper), piper).toBe(true)
      local.add(piper)
      const kokoro = voice('headtts').kokoro!
      expect(kokoroVoices.map(v => v.value)).toContain(kokoro)
      head.add(kokoro)
      const speech = voice('pocket')
      const speaker = speech.pocketTts?.voice
      expect(pocketVoices.map(v => v.value)).toContain(speaker)
      pocket.add(speaker + '/' + speech.speed)
    }
    for (const choices of [new Set(browser.values()), local, head, pocket]) expect(choices.size).toBe(8)
  })

  it('keeps speech choices across avatar changes, including custom tempo and pitch', () => {
    const theo = characterById('theo')!
    for (const mode of ['local', 'browser', 'headtts', 'remote', 'synthetic'] as const) {
      const voice = settings(mode, { voice: 'My speaker', speed: 0.92, pitch: 1.12 })
      expect(sceneVoice(voice, theo.source, undefined, false, 'orbit')).toBe(voice)
    }
    const pocket = settings('pocket', { pocketTts: { voice: 'marius', serverUrl: 'https://example.org' } })
    expect(sceneVoice(pocket, theo.source, undefined, false, 'orbit')).toBe(pocket)
    for (const mode of ['remote', 'synthetic'] as const) {
      const voice = settings(mode)
      expect(sceneVoice(voice, theo.source, undefined, false, 'orbit')).toBe(voice)
    }
    const browser = settings('browser', { speed: 1.22, pitch: 1.3, volume: 0.3 })
    expect(sceneVoice(browser, theo.source, undefined, true, 'orbit')).toMatchObject({ speed: 1.22, pitch: 1.3, volume: 0.3 })
    expect(sceneVoice(browser, greg.source, undefined, true, 'reef').recordings).toBeUndefined()
  })
})
