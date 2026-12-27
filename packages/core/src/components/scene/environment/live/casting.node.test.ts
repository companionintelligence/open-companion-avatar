import { readFileSync } from 'node:fs'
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
  it('ships a usable local voice for every speaker in all 21 casts', () => {
    const voices = new Set<string>()
    for (const { id } of journeys) {
      const actors = [...castFor(id)!.people, guestFor(id)]
      expect(new Set(actors.map((actor) => actor.voice)).size, id).toBe(3)
      for (const { voice } of actors) voices.add(voice)
    }
    expect(voices.size).toBe(32)
    const assets = new URL('../../../../../../../apps/web/public/assets/cast-31m-a924866/', import.meta.url)
    for (const voice of voices) {
      expect(voice).toMatch(/^[A-Za-z]+(?:-[A-Za-z]+)*$/)
      const bytes = readFileSync(new URL(voice + '.safetensors', assets))
      const start = 8 + Number(bytes.readBigUInt64LE())
      const { speaker_wavs } = JSON.parse(bytes.toString('utf8', 8, start))
      expect(speaker_wavs, voice).toMatchObject({
        dtype: 'F32',
        shape: [1, 512, 125],
        data_offsets: [0, 256000]
      })
      expect(bytes.length - start, voice).toBe(256000)
    }
  })

  it('gives each named performer one identity, even when they return in another story', () => {
    const people = new Map<string, string>()
    for (const { id, host } of journeys) {
      const [lead, partner] = castFor(id)!.people
      const guest = guestFor(id)
      const [a, b] = isDiorama(id)
        ? castFiles(id, '')
        : [
            host ?? AvatarOptions[lead.model as keyof typeof AvatarOptions],
            AvatarOptions[partner.model as keyof typeof AvatarOptions]
          ]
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
    expect(people.size).toBe(53)
    const identities = new Set(people.values())
    expect(identities.size).toBe(people.size)
    // The new professional uniforms supplement the existing detailed faces.
    for (const path of Object.values(AvatarOptions)) {
      if (isRocketboxAvatar(path) && path.endsWith('.hd.glb'))
        expect(identities.has(face(path)), path).toBe(true)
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
