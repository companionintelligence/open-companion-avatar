import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AI_NOTICE, aiNoticeDue, aiNoticeTold, AppConfigState, AvatarState,
  initialAppConfig, LLMSettingsState, StageState, TTSSettingsState, sceneFor
} from '@ci-avatar/core'

import { ConsentStore } from '../../../packages/core/src/services/consent/remoteConsent'
import { __resetAudioGraph } from '../../../packages/core/src/services/tts/audioGraph'
import { createFakeMicrophone, createFakeVad, deferred } from '../../../packages/core/src/services/vad/micVad.fake'
import type { MicStreamHooks } from '../../../packages/core/src/services/vad/micVadController'
import { App } from './App'
import { rememberOnboarded } from './lib/onboardingFlag'

/**
 * The app as a visitor meets it: App with its real agent. What is faked is the 3D scene, the server
 * (a reply that the test streams), the browser's voice (it speaks until the test ends the sentence),
 * and the microphone with what listens to it: the speech detector and the browser's recognizer.
 */
vi.mock('../../../packages/core/src/components/scene/Viewport3D', () => ({ Viewport3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/Scene3D', () => ({ Scene3D: () => null }))
vi.mock('../../../packages/core/src/components/scene/avatar/AvatarModel', () => ({ AvatarModel: () => null }))
vi.mock('../../../packages/core/src/services/vad/vadAssets', () => ({ vadAssetPaths: () => ({}) }))
const loadDetector = vi.fn(async (streams: MicStreamHooks) => createFakeVad(streams))
vi.mock('../../../packages/core/node_modules/@ricky0123/vad-web', () => ({
  MicVAD: { new: (streams: MicStreamHooks) => loadDetector(streams) }
}))

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
/** Longer than two polls of the app's voice sensor. */
const settle = () => wait(250)

// ---- The server ------------------------------------------------------------

let replies: Array<ReadableStreamDefaultController<Uint8Array>> = []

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

  it('closes hands-free input on hide and leaves it off when the visitor returns', async () => {
    const mic = createFakeMicrophone()
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: mic.openStream } })
    giveTheBrowserAVoice()
    render(<App />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(mic.live()).toBe(1)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(mic.live()).toBe(0)
    hidden.mockReturnValue(false)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await settle()
    expect(mic.live()).toBe(0)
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

describe('Android Pocket voice', () => {
  // Keep the real playback queue. A cancelled Web Audio source fires ended too.
  class Source {
    onended: (() => void) | null = null
    connect() {}
    disconnect() {}
    start() { playing.push(this) }
    stop() { this.onended?.() }
  }
  let playing: Source[]
  const ears = vi.fn(async () => ({}))
  const native = vi.fn(async ({ op }: { op: string }) => op === 'speech' ? { data: btoa('\x00\x40'.repeat(1600)) } : {})

  beforeEach(() => {
    __resetAudioGraph()
    aiNoticeTold(-Infinity)
    playing = []
    ears.mockReset()
    native.mockClear()
    vi.stubGlobal('location', new URL('https://localhost/'))
    vi.stubGlobal('Capacitor', {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      Plugins: { PocketEars: { exchange: ears }, PocketNative: { exchange: native } }
    })
    vi.stubGlobal('AudioContext', class {
      state = 'running'
      currentTime = 0
      createBufferSource = () => new Source()
      createGain = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} })
      decodeAudioData = async () => ({ duration: 1 })
    })
    LLMSettingsState.set((now) => ({ ...now, llm_provider: 'pocket' }))
  })

  afterEach(() => {
    __resetAudioGraph()
    aiNoticeTold(-Infinity)
  })

  describe('idle detector loading', () => {
    const idle = vi.fn<(work: () => void) => number>(() => 41)
    const cancel = vi.fn()
    const stage = StageState.get()
    const ready = () => act(() => StageState.set({ ...stage, ready: true }))

    beforeEach(() => {
      loadDetector.mockClear()
      vi.stubGlobal('requestIdleCallback', idle.mockClear())
      vi.stubGlobal('cancelIdleCallback', cancel.mockClear())
    })

    afterEach(() => {
      act(() => StageState.set(stage))
    })

    it('loads only after stage readiness, reuses the detector on a mic tap and releases it on unmount', async () => {
      const open = vi.spyOn(navigator.mediaDevices, 'getUserMedia')
      const { unmount } = render(<App />)
      expect(idle).not.toHaveBeenCalled()
      ready()
      expect(idle).toHaveBeenCalledOnce()
      expect(loadDetector).not.toHaveBeenCalled()
      await act(async () => idle.mock.calls[0][0]())
      expect(loadDetector).toHaveBeenCalledOnce()
      const detector = await loadDetector.mock.results[0].value
      expect(detector.starts).toBe(0)
      expect(open).not.toHaveBeenCalled()
      expect(ears).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
      await settle()
      expect(loadDetector).toHaveBeenCalledOnce()
      expect(detector.starts).toBe(1)
      expect(open).toHaveBeenCalledOnce()
      unmount()
      await wait(0)
      expect(detector.destroyed).toBe(true)
      expect(detector.listening).toBe(false)
    })

    it('cancels a pending idle callback on unmount', () => {
      const { unmount } = render(<App />)
      ready()
      expect(idle).toHaveBeenCalledOnce()
      unmount()
      expect(cancel).toHaveBeenCalledWith(41)
      expect(loadDetector).not.toHaveBeenCalled()
    })

    it('skips detector loading if the page hides before the idle callback', async () => {
      render(<App />)
      ready()
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      await act(async () => idle.mock.calls[0][0]())
      expect(loadDetector).not.toHaveBeenCalled()
    })
  })

  it('takes final words from Android without opening WebView capture or a browser recognizer', async () => {
    const open = vi.spyOn(navigator.mediaDevices, 'getUserMedia')
    const listen = vi.spyOn(FakeRecognition.prototype, 'start')
    const prepare = vi.fn(async () => ({}))
    const start = vi.fn(async (_: { session: string }) => ({ ready: true }))
    const stop = vi.fn(async () => ({}))
    const remove = vi.fn()
    let voice!: (event: { session: string; turn: number; type: string; text?: string }) => void
    const addListener = vi.fn((_: string, listener: typeof voice) => {
      voice = listener
      return { remove }
    })
    vi.stubGlobal('Capacitor', {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      Plugins: {
        PocketEars: { exchange: ears }, PocketNative: { exchange: native },
        PocketMic: { prepare, start, stop, addListener }
      }
    })
    loadDetector.mockClear()
    AppConfigState.set({ ...initialAppConfig, autoSubmitEnabled: false })
    const { unmount } = render(<App />)
    await settle()
    expect(prepare).toHaveBeenCalledOnce()
    expect(start).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(start).toHaveBeenCalledOnce()
    const { session } = start.mock.calls[0][0]
    act(() => playing[0].onended?.())
    await settle()
    act(() => {
      voice({ session, turn: 1, type: 'start' })
      voice({ session, turn: 1, type: 'confirmed' })
      voice({ session, turn: 1, type: 'end', text: 'tell me about the tape drives' })
    })
    await settle()
    expect(screen.getByDisplayValue('tell me about the tape drives')).toBeTruthy()
    expect(open).not.toHaveBeenCalled()
    expect(ears).not.toHaveBeenCalled()
    expect(listen).not.toHaveBeenCalled()
    expect(loadDetector).not.toHaveBeenCalled()
    unmount()
    expect(stop).toHaveBeenCalledWith({ session })
    expect(remove).toHaveBeenCalledOnce()
  })

  it('waits for a mic tap and plays the introduction while local dictation is still starting', async () => {
    const open = vi.spyOn(navigator.mediaDevices, 'getUserMedia')
    const listen = vi.spyOn(FakeRecognition.prototype, 'start')
    const ready = deferred()
    ears.mockImplementationOnce(async () => {
      await ready.promise
      return {}
    })
    render(<App />)
    await settle()
    expect(open).not.toHaveBeenCalled()
    expect(ears).not.toHaveBeenCalled()
    expect(playing).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(open).toHaveBeenCalledOnce()
    expect(ears).toHaveBeenCalledWith(expect.objectContaining({ op: 'warm' }))
    expect(listen).not.toHaveBeenCalled()
    expect(ConsentStore.get()).toEqual({ question: null, grants: [] })
    expect(native).toHaveBeenCalledWith(expect.objectContaining({ op: 'speech', question: AI_NOTICE }))
    expect(playing).toHaveLength(1)
    expect(aiNoticeDue()).toBe(true)
    ready.resolve()
    act(() => playing[0].onended?.())
    await settle()
    expect(aiNoticeDue()).toBe(false)
    expect(pill()).toBe('Listening')
  })

  it.each(['muted', 'stopped'])('leaves the disclosure due if the introduction is %s', async (outcome) => {
    if (outcome === 'muted') vi.stubGlobal('globalTTSVolume', 0)
    render(<App />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(playing).toHaveLength(1)
    if (outcome === 'muted') {
      act(() => playing[0].onended?.())
    } else {
      const stop = vi.spyOn(playing[0], 'stop')
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      expect(stop).toHaveBeenCalledOnce()
    }
    await settle()
    expect(aiNoticeDue()).toBe(true)
  })

  it('disarms on leaving Pocket and asks before using the system recognizer', async () => {
    const open = vi.spyOn(navigator.mediaDevices, 'getUserMedia')
    const listen = vi.spyOn(FakeRecognition.prototype, 'start')
    render(<App />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(open).toHaveBeenCalledOnce()

    act(() => LLMSettingsState.set((now) => ({ ...now, llm_provider: 'proxy' })))
    await settle()
    expect(AppConfigState.get().microphone).toBe(false)
    expect(ears).toHaveBeenCalledWith(expect.objectContaining({ op: 'close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tap to listen' }))
    await settle()
    expect(ConsentStore.get().question?.kind).toBe('audio')
    expect(open).toHaveBeenCalledOnce()
    expect(listen).not.toHaveBeenCalled()
  })
})
