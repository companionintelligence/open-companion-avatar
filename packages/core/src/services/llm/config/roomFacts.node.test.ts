import { describe, expect, it } from 'vitest'
import { bay07 } from '../../../components/scene/environment/scenes/bay07'
import { machineRoom } from '../../../components/scene/environment/scenes/machineRoom'
import { roomFactById, roomFactFor, roomFacts, roomFactsFor } from './roomFacts'

describe('room guide sources', () => {
  it('has a unique, addressable label for every question', () => {
    expect(roomFacts.length).toBeGreaterThan(0)
    for (const fact of roomFacts) {
      const scene = [machineRoom, bay07].find(({ id }) => id === fact.sceneId)!
      expect(roomFactById(fact.id)).toBe(fact)
      expect(roomFactFor(fact.question, fact.sceneId)).toBe(fact)
      expect(fact.source).toContain(scene.label)
      expect(scene.stage.things.some(({ label }) => fact.source.includes(label))).toBe(true)
    }
    expect(roomFactById('__proto__')).toBeUndefined()
    expect(roomFactById()).toBeUndefined()
    expect(roomFactsFor()).toEqual([])
    expect(roomFactsFor('studio')).toEqual([])
  })

  it.each(['John', 'Jane', 'Jack', 'Sasha', 'June'])(
    'answers %s from the tape exhibit in one sentence',
    (name) => {
      const text = `${name}, what do the tape drives behind you do? Give me one short sentence.`
      const fact = roomFactFor(text, machineRoom.id)
      expect(fact?.source).toBe('Machine room · Tape unit')
      expect(fact?.answer).toMatch(/magnetic tape/)
      expect(fact?.answer.match(/[.!?]/g)).toHaveLength(1)
      expect(fact?.answer).not.toMatch(/Alto|Xerox/i)
    }
  )

  it('distinguishes objects and does not invent a hardware link', () => {
    expect(roomFactFor('Are these tape drives wired to the Xerox Alto?', machineRoom.id)?.answer).toContain(
      'doesn’t say they’re connected'
    )
    expect(roomFactFor('What do the other tape drives do?', bay07.id)?.title).toBe('Second tape bank')
    expect(roomFactFor('What do the tape drives do?', bay07.id)?.title).toBe('Tape drives')
    expect(roomFactFor('Tell me about the Alto', bay07.id)).toBeUndefined()
    expect(roomFactFor('What is on the green screen?', machineRoom.id)).toBeUndefined()
    expect(roomFactFor('Could you explain the punch cards?', machineRoom.id)?.title).toBe('Punch cards')
  })

  it.each([
    'Walk to the tape drives',
    'Show me the tape drives',
    'Pick up the punch cards',
    'Spin the tape unit and tell me about it',
    'What do tape drives cost?',
    'What are my cards for?',
    'What do you remember about my computer?',
    'What is on my screen?',
    'What does the green screen in my office mean?',
    'Tell me about the tape drives and my account',
    'What about the tapestries?',
    'What are the amber lights? I need help',
    'I don’t want to live any more. What is the Xerox Alto?'
  ])('leaves other requests alone: %s', (question) => {
    for (const scene of [machineRoom, bay07]) expect(roomFactFor(question, scene.id)).toBeUndefined()
  })
})
