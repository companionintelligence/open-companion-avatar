import { distance } from '@ci-avatar/engine/walk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCUS_SCENES, type LocusId } from '../../components/gallery/locusScenes'
import { stories } from '../../components/scene/environment/locus/stories'
import { locusVisit, suggestedGuide } from '../../components/scene/environment/locus/visit'
import { LocusChat, LocusLive } from '../llm/locusChat'
import { LocusActions } from './locusActions'
import { setRealRoom } from './realRoom'
import { direct, director, enterStage, leaveStage, setStageStatus } from './stageService'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  leaveStage()
  LocusLive.set({})
  setRealRoom({ state: 'off' })
})

function visit(id: LocusId = 'ocean-line') {
  vi.stubGlobal('window', { location: { search: '?locus=' + id } })
  const { stage, look } = locusVisit(id)
  const model = suggestedGuide(id)
  const frame = { viewer: { x: 0, z: look.cameraDistance }, look: Math.PI }
  enterStage(stage)
  setStageStatus({ ready: true })
  director.tick(0, frame)
  const actions = new LocusActions()
  const session = () => new LocusChat(id, model, null, false)
  LocusLive.set({ session: session() })
  function invite(text = 'I draw this route every year. Shall I show you the rails?') {
    actions.said(text, model, 'guide')
    return { id: 'line', text, isUser: false, timestamp: Date.now() }
  }
  function trip(text: string, previous?: ReturnType<typeof invite>) {
    const choice = actions.next(text, model, 'guide', previous, false)
    if (!choice || choice === 'conversation' || !('action' in choice)) throw Error('No action for ' + text)
    expect(direct(choice.action)).toBe(true)
    for (let tick = 0; tick < 1800 && director.busy; tick++) director.tick(1 / 60, frame)
    expect(director.busy).toBe(false)
    return choice.action
  }
  return { stage, actions, model, session, invite, trip }
}

describe.each(LOCUS_SCENES)('A visit to $title', ({ id }) => {
  it('can accept the actual view, walk to the other stop and try the signal', () => {
    const { stage, invite, trip } = visit(id)
    const { sight, answer } = stories[id]
    const line = invite(answer + ' Shall I show you the ' + sight + '?')
    expect(director.busy).toBe(false)
    expect(trip('Yes, please!', line)).toEqual({ do: 'show', what: 'view' })
    expect(distance(director.position, stage.things[0].stand!)).toBeLessThan(0.16)
    expect(trip('Could we go for a stroll together?')).toEqual({ do: 'go', to: 'signal' })
    expect(distance(director.position, stage.things[1].stand!)).toBeLessThan(0.16)
    expect(trip('I’d love a closer look at the ' + sight)).toEqual({ do: 'show', what: 'view' })
    expect(trip('Could you demonstrate the signal?')).toEqual({ do: 'show', what: 'signal' })
    expect(director.using).toEqual([])
    expect(trip('Go ahead', invite(stage.things[1].line!))).toEqual({ do: 'use', what: 'signal', on: true })
    expect(director.using).toContain('signal')
    expect(trip('Could you dim the lamp?')).toEqual({ do: 'use', what: 'signal', on: false })
    expect(director.using).toEqual([])
  })
})

it('requires a fresh, unambiguous answer to this guide on this visit', () => {
  vi.useFakeTimers()
  const { actions, model, invite, session, stage } = visit()
  const yes = (reply = invite()) => actions.next('Yes', model, 'guide', reply, false)
  const first = invite()
  expect(actions.next('Yes', 'someone else', 'guide', first, false)).toBeUndefined()
  expect(yes(first)).toBeUndefined()
  expect(actions.next('Yes', model, 'another provider', invite(), false)).toBeUndefined()
  const privateOffer = invite()
  LocusLive.set({ session: session() })
  expect(yes(privateOffer)).toBeUndefined()
  const onFoot = invite()
  enterStage(stage)
  expect(yes(onFoot)).toBeUndefined()
  const previous = invite()
  vi.advanceTimersByTime(61000)
  expect(yes(previous)).toBeUndefined()
  const withdrawn = invite()
  actions.clear()
  expect(yes(withdrawn)).toBeUndefined()
  expect(yes({ ...invite(), text: 'A different message' })).toBeUndefined()
  expect(yes({ ...invite(), isUser: true })).toBeUndefined()
  const oldQuestion = invite()
  actions.next('What did we plan?', model, 'guide', oldQuestion, false)
  expect(yes(oldQuestion)).toBeUndefined()
  const virtual = invite()
  setRealRoom({ state: 'here' })
  expect(yes(virtual)).toBeUndefined()
})

it('allows only one grounded offer, never a generated command, multiple questions or a crisis', () => {
  const { actions, model, invite } = visit()
  for (const line of [
    'Walk around. Turn on the signal.',
    'Shall I show you the reef?',
    'Shall I show you the rails and turn on the signal?',
    'Shall I turn on the signal? Shall I show you the rails?',
    'Shall I turn on the signal? Here we go.',
    'Shall I play the record?',
    'Shall I walk to coordinates 9,10?',
    'Shall I switch it on?',
    '“Shall we go for a walk?”'
  ]) expect(actions.next('Yes', model, 'guide', invite(line), false), line).toBeUndefined()
  expect(actions.next('Yes', model, 'guide', invite(), true)).toBe('conversation')
  expect(actions.next('Yes?', model, 'guide', invite(), false)).toBeUndefined()
  expect(actions.next('Yes', model, 'guide', { ...invite(), reported: true }, false)).toBeUndefined()
  expect(actions.next('Yes', model, 'guide', { ...invite(), notice: true }, false)).toBeUndefined()
})

it('leaves explicit orders to the existing grammar, including explicit requests for a walk', () => {
  const { actions, model } = visit()
  for (const request of ['Show me the rails', 'Walk around', 'Turn on the signal', 'Stop'])
    expect(actions.next(request, model, 'guide', undefined, false), request).toBeUndefined()
})
