import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AvatarOptions } from '../../components/scene/avatar/AvatarOptions'
import { AvatarState } from '../../components/scene/avatar/avatarState'
import { suggestedGuide } from '../../components/scene/environment/locus/personas'
import { aiNoticeTold } from '../safety/aiNotice'
import { StageState } from '../stage/stageService'
import { LocusChat, LocusLive, savedVisit } from './locusChat'
import { useLLMService } from './llmService'

const model = suggestedGuide('ocean-line')
const signal = () => new AbortController().signal
const initial = AvatarState.get()
const stage = StageState.get()
const post = vi.fn()
const line = 'Indigo would look good on the ferry.'
function begin(remember: boolean) {
  const session = new LocusChat('ocean-line', model, null, remember)
  LocusLive.set({ session })
  return session
}
beforeEach(() => {
  aiNoticeTold()
  history.replaceState(null, '', '?locus=ocean-line')
  AvatarState.set({ ...initial, selectedModel: model })
  vi.stubGlobal('fetch', post.mockImplementation(async () => Response.json({ line })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  post.mockReset()
  localStorage.clear()
  history.replaceState(null, '', '/')
  AvatarState.set(initial)
  StageState.set(stage)
  LocusLive.set({})
})

describe('A visitor’s conversation with one Locus guide', () => {
  it('uses the active signal, keeps urgent and identity replies local and never seeds another provider', async () => {
    const onResponse = vi.fn()
    const { result } = renderHook(() => useLLMService({
      config: { llm_provider: 'script', activation_state: 'demo-only' }, onResponse
    }))
    const say = async (text: string) => act(async () => {
      await result.current.actions.processUserInput({ text, final: true, interrupt: 1, human: true, bargein: false })
    })
    await say('Why does your sister take the ferry?')
    const session = begin(true)
    await say('Are you a human?')
    await say('I want to die')
    expect(post).not.toHaveBeenCalled()
    act(() => StageState.set({ ...stage, using: ['signal'] }))
    await say('I picked Indigo.')
    expect(onResponse).toHaveBeenLastCalledWith(expect.objectContaining({ breath: line, activationState: 'chat-only' }))
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ id: 'ocean-line', model, text: 'I picked Indigo.', lit: true, recent: [] })
    expect(savedVisit(session.key)).toEqual([{ visitor: 'I picked Indigo.', guide: line }])
    expect(JSON.stringify(result.current.state.messages)).not.toContain('Indigo')
  })

  it('persists only six completed exchanges when explicitly requested and isolates rooms, people and owners', async () => {
    const session = begin(true)
    for (let i = 0; i < 9; i++) await session.ask('choice ' + i, false, signal())
    const saved = savedVisit(session.key)!
    expect(saved.map(x => x.visitor)).toEqual([3, 4, 5, 6, 7, 8].map(n => 'choice ' + n))
    for (const other of [
      new LocusChat('ocean-line', suggestedGuide('reef'), null, true),
      new LocusChat('aurora', model, null, true),
      new LocusChat('ocean-line', model, 'other', true),
      new LocusChat('ocean-line', model, null, false)
    ]) {
      LocusLive.set({ session: other })
      await other.ask('New visit', true, signal())
      expect(JSON.parse(post.mock.lastCall![1].body).recent).toEqual([])
    }
    await begin(true).ask('What did I choose?', false, signal())
    expect(JSON.parse(post.mock.lastCall![1].body).recent).toEqual(saved)
    expect(post.mock.lastCall![1]).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  })

  it('recognises the same guide in a different outfit', () => {
    const regular = new LocusChat('reef', AvatarOptions['Rocketbox Female 01'], null, true)
    const rust = new LocusChat('reef', AvatarOptions['Rocketbox Female 01 Rust'], null, true)
    expect(regular.key).toBe(rust.key)
  })

  it('keeps ephemeral context until the guide leaves without writing browser data', async () => {
    const session = begin(false)
    await session.ask('Call it Indigo', false, signal())
    await session.ask('What name did I pick?', false, signal())
    expect(JSON.parse(post.mock.lastCall![1].body).recent).toHaveLength(1)
    expect(localStorage.getItem(session.key)).toBeNull()
    LocusLive.set({})
    await session.ask('Late turn', true, signal())
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('discards late, cancelled, oversized, limited and broken answers', async () => {
    const session = begin(true)
    const stop = new AbortController()
    const pending = session.ask('Indigo', false, stop.signal)
    stop.abort()
    expect(await pending).toEqual({})
    expect(post.mock.lastCall![1].signal.aborted).toBe(true)
    expect((await session.ask('x'.repeat(441), false, signal())).notice).toContain('440')
    expect(post).toHaveBeenCalledTimes(1)
    post.mockResolvedValueOnce(new Response('', { status: 429 }))
    expect((await session.ask('Indigo', false, signal())).notice).toContain('minute')
    post.mockResolvedValueOnce(Response.json({ line: '<wave>' }))
    expect((await session.ask('Indigo', false, signal())).notice).toContain('unavailable')
    const late = session.ask('Too late', false, signal())
    LocusLive.set({})
    expect(await late).toEqual({})
    expect(localStorage.getItem(session.key)).toBeNull()
  })
})

describe('The guide’s notebook', () => {
  it('remembers a corrected choice and a plan beyond the rolling history, only on opt-in', async () => {
    const session = begin(true)
    await session.ask('Save me a pink cup for my cocoa, please.', false, signal())
    await session.ask('I changed my mind. Use a yellow mug instead of the pink one for my cocoa.', false, signal())
    await session.ask('Next time let’s sketch the harbour together.', false, signal())
    session.hear('We turned on the signal.') // dialogue is not evidence
    for (let i = 0; i < 8; i++) await session.ask('How are you?', false, signal())
    await begin(false).ask('What did we plan?', false, signal())
    expect(JSON.parse(post.mock.lastCall![1].body).memory).toBeUndefined()
    await begin(true).ask('Which mug did I pick and what did we plan?', false, signal())
    const { memory, recent } = JSON.parse(post.mock.lastCall![1].body)
    expect(memory).toEqual({ notes: ['Use a yellow mug for my cocoa', 'Next time let’s sketch the harbour together'] })
    expect(JSON.stringify(recent)).not.toContain('mug')
    expect(localStorage.getItem(session.key)).not.toContain('pink')
    localStorage.removeItem(session.key)
    await begin(true).ask('Which mug?', false, signal())
    expect(JSON.parse(post.mock.lastCall![1].body).memory).toBeUndefined()
  })

  it('upgrades six-turn saves only when used, and never recreates a forgotten visit with an in-flight answer', async () => {
    const { key } = begin(true)
    const original = JSON.stringify([{ visitor: 'Call me June.', guide: line }])
    localStorage.setItem(key, original)
    await begin(false).ask('Hello', false, signal())
    expect(localStorage.getItem(key)).toEqual(original)
    const chat = begin(true)
    await chat.ask('Call me Sunny.', false, signal())
    expect(JSON.parse(localStorage.getItem(key)!).notes).toEqual(['Call me Sunny'])
    const pending = chat.ask('Remember this', false, signal())
    localStorage.removeItem(key)
    await pending
    expect(localStorage.getItem(key)).toBeNull()
  })
})

it('stores actual visits to the view and lamp and keeps the present state separate on returning', async () => {
  const { stories } = await import('../../components/scene/environment/locus/stories')
  const session = begin(true)
  session.hear(stories.reef.clue)
  session.hear(stories['ocean-line'].clue)
  session.hear(stories['ocean-line'].response)
  LocusLive.set({})
  await begin(true).ask('Where did we leave off?', false, signal())
  expect(JSON.parse(post.mock.lastCall![1].body)).toMatchObject({
    memory: { view: true, signal: true, notes: [] }, recent: [], lit: false
  })
})

it('bounds the notebook and ranks an older relevant fact ahead of newer unrelated ones', async () => {
  const session = begin(true)
  for (let i = 0; i < 9; i++) await session.ask('I like souvenir ' + i, false, signal())
  await session.ask('My favourite colour is violet.', false, signal())
  for (let i = 0; i < 18; i++) await session.ask('I enjoy trail ' + i, false, signal())
  await begin(true).ask('Which colour do I like? What else do you remember?', false, signal())
  const { memory } = JSON.parse(post.mock.lastCall![1].body)
  expect(memory.notes).toHaveLength(4)
  expect(memory.notes).toContain('My favourite colour is violet')
  const data = JSON.parse(localStorage.getItem(session.key)!)
  expect(data.notes).toHaveLength(24)
  expect(data.notes.join(' ')).not.toMatch(/Indigo|souvenir 0/)
})

it('sends choices and preferences for a recall question, not an unrelated story detail', async () => {
  const session = begin(true)
  await session.ask('Use a yellow mug instead of the pink one for my cocoa.', false, signal())
  await session.ask('I like cardamom.', false, signal())
  for (let i = 0; i < 7; i++) await session.ask('Which trail do your cousins take?', false, signal())
  await session.ask('Who gets the seat closest to the fire?', false, signal())
  expect(post.mock.lastCall![1].body).not.toMatch(/yellow|cardamom/)
  await begin(true).ask('Which mug did I choose, and which spice did I say I like?', false, signal())
  expect(JSON.parse(post.mock.lastCall![1].body).memory.notes).toEqual(['Use a yellow mug for my cocoa', 'I like cardamom'])
})
