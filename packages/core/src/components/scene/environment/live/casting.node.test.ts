import { describe, expect, it } from 'vitest'
import { AvatarOptions, isFeminineAvatar, isRocketboxAvatar } from '../../avatar/AvatarOptions'
import { castFiles, ensembleSkin } from '../dioramas/cast'
import { isDiorama } from '../environmentTypes'
import { SCENES } from '../scenes'
import { guestFor } from './guests'
import { castFor, hasJourney } from './sceneCast'

const face = (path: string) => path.split('/').at(-1)!.split('.')[0]

const journeys = SCENES.filter(hasJourney)

describe('casting the gallery', () => {
  it('gives each named performer one identity, even when they return in another story', () => {
    const people = new Map<string, string>()
    for (const { id, host } of journeys) {
      const [lead, partner] = castFor(id)!.people
      const guest = guestFor(id)
      const [a, b] = isDiorama(id)
        ? castFiles(id, '')
        : [host ?? AvatarOptions['Rocketbox Male 07'], AvatarOptions[partner.model as keyof typeof AvatarOptions]]
      for (const [name, model] of [
        [lead.name, a],
        [partner.name, b],
        [guest.name, AvatarOptions[guest.model]]
      ]) {
        expect(isRocketboxAvatar(model)).toBe(true)
        expect(model).not.toContain('Child')
        expect(people.get(name) ?? face(model)).toBe(face(model))
        people.set(name, face(model))
      }
    }
    expect(people.size).toBe(41)
    const identities = new Set(people.values())
    expect(identities.size).toBe(people.size)
    // The new professional uniforms supplement the existing detailed faces.
    for (const path of Object.values(AvatarOptions)) {
      if (isRocketboxAvatar(path) && path.endsWith('.hd.glb')) expect(identities.has(face(path)), path).toBe(true)
    }
  })

  it.each(journeys)('keeps a visitor’s selection distinct from the rest of the cast in $id', ({ id }) => {
    const guest = AvatarOptions[guestFor(id).model]
    const partner = castFor(id)!.people[1]
    const known = isDiorama(id)
      ? castFiles(id, '').slice(0, 2)
      : [AvatarOptions[partner.model as keyof typeof AvatarOptions]]
    for (const selected of [...known, guest]) {
      const crew = isDiorama(id) ? castFiles(id, selected).slice(0, 2) : [ensembleSkin(known[0], selected)]
      const actors = [selected, ...crew, ensembleSkin(guest, selected, crew)]
      expect(new Set(actors.map(face)).size).toBe(actors.length)
    }
  })

  it('avoids a matching face even if the visitor puts on a different outfit', () => {
    const plum = AvatarOptions['Rocketbox Female 09 Plum']
    const other = [AvatarOptions['Rocketbox Female 07'], AvatarOptions['Rocketbox Female 01 Rust']]
    const selected = AvatarOptions['Rocketbox Female 09']
    const substitute = ensembleSkin(plum, selected, other)
    expect(isFeminineAvatar(substitute)).toBe(true)
    expect([selected, ...other].map(face)).not.toContain(face(substitute))
    expect(ensembleSkin(plum, '/custom.glb')).toBe(plum)
  })
})
