import { describe, expect, it } from 'vitest'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import { castFiles } from '../dioramas/cast'
import { isDiorama, type JourneyId } from '../environmentTypes'
import { SCENES } from '../scenes'
import { hasJourney } from './episodes'
import { guestFor } from './guests'
import { castFor } from './sceneCast'
import { rivalFinales, visitStories } from './visitStories'

const worlds = SCENES.filter(hasJourney)
const stories = Object.values(visitStories)

function cast(id: JourneyId) {
  const [lead, partner] = castFor(id)!.people
  const guest = guestFor(id)
  const [a, b] = isDiorama(id)
    ? castFiles(id, '')
    : [
        worlds.find((w) => w.id === id)?.host ?? AvatarOptions[lead.model as keyof typeof AvatarOptions],
        AvatarOptions[partner.model as keyof typeof AvatarOptions]
      ]
  return {
    names: [lead.name, partner.name, guest.name],
    voices: [lead.voice, partner.voice, guest.voice],
    models: [a, b, AvatarOptions[guest.model]].map((file) => file.split('/').at(-1)!.split('.')[0])
  }
}

it('connects all 21 worlds in a single round trip with one inbound and one outbound visit each', () => {
  const ids = worlds.map(({ id }) => id).sort()
  expect(ids).toHaveLength(21)
  expect(Object.keys(visitStories).sort()).toEqual(ids)
  expect(Object.keys(rivalFinales).sort()).toEqual(ids)
  expect(stories.map(({ to }) => to).sort()).toEqual(ids)
  const seen = new Set<JourneyId>()
  let current: JourneyId = 'kitchen'
  while (seen.size < worlds.length) {
    expect(seen.has(current), current).toBe(false)
    seen.add(current)
    current = visitStories[current].to
  }
  expect(current).toBe('kitchen')
  expect([...seen].sort()).toEqual(ids)
})

it('gives each of the 84 stops and 21 alternative finales its own title and five distinct lines', () => {
  const stops = [...stories.flatMap(({ stops }) => stops), ...Object.values(rivalFinales)]
  expect(stops).toHaveLength(105)
  expect(new Set(stops.map(({ title }) => title)).size).toBe(105)
  const dialogue = stops.flatMap(({ invite, accept, dare, together, contest }) => [
    invite,
    accept,
    dare,
    together,
    contest
  ])
  expect(new Set(dialogue).size).toBe(525)
})

describe.each(worlds)('$id visits', ({ id }) => {
  const { to, stops } = visitStories[id]
  const source = cast(id)
  const destination = cast(to)

  it('keeps visiting friends distinct from every local and from the visitor on the other route', () => {
    for (const key of ['names', 'models', 'voices'] as const) {
      expect(new Set([...source[key], ...destination[key]]).size, key).toBe(6)
    }
    const onward = cast(visitStories[to].to)
    expect(new Set([...source.names, ...onward.names]).size).toBe(6)
  })

  it('returns the same pair to the destination with different invitations and results when they are rivals', () => {
    const finale = rivalFinales[id]
    expect(finale.invite).toContain(source.names[1])
    expect(finale.invite).not.toBe(stops[3].invite)
    expect(finale.together).not.toBe(stops[3].together)
    expect(finale.contest).not.toBe(stops[3].contest)
  })

  it('alternates local hosts and names the visiting partner in each invitation', () => {
    expect(stops).toHaveLength(4)
    const [a, b] = [source.names[1], destination.names[1]]
    for (const [index, scene] of [...stops, rivalFinales[id]].entries()) {
      const { title, invite, accept, dare, together, contest } = scene
      expect(Object.keys(scene).sort()).toEqual(['accept', 'contest', 'dare', 'invite', 'title', 'together'])
      expect(title).toMatch(/^[A-Z][^.:;!?]{3,39}$/)
      expect(invite).toContain(index === 0 || index === 2 ? b : a)
      expect(invite).toMatch(/\byou\b.*\?$/i)
      expect(accept).not.toBe(dare)
      expect(together).not.toBe(contest)
      for (const line of [invite, accept, dare, together, contest]) {
        expect(line.trim()).toBe(line)
        expect(line.length, line).toBeLessThanOrEqual(112)
        expect(line).not.toMatch(/[<>*{}\n\r:;]/)
        expect(line).toMatch(/[.!?]$/)
      }
    }
  })
})
