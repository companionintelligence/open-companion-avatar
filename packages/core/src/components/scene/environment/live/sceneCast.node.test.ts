import { describe, expect, it, vi } from 'vitest'
import { SCENES } from '../scenes'
import {
  addressed,
  availableBeats,
  castFor,
  hasJourney,
  keepTurns,
  prepareTurn,
  readTurn,
  recall,
  remember,
  type Memory
} from './sceneCast'
import { companionWalk } from './performance'
import { free } from '@ci-avatar/engine/walk'

const casts = SCENES.filter(hasJourney)
const quiet = { using: [], seated: false, carrying: undefined, busy: false, gesturing: false }
const empty = (): Memory => ({ notes: ['', ''], turns: [] })

describe('live gallery', () => {
  it('keeps a live pair and an outing in every gallery scene', () => {
    expect(SCENES).toHaveLength(21)
    expect(casts).toEqual(SCENES)
    expect(SCENES.filter((scene) => !castFor(scene.id))).toEqual([])
  })

  it('has two speaking parts in each and gives recurring characters consistent voices', () => {
    const roles = new Map<string, string>()
    for (const scene of casts) {
      const cast = castFor(scene.id)!
      expect(cast.people).toHaveLength(2)
      expect(cast.people[0].name).not.toBe(cast.people[1].name)
      for (const actor of cast.people) {
        expect(actor.personality.length).toBeGreaterThan(60)
        expect(roles.get(actor.name) ?? actor.voice).toBe(actor.voice)
        roles.set(actor.name, actor.voice)
      }
    }
    expect(roles.size).toBe(32)
    expect(new Set(roles.values()).size).toBe(roles.size)
    expect(castFor('constructor')).toBeUndefined()
  })

  it.each(casts)('has grounded actions and a second walker on clear floor in $id', (scene) => {
    const cast = castFor(scene.id)!
    const { start, floor, things } = scene.stage
    const walk = companionWalk(floor, start, 1)
    expect(walk).toBeDefined()
    const first = walk!(start, 0.016)
    expect(free(first, floor)).toBe(true)
    const request = prepareTurn(scene, cast, quiet, empty(), '', 'continue', false, '', 0)
    expect(request.choices.length).toBeGreaterThan(0)
    const beats = availableBeats(scene, quiet)
    for (const key of request.choices) {
      const actions = beats.find((b) => b.key === key)!.actions
      expect(actions.length).toBeGreaterThan(0)
      for (const a of actions) if ('what' in a) expect(things.some((t) => t.id === a.what)).toBe(true)
    }
    for (const t of things.filter((t) => t.use)) {
      const key = 'start-' + t.id
      expect(beats.some((b) => b.key === key)).toBe(true)
      const active = availableBeats(scene, { ...quiet, using: [t.id] })
      expect(active.some((b) => b.key === 'stop-' + t.id)).toBe(true)
      expect(active.some((b) => b.key === key)).toBe(false)
      if (t.id === 'receiver') {
        expect(beats.find((b) => b.key === key)?.actions.map((a) => a.do)).toEqual(['fetch', 'use'])
        expect(request.choices).toEqual([key])
        expect(request.context).toContain(things.find((item) => item.id === 'parcel')!.label)
        const after = prepareTurn(scene, cast, { ...quiet, using: ['receiver'] }, empty(), '', 'continue', false, '', 1)
        expect(after.choices).toContain('start-searchlight')
        expect(after.choices).not.toContain('stop-receiver')
        const asked = prepareTurn(scene, cast, quiet, empty(), 'Show the light', 'visitor', false, '', 0)
        expect(asked.choices).toContain('start-searchlight')
      }
    }
    expect(availableBeats(scene, { ...quiet, busy: true }).map((b) => b.key)).toEqual(['talk'])
  })

  it('remembers who was told a fact beyond six turns, ignores unrelated names and keeps storage per scene', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k),
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k)
    })
    try {
      const scene = casts.find((s) => s.id === 'tidewatch')!
      const cast = castFor(scene.id)!
      expect(addressed(cast.people, 'the kitchen')).toBeUndefined()
      const turn = {
        first: 1 as const,
        visitor: 'Kit, remember that I collect postcards.',
        lead: 'From which city?',
        reply: 'Tell us more.',
        action: 'talk'
      }
      let memory = remember(empty(), turn, cast)
      for (let i = 0; i < 9; i++) memory = remember(memory, { ...turn, visitor: 'Look at the sail' }, cast)
      keepTurns(scene.id, memory)
      expect(recall('kitchen')).toEqual(empty())
      expect(recall(scene.id).turns).toHaveLength(6)
      expect(memory.notes[0]).toBe('')
      const req = prepareTurn(scene, cast, quiet, recall(scene.id), 'Kit, what do I collect?', 'visitor', false, '', 0)
      expect(req.first).toBe(1)
      expect(req.anchor).toBe('You collect postcards.')
      expect(req.choices).toEqual(['talk'])
      expect(readTurn({ ...turn, lead: 'You collect shells.' }, req, '').lead).toBe(req.anchor)
      keepTurns(scene.id)
      expect(recall(scene.id)).toEqual(empty())
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps questions out of the two personal notes, even without speech punctuation', () => {
    const cast = castFor('tidewatch')!
    const say = (visitor: string) => ({
      visitor,
      first: 1 as const,
      lead: 'Yes.',
      reply: 'Okay.',
      action: 'talk'
    })
    let memory = remember(empty(), say('Call me Robin.'), cast)
    memory = remember(memory, say('Kit, my favourite colour is indigo.'), cast)
    const notes = ['The guest wants to be called Robin', "The guest's favourite colour is indigo"]
    expect(memory.notes).toEqual(notes)
    for (const question of [
      'What is my favourite colour?',
      'Kit, what is my favorite color',
      'Do you remember that I collect postcards?',
      'What did I ask you to call me last time',
      'Do you know what my name is now?',
      'What do you call me now?',
      'I remember that we painted it.'
    ]) {
      memory = remember(memory, say(question), cast)
      expect(memory.notes).toEqual(notes)
    }
    expect(remember(memory, say('Kit, please call me Ash.'), cast).notes).toEqual([
      notes[0],
      'The guest wants to be called Ash'
    ])
  })

  it('answers a question about a shared task from the stage, without leaking unrelated personal notes', () => {
    const scene = casts.find((s) => s.id === 'tidewatch')!
    const cast = castFor(scene.id)!
    const memory = remember(
      empty(),
      {
        visitor: 'Kit, remember that I collect postcards.',
        first: 1,
        lead: 'Postcards?',
        reply: 'Lovely.',
        action: 'talk'
      },
      cast
    )
    const state = { ...quiet, using: ['receiver'], placements: new Map([['parcel', 'receiver']]) }
    const recap = prepareTurn(scene, cast, state, memory, 'What did I help with?', 'visitor', false, '', 2)
    expect(recap.choices).toEqual(['talk'])
    expect(recap.context).not.toMatch(/postcard/i)
    expect(recap.context).toContain('Lamp at Signal post')
    expect(recap.context).toContain('Call the tide')
    const question = prepareTurn(scene, cast, state, memory, 'Kit, what do I collect?', 'visitor', false, '', 3)
    expect(question.anchor).toBe('You collect postcards.')
  })

  it('keeps visitor orders authoritative and rejects unknown commands, labels and markup', () => {
    const scene = casts.find((s) => s.id === 'kitchen')!
    const request = prepareTurn(
      scene,
      castFor(scene.id)!,
      quiet,
      empty(),
      'Nell, show the herbs',
      'visitor',
      true,
      '',
      0
    )
    expect(request.choices).toEqual(['talk'])
    const part = { action: 'talk', lead: 'Nell: Over here.', reply: 'Maya: Pick a sprig.' }
    expect(readTurn(part, request, '').reply).toBe('Pick a sprig.')
    for (const v of [
      { action: 'start-stove' },
      { action: 'delete' },
      { lead: '<audio>' },
      { reply: part.lead },
      { lead: 'x'.repeat(160) }
    ])
      expect(() => readTurn({ ...part, ...v }, request, '')).toThrow()
  })
})
