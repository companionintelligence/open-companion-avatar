import { afterEach, describe, expect, it, vi } from 'vitest'
import { characterFor, characterName, portraitOf, sceneVoice } from '../../services/characters'
import { rolePrompt } from '../../services/llm/config/guide'
import { defaultTTSConfig } from '../../services/tts/ttsConfig'
import { changeFace, isDesign, roles, shuffle, start, voices } from './design'
import { deleteAvatar, latestModel, library, libraryKey, saveAvatar, savedAvatar } from './library'

afterEach(() => {
  vi.restoreAllMocks()
  library.set([])
  localStorage.removeItem(libraryKey)
})

describe('Personal avatars', () => {
  it('keeps the chosen character and voice through edits, with an independent copy', () => {
    const design = { ...start, name: 'Zoë Li', role: 'Coach', voice: 'Emma' } as const
    const first = saveAvatar(design, 'data:image/jpeg;base64,YQ==')
    const copy = saveAvatar(design)
    expect(characterFor(first)?.voice).toEqual(voices.Emma)
    const settings = { ...defaultTTSConfig, mode: 'headtts' as const, voice: '' }
    expect(sceneVoice(settings, first, undefined, false).kokoro).toBe('bf_emma')
    expect(sceneVoice({ ...settings, voice: 'af_heart' }, first, undefined, true).voice).toBe('af_heart')
    expect(rolePrompt(undefined, first)).toContain('Zoë Li, ' + roles.Coach)
    expect(portraitOf(first)).toMatch(/^data:image\/jpeg/)
    expect(characterName(copy)).toBe(design.name)
    const updated = saveAvatar({ ...design, name: 'Elle' }, undefined, first)
    expect(updated).not.toBe(first)
    expect(latestModel(first, 'fallback')).toBe(updated)
    expect(characterName(updated)).toBe('Elle')
    expect(library.get()).toHaveLength(2)
    expect(() => saveAvatar(design, undefined, first)).toThrow('changed')
    deleteAvatar(updated)
    expect(latestModel(first, 'fallback')).toBe('fallback')
    expect(savedAvatar(updated)).toBeUndefined()
    expect(savedAvatar(copy)?.design).toEqual(design)
    expect(JSON.parse(localStorage.getItem(libraryKey)!)).toEqual([{ source: copy, design }])
  })

  it('leaves the last good design in place if the device is out of space', () => {
    const key = saveAvatar(start)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => saveAvatar({ ...start, name: 'New' }, undefined, key)).toThrow('storage')
    expect(savedAvatar(key)?.design).toEqual(start)
    expect(() => deleteAvatar(key)).toThrow('storage')
    expect(library.get()).toHaveLength(1)
  })

  it('drops malformed entries and never displays remote portraits from storage', () => {
    const source = saveAvatar(start)
    localStorage.setItem(
      libraryKey,
      JSON.stringify([
        null,
        { source, design: start, portrait: 'https://invalid.example/picture.jpg' },
        { source, design: { ...start, face: 'https://invalid.example/model.glb' } },
        { source: 'file.glb', design: start }
      ])
    )
    const id = saveAvatar(start)
    expect(library.get().map((a) => a.source)).toEqual([id])
  })

  it('switches compatible parts together and keeps the identity when shuffling', () => {
    const second = changeFace(start, 'Noor')
    expect(isDesign(second)).toBe(true)
    expect(changeFace(second, 'Toby').outfit).toBe(second.outfit)
    expect(isDesign(changeFace(second, 'Brit'))).toBe(true)
    const shuffled = shuffle(second)
    expect(isDesign(shuffled)).toBe(true)
    expect(shuffled).toMatchObject({ name: second.name, role: second.role, voice: second.voice })
  })

  it.each([
    { name: '' },
    { name: '<script>' },
    { name: 'a'.repeat(33) },
    { face: 'Greg' },
    { face: 'unknown' },
    { voice: '__proto__' },
    { role: 'constructor' },
    { skin: 8 },
    { glasses: 1 },
    { jaw: -101 },
    { height: 0.5 },
    { build: NaN },
    { top: 'url(https://example.com/)' },
    { photo: 'x' },
    { fit: null },
    { fit: { pixels: 'https://example.org/face.png' } },
    { fabric: 'invalid' },
    { breeze: -1 },
    { breeze: 101 },
    { cape: 'yes' },
    { version: 2 }
  ])('rejects an invalid design %j', (patch) => {
    expect(isDesign({ ...start, ...patch })).toBe(false)
  })
})
