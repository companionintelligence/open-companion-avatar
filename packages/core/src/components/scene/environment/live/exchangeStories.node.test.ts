import { describe, expect, it } from 'vitest'
import { SCENES } from '../scenes'
import { hasJourney } from './episodes'
import { exchangeFor, exchangeStories } from './exchangeStories'
import { guestFor } from './guests'
import { castFor } from './sceneCast'

const worlds = SCENES.filter(hasJourney)
const stories = Object.values(exchangeStories)

it('pairs each of the 21 worlds with its own object, door and exchange', () => {
  expect(worlds).toHaveLength(21)
  expect(Object.keys(exchangeStories).sort()).toEqual(worlds.map(({ id }) => id).sort())
  for (const field of ['title', 'object', 'door'] as const) {
    expect(new Set(stories.map((s) => s[field])).size, field).toBe(worlds.length)
  }
  const lines = stories.flatMap(({ lead, reply, paired, finish }) => [lead, reply, paired, finish])
  expect(new Set(lines).size).toBe(4 * worlds.length)
})

it('does not stage a fallback scene for an unknown world', () => {
  for (const id of ['', 'unknown', 'constructor', '__proto__', 'toString']) expect(exchangeFor(id)).toBeUndefined()
})

describe.each(worlds)('$id exchange', ({ id }) => {
  const story = exchangeStories[id]
  it('supplies a labelled prop, matching door and valid colour for the scene', () => {
    expect(exchangeFor(id)).toBe(story)
    expect(story.title).toMatch(/^[A-Z][^.:;!?]{3,39}$/)
    expect(story.object).toMatch(/^[a-z][a-z -]{2,25}$/)
    expect(story.door).toMatch(/ (door|hatch)$/)
    expect(Number.isInteger(story.tint)).toBe(true)
    expect(story.tint).toBeGreaterThanOrEqual(0)
    expect(story.tint).toBeLessThanOrEqual(0xffffff)
  })

  it('keeps all four contact cues short, speakable and independent of the cast names', () => {
    const partner = castFor(id)!.people[1]
    const guest = guestFor(id)
    expect(partner.name).not.toBe(guest.name)
    for (const line of [story.lead, story.reply, story.paired, story.finish]) {
      expect(line.trim()).toBe(line)
      expect(line.length, line).toBeLessThanOrEqual(78)
      expect(line).not.toMatch(/[<>*{}\n\r:;]/)
      expect(line).toMatch(/[.!?]$/)
      const words = line.toLowerCase().split(/[^a-z]+/)
      for (const person of [partner, guest]) expect(words).not.toContain(person.name.toLowerCase())
    }
  })
})
