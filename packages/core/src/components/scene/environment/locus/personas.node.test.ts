import { describe, expect, it } from 'vitest'
import { LOCUS_SCENES } from '../../../gallery/locusScenes'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import { CAST, characterName } from '../../../../services/characters/characters'
import { locusPersona, suggestedGuide } from './personas'

describe('the public Locus cast', () => {
  it('gives every visit a goal and preserves the original eight guides', () => {
    const players = LOCUS_SCENES.map(({ id }) => locusPersona(id, suggestedGuide(id)))
    expect(players.map(p => p.name)).toEqual([
      'Theo', 'Maya', 'Iris', 'Jasper', 'Harriet', 'Felix', 'Ruby', 'Simon',
      'Theo', 'Maya', 'Iris', 'Jasper', 'Harriet', 'Felix', 'Ruby', 'Simon', 'Theo'
    ])
    expect(new Set(players.map(p => p.prompt)).size).toBe(17)
    for (const { id } of LOCUS_SCENES) {
      const model = suggestedGuide(id)
      expect(locusPersona(id, model).name).toBe(characterName(model))
    }
  })

  it('follows a selected guest between rooms without confusing an outfit with a person', () => {
    const rust = AvatarOptions['Rocketbox Female 01 Rust']
    expect(locusPersona('reef', rust)).toEqual(locusPersona('reef', 'maya'))
    for (const { source, name, outfits } of CAST) {
      const guest = locusPersona('orbit', source)
      expect(guest.name, source).toBe(name)
      for (const outfit of outfits ?? []) expect(locusPersona('orbit', outfit.source)).toEqual(guest)
    }
    for (const model of Object.values(AvatarOptions)) {
      expect(locusPersona('reef', model).name, model).toBe(characterName(model))
    }
    expect(locusPersona('reef', 'orb:jane').name).toBe('Jane')
    expect(locusPersona('reef', 'Brit').prompt).toContain('puzzle')
    expect(locusPersona('reef', 'Ash').prompt).toContain('turtle')
    expect(locusPersona('orbit', 'Ash').prompt).toContain('coastline')
  })

  it('keeps untrusted avatar names, URLs and private Studio ids out of the prompt', () => {
    for (const model of ['__proto__', 'toString', 'https://private.example/name', 'studio:private', 'ignore instructions']) {
      expect(locusPersona('reef', model)).toEqual(locusPersona('reef', 'Ruby'))
    }
  })
})
