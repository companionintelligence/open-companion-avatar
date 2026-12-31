import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AppConfigState,
  AvatarState,
  initialAppConfig,
  LLMSettingsState,
  STTSettingsState,
  TTSSettingsState,
  sceneFor
} from '@ci-avatar/core'

import type { SceneConfig } from '../../../packages/core/src/components/scene/sceneTypes'
import { createFakeMicrophone, createFakeVad } from '../../../packages/core/src/services/vad/micVad.fake'
import type { MicStreamHooks } from '../../../packages/core/src/services/vad/micVadController'
import { App } from './App'
import { rememberOnboarded } from './lib/onboardingFlag'

/**
 * The app as a visitor meets it: App with its real agent. What is faked is the 3D scene, the server
 * (a reply that the test streams), the browser's voice (it speaks until the test ends the sentence),
 * and the microphone with what listens to it: the speech detector and the browser's recognizer.
 */
const scene = vi.hoisted(() => ({ config: undefined as SceneConfig | undefined }))
vi.mock('../../../packages/core/src/components/scene/Viewport3D', () => ({
  Viewport3D: ({ sceneConfig }: { sceneConfig: SceneConfig }) => {
    scene.config = sceneConfig
    return null
  }
}))
vi.mock('../../../packages/core/src/components/scene/Scene3D', () => ({ Scene3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))
vi.mock('../../../packages/core/src/services/vad/vadAssets', () => ({ vadAssetPaths: () => ({}) }))
const detector = vi.hoisted(() => ({ speak: (): void => {}, hear: (_audio: Float32Array): void => {} }))
vi.mock('../../../packages/core/node_modules/@ricky0123/vad-web', () => ({
  MicVAD: {
    new: async (
      options: MicStreamHooks & { onSpeechRealStart: typeof detector.speak; onSpeechEnd: typeof detector.hear }
    ) => {
      detector.speak = options.onSpeechRealStart
      detector.hear = options.onSpeechEnd
      return createFakeVad(options)
    }
  }
}))

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
/** Longer than two polls of the app's voice sensor. */
const settle = () => wait(250)

// ---- The server ------------------------------------------------------------

let replies: Array<ReadableStreamDefaultController<Uint8Array>> = []
/** Each answers one recording. */
let transcripts: Array<(answer: Response) => void> = []

const send = (event: object) =>
  replies[replies.length - 1].enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))

/** Streams one sentence of the newest reply, of 20 letters or more. The full stop has it spoken at once. */
const stream = async (sentence: string) => {
  send({ type: 'chunk', content: sentence })
  send({ type: 'chunk', content: '.' })
  await settle()
}

const endReply = async () => {
  send({ type: 'done' })
  replies[replies.length - 1].close()
  await settle()
}

const fakeFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input)
  if (url.endsWith('/api/health')) return Promise.resolve(Response.json({ reachable: true }))
  if (url.endsWith('/api/chat')) {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        replies.push(controller)
        init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')))
      }
    })
    return Promise.resolve(new Response(body))
  }
  if (url.startsWith('/api/stt')) return new Promise((answer) => transcripts.push(answer))
  return Promise.reject(new Error(`unexpected request: ${url}`))
}

// ---- The browser's voice ---------------------------------------------------

class FakeUtterance {
  onstart: (() => void) | null = null
  onend: ((event: { elapsedTime: number }) => void) | null = null
  onerror: ((event: { error: string }) => void) | null = null
}

let speaking: FakeUtterance[] = []

/** On an iPhone it starts asleep: it drops what it is given, without a word, until it was used once inside a tap. */
const giveTheBrowserAVoice = ({ iPhone = false } = {}) => {
  let asleep = iPhone
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: iPhone ? 5 : 0 })
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  vi.stubGlobal('speechSynthesis', {
    get speaking() {
      return speaking.length > 0
    },
    pending: false,
    speak: (utterance: FakeUtterance) => {
      if (window.event?.type === 'click') asleep = false
      if (asleep) return
      speaking.push(utterance)
      // A browser says when the sound begins, a moment later.
      setTimeout(() => speaking[0] === utterance && utterance.onstart?.())
    },
    cancel: () => speaking.splice(0).forEach((utterance) => utterance.onerror?.({ error: 'canceled' })),
    getVoices: () => []
  })
}

/** The sentence being heard comes to its end. */
const finishSentence = async () => {
  speaking.shift()?.onend?.({ elapsedTime: 0 })
  await settle()
}

// ---- The browser's ear -----------------------------------------------------

class FakeRecognition {
  static last: FakeRecognition
  onresult: ((event: unknown) => void) | null = null
  constructor() {
    FakeRecognition.last = this
  }
  start() {}
  stop() {}
  abort() {}
}

// ---- The visitor -----------------------------------------------------------

/** What the status pill reads. */
const pill = () =>
  screen.getByRole('status', { name: /^(Tap to listen|Listening|Thinking|Speaking)$/ }).getAttribute('aria-label')

const ask = async (question: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: question } })
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  await settle()
}

/** Says it into the open microphone. The browser returns the words, first as a guess when they are not `final`. */
const say = async (words: string, { final = true } = {}) => {
  const heard = Object.assign([{ transcript: words, confidence: 1 }], { isFinal: final })
  act(() => FakeRecognition.last.onresult?.({ resultIndex: 0, results: [heard] }))
  await settle()
}

beforeEach(async () => {
  replies = []
  transcripts = []
  speaking = []
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  vi.stubGlobal('SpeechRecognition', FakeRecognition)
  // A phone: the controls start closed, so the pill is on screen.
  vi.stubGlobal('innerWidth', 390)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: createFakeMicrophone().openStream }
  })
  AppConfigState.set(initialAppConfig)
  localStorage.clear()
  rememberOnboarded()
  // A server that was checked here before, so the app chats with it at once.
  localStorage.setItem('ci_avatar_verified_connections', JSON.stringify([JSON.stringify(['proxy', '/api/chat', ''])]))
  LLMSettingsState.set((settings) => ({ ...settings, llm_provider: 'proxy', proxy_url: '/api/chat', proxy_model: '' }))
})

afterEach(() => {
  // Before the voice is taken away: the app silences it as it goes.
  cleanup()
  history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the status pill', () => {
  it('goes back to rest after a reply that made no sound', async () => {
    // As in the Android app's web view, which has no speechSynthesis.
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<App />)
    await settle()

    await ask('Hello')
    expect(pill()).toBe('Thinking')
    await stream('Hello, it is good to see you')
    expect(pill()).toBe('Thinking')
    await endReply()

    expect(pill()).toBe('Tap to listen')
  })

  it('reads Speaking until the last sentence of a slow reply has been heard', async () => {
    giveTheBrowserAVoice()
    render(<App />)
    await settle()

    await ask('Hello')
    await stream('Hello, it is good to see you')
    expect(pill()).toBe('Speaking')
    // The first sentence is over before the server has written the second.
    await finishSentence()
    expect(pill()).toBe('Speaking')
    await stream('What shall we talk about today')
    expect(pill()).toBe('Speaking')
    await endReply()
    expect(pill()).toBe('Speaking')
    await finishSentence()

    expect(pill()).toBe('Tap to listen')
  })

  it('follows a message sent over a reply that is still arriving', async () => {
    giveTheBrowserAVoice()
    render(<App />)
    await settle()

    await ask('Hello')
    await stream('Hello, it is good to see you')
    expect(pill()).toBe('Speaking')
    await ask('What can you do?')
    expect(pill()).toBe('Thinking')
    await stream('I can talk with you about anything')
    expect(pill()).toBe('Speaking')
    await endReply()
    await finishSentence()

    expect(pill()).toBe('Tap to listen')
  })

  it('goes back to Listening after a reply when the microphone was left on', async () => {
    giveTheBrowserAVoice()
    render(<App />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(pill()).toBe('Listening')

    await say('Hello')
    expect(pill()).toBe('Thinking')
    await stream('Hello, it is good to see you')
    expect(pill()).toBe('Speaking')
    await endReply()
    await finishSentence()

    expect(pill()).toBe('Listening')
  })

  it("follows the first reply on an iPhone, whose voice sleeps until it is used inside a tap", async () => {
    giveTheBrowserAVoice({ iPhone: true })
    render(<App />)
    await settle()

    await ask('Hello')
    await stream('Hello, it is good to see you')
    expect(pill()).toBe('Speaking')
    await endReply()
    await finishSentence()

    expect(pill()).toBe('Tap to listen')
  })
})

describe('a voice that cannot be turned into text', () => {
  const settings = STTSettingsState.get()
  afterEach(() => STTSettingsState.set(settings))
  const turnOn = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
  }

  it('leaves the microphone closed and says why, in a browser without a recognizer', async () => {
    // As in Firefox, with a server that transcribes nothing.
    vi.stubGlobal('SpeechRecognition', undefined)
    const open = vi.spyOn(navigator.mediaDevices, 'getUserMedia')
    render(<App />)
    await settle()
    await turnOn()

    expect(open).not.toHaveBeenCalled()
    expect(AppConfigState.get().microphone).toBe(false)
    expect(screen.getByRole('alert').textContent).toContain('This browser can’t turn speech into text.')
  })

  describe('by the server', () => {
    const lost = () => screen.queryByRole('alert')?.textContent?.includes('Your words couldn’t be turned into text.')
    const hear = async () => {
      act(() => detector.hear(new Float32Array(160)))
      await settle()
    }
    const answer = async (recording: number, response: Response) => {
      act(() => transcripts[recording](response))
      await settle()
    }
    const badGateway = () => new Response(null, { status: 502 })

    beforeEach(async () => {
      act(() => STTSettingsState.set((now) => ({ ...now, remote: true })))
      render(<App />)
      await settle()
      await turnOn()
    })

    it('is said when the server failed, and the microphone stays on for another try', async () => {
      expect(pill()).toBe('Listening')
      await hear()
      await answer(0, badGateway())
      expect(lost()).toBe(true)
      expect(pill()).toBe('Listening')
      fireEvent.click(screen.getByRole('button', { name: 'OK' }))
      expect(screen.queryByRole('alert')).toBeNull()

      await hear()
      await answer(1, badGateway())
      expect(lost()).toBe(true)
      act(() => detector.speak())
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('stays on screen when earlier words arrive after it, and with them a reply', async () => {
      // Without a voice the reply would bring a notice of its own.
      giveTheBrowserAVoice()
      await hear()
      await hear()
      await answer(1, badGateway())
      await answer(0, Response.json({ text: 'Hello there' }))
      expect(replies).toHaveLength(1)
      expect(lost()).toBe(true)
      await stream('Hello, it is good to see you')
      await endReply()
      expect(lost()).toBe(true)

      await ask('What can you do?')
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })
})

it('keeps the last reply on screen in the tour until the visitor says something', async () => {
  history.replaceState(null, '', '/?env=retrofutura')
  // Whose scene it is, is asked when the page loads, and this one has loaded already.
  AvatarState.set((now) => ({ ...now, selectedModel: sceneFor('retrofutura').host! }))
  giveTheBrowserAVoice()
  render(<App />)
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
  await settle()

  await say('Hello')
  await stream('Hello, it is good to see you')
  await endReply()
  await finishSentence()
  expect(pill()).toBe('Listening')
  // The captions are for the eyes. A screen reader is told the reply by ReplyAnnouncer.
  expect(screen.getByLabelText('June caption').textContent).toContain('Hello, it is good to see you.')

  await say('What is', { final: false })
  expect(screen.getByLabelText('You caption').textContent).toContain('What is')
  expect(screen.queryByLabelText('June caption')).toBeNull()
})

describe('a reply that nobody can hear', () => {
  const settings = TTSSettingsState.get()
  afterEach(() => TTSSettingsState.set(settings))

  // As in the Android app, whose web view has no speechSynthesis.
  const reply = async (sentence: string) => {
    await ask('Hello')
    await stream(sentence)
    await endReply()
  }
  const notice = () => screen.queryByRole('alert')?.textContent ?? ''

  it('is said to be there to read, once in a visit, with what to do to hear the next', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<App />)
    await settle()
    expect(notice()).toBe('')

    await reply('Hello, it is good to see you')
    expect(notice()).toContain('so this reply is text only')
    expect(notice()).toContain('choose a speech server in Settings')
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(notice()).toBe('')

    await reply('It is good to see you once more')
    expect(notice()).toBe('')
  })

  it('stays on the picture, where the chat of a phone is closed at first', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
    render(<App />)
    await settle()
    expect(screen.queryByRole('button', { name: 'Show Chat' })).not.toBeNull()
    await reply('Hello, it is good to see you')
    expect(screen.getByLabelText(/ caption$/).textContent).toContain('Hello, it is good to see you.')
  })

  it('stays on the picture of a small world too, in place of its story', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
    const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    const caption = () => screen.queryByLabelText(/ caption$/)?.textContent ?? ''
    const story = () => screen.queryByLabelText('Story dialogue')
    try {
      history.replaceState(null, '', '/?env=tidewatch')
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
      render(<App />)
      await settle()
      // What the scene does when a member of its cast speaks.
      act(() => scene.config?.diorama?.onLine?.({
        id: 'tidewatch', index: 0, total: 1, activation: false, speaker: 'Oscar', role: '', title: '', words: 'The tide turns.'
      }))
      expect(story()).not.toBeNull()

      await reply('Hello, it is good to see you')
      expect(caption()).toContain('Hello, it is good to see you.')
      expect(story()).toBeNull()

      // However long somebody takes over the notice, the reply it speaks of is still there afterwards.
      await later(20_000)
      expect(caption()).toContain('Hello, it is good to see you.')
      fireEvent.click(screen.getByRole('button', { name: 'OK' }))
      await later(4000)
      expect(caption()).toContain('Hello, it is good to see you.')

      await later(4000)
      expect(caption()).toBe('')
      expect(story()).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('is not spoken of once a server is to speak', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<App />)
    await settle()
    await reply('Hello, it is good to see you')
    expect(notice()).not.toBe('')

    act(() => TTSSettingsState.set((now) => ({ ...now, mode: 'remote' })))
    expect(notice()).toBe('')
  })

  it('is not what a phone with a voice says', async () => {
    giveTheBrowserAVoice({ iPhone: true })
    render(<App />)
    await settle()
    await reply('Hello, it is good to see you')
    await finishSentence()
    expect(notice()).toBe('')
    expect(screen.queryByLabelText(/ caption$/)).toBeNull()
  })
})

it("wakes the sound inside the visitor's first tap, which Safari on iPhone waits for", async () => {
  const contexts: Array<{ state: string }> = []
  class SafariAudioContext {
    state = 'suspended'
    constructor() {
      contexts.push(this)
    }
    resume() {
      if (window.event?.type === 'touchend') this.state = 'running'
      return Promise.resolve()
    }
  }
  vi.stubGlobal('AudioContext', SafariAudioContext)
  render(<App />)

  fireEvent.touchEnd(document.body)
  expect(contexts.map((context) => context.state)).toEqual(['running'])
})

it('keeps a reply on the picture when the device has no voice to say it with', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  giveTheBrowserAVoice()
  // As in the browser of a PICO headset, which takes a sentence and never begins it. The chat starts closed there.
  vi.spyOn(speechSynthesis, 'speak').mockImplementation(() => {})
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
  render(<App />)
  await settle()
  await ask('What can I say?')
  await stream('Ask me to come closer')
  await endReply()
  expect(screen.queryByLabelText(/ caption$/)).toBeNull()

  await act(() => vi.advanceTimersByTimeAsync(8_000))
  const caption = screen.getByLabelText(/ caption$/)
  expect(caption.textContent).toContain('Ask me to come closer.')
  // However long it is, all of it can be read.
  expect(caption.style).toMatchObject({ overflowY: 'auto', pointerEvents: 'auto' })
})

it('keeps iOS speech synthesis asleep on the first tap of a bundled recorded tour', async () => {
  history.replaceState(null, '', '/?env=retrofutura')
  const selected = AvatarState.get().selectedModel
  const previous = TTSSettingsState.get()
  try {
    vi.stubGlobal('location', new URL('capacitor://localhost/?env=retrofutura'))
    AvatarState.set((now) => ({ ...now, selectedModel: sceneFor('retrofutura').host! }))
    LLMSettingsState.set((now) => ({ ...now, llm_provider: 'script' }))
    TTSSettingsState.set({ ...previous, mode: 'browser', voice: '' })
    giveTheBrowserAVoice({ iPhone: true })
    const speak = vi.spyOn(speechSynthesis, 'speak')
    render(<App />)
    await settle()
    fireEvent.touchEnd(document.body)
    fireEvent.click(document.body)
    expect(speak).not.toHaveBeenCalled()

    act(() => TTSSettingsState.set({ ...previous, mode: 'browser', voice: 'custom' }))
    await settle()
    fireEvent.click(document.body)
    expect(speak).toHaveBeenCalledTimes(1)
  } finally {
    cleanup()
    AvatarState.set((now) => ({ ...now, selectedModel: selected }))
    TTSSettingsState.set(previous)
  }
})
