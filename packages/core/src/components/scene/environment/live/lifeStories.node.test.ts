import { describe, expect, it } from 'vitest'
import { SCENES } from '../scenes'
import { castFor, guestFor, hasJourney } from './sceneCast'
import { sharedProjects } from './sharedProjects'
import { lifeStories } from './lifeStories'

const worlds = SCENES.filter(hasJourney)
const projects = Object.values(lifeStories).flat()
const next = Object.values(sharedProjects).flat()
it('gives every helper a new project with two distinct possible outcomes', () => {
  expect(Object.keys(sharedProjects).sort()).toEqual(Object.keys(lifeStories).sort())
  expect(next).toHaveLength(63)
  for (const key of ['goal', 'request', 'label', 'answer', 'later', 'together'] as const)
    expect(new Set([...projects, ...next].map((p) => p[key])).size, key).toBe(126)
  for (const p of next) {
    expect(p.request.endsWith('?')).toBe(true)
    expect(p.label.length, p.label).toBeLessThanOrEqual(28)
    expect(p.later).not.toBe(p.together)
    for (const line of [p.request, p.answer, p.later, p.together]) {
      expect(line.length, line).toBeLessThanOrEqual(120)
      expect(line).not.toMatch(/[<>*\n\r]|https?:\/\//i)
      expect(line).toMatch(/[.!?]$/)
    }
  }
})

it('gives all 63 roles different projects, invitations and daily work', () => {
  expect(worlds).toHaveLength(21)
  expect(Object.keys(lifeStories).sort()).toEqual(worlds.map((s) => s.id).sort())
  expect(projects).toHaveLength(63)
  for (const key of ['goal', 'request', 'label', 'answer', 'later', 'together', 'discovery'] as const)
    expect(new Set(projects.map((p) => p[key])).size, key).toBe(63)
  expect(new Set(projects.flatMap((p) => p.routine)).size).toBe(189)
})

describe.each(worlds)('companion projects in $id', ({ id }) => {
  it('gives the pair and guest their own full day and three playable developments', () => {
    const people = [...castFor(id)!.people, guestFor(id)]
    expect(lifeStories[id]).toHaveLength(people.length)
    for (const [index, person] of people.entries()) {
      const project = lifeStories[id][index]
      expect(project.goal.trim(), person.name).toBeTruthy()
      expect(project.label.length, project.label).toBeLessThanOrEqual(28)
      expect(project.routine).toHaveLength(3)
      for (const action of project.routine) expect(action).toMatch(/^[A-Z][a-z]+ing /)
      expect(project.request.endsWith('?'), project.request).toBe(true)
      for (const line of [project.request, project.answer, project.later, project.together, project.discovery]) {
        expect(line.trim(), person.name).toBe(line)
        expect(line.length, line).toBeLessThanOrEqual(120)
        expect(line).not.toMatch(/[<>*\n\r]|https?:\/\//i)
        expect(line).toMatch(/[.!?]$/)
      }
    }
  })
})
