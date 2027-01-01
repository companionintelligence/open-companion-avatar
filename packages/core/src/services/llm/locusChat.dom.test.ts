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
