import { describe, expect, it } from 'vitest'
import { SCENES } from '../scenes'
import { hasJourney } from './episodes'
import { planStories, traditions } from './planStories'

const worlds = SCENES.filter(hasJourney)
const plans = Object.values(planStories).flat()

it('offers a different installation for each of the three pairs in all 21 worlds', () => {
  expect(worlds).toHaveLength(21)
  expect(Object.keys(planStories).sort()).toEqual(worlds.map(({ id }) => id).sort())
  expect(plans).toHaveLength(63)
  expect(new Set(plans.map((p) => p.title)).size).toBe(63)
  const lines = plans.flatMap(({ proposal, reply, challenge, together, contest }) => [
    proposal,
    reply,
    challenge,
    together,
    contest
  ])
  expect(new Set(lines).size).toBe(315)
})

describe.each(worlds)('$id installations', ({ id }) => {
  it('gives each proposal two distinct spoken replies and two different accounts of the finished work', () => {
    expect(planStories[id]).toHaveLength(3)
    for (const { title, proposal, reply, challenge, together, contest } of planStories[id]) {
      expect(title).toMatch(/^[A-Z][^.:;!?]{3,39}$/)
      expect(proposal).toMatch(/\?$/)
      expect(reply).not.toBe(challenge)
      expect(together).not.toBe(contest)
      for (const line of [proposal, reply, challenge, together, contest]) {
        expect(line.trim()).toBe(line)
        expect(line.length, line).toBeLessThanOrEqual(118)
        expect(line).not.toMatch(/[<>*{}\n\r:;]/)
        expect(line).toMatch(/[.!?]$/)
      }
    }
  })
})

it('keeps all 63 installations in use with a short, specific invitation to do something together', () => {
  expect(Object.keys(traditions).sort()).toEqual(Object.keys(planStories).sort())
  const invitations = Object.values(traditions).flat()
  expect(invitations).toHaveLength(63)
  expect(new Set(invitations).size).toBe(63)
  for (const invite of invitations) {
    expect(invite).toMatch(/^[A-Z][^<>*{}\n\r:;?]{4,102}\?$/)
  }
})
