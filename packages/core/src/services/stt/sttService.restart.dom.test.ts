import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSTTService } from './sttService'

/** A stop is asynchronous. Web Speech may still emit results before end. */
class Recognizer {
  static current: Recognizer
  onstart: (() => void) | null = null
  onend: (() => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onresult: ((event: unknown) => void) | null = null
  busy = false

  constructor() {
    Recognizer.current = this
  }

  start = vi.fn(() => {
    if (this.busy) throw new DOMException('Already started', 'InvalidStateError')
    this.busy = true
    this.onstart?.()
  })
  stop = vi.fn()
  abort = vi.fn()
  end() {
    this.busy = false
    this.onend?.()
  }
  report(...segments: [string, boolean][]) {
    const results = segments.map(([transcript, isFinal]) => Object.assign([{ transcript, confidence: 1 }], { isFinal }))
    this.onresult?.({ resultIndex: 0, results })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('SpeechRecognition', Recognizer)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function listen() {
  const onPerform = vi.fn()
  const { result, unmount } = renderHook(() => useSTTService({ config: { continuous: true }, onPerform }))
  act(() => result.current.actions.startListening())
  return { recognizer: Recognizer.current, actions: result.current.actions, onPerform, unmount }
}

it.each([0, 650])('resumes once at browser end after %i ms, including late end', (lag) => {
  const { recognizer, onPerform } = listen()
  act(() => {
    recognizer.report(['first', true], ['second', true])
    vi.advanceTimersByTime(lag)
  })
  expect(recognizer.start).toHaveBeenCalledOnce()
  expect(recognizer.stop).toHaveBeenCalledOnce()
  act(() => {
    recognizer.end()
    vi.advanceTimersByTime(1)
  })
  expect(recognizer.start).toHaveBeenCalledTimes(2)
  expect(onPerform.mock.calls.map(([result]) => result.text)).toEqual(['first', 'second'])
})

it('keeps an interim continuation in the same session', () => {
  const { recognizer } = listen()
  act(() => recognizer.report(['first', true], ['still talking', false]))
  expect(recognizer.stop).not.toHaveBeenCalled()
})

it('waits through a quick pause and restart, without losing the next turn', () => {
  const { recognizer, actions, onPerform } = listen()
  act(actions.stopListening)
  act(actions.startListening)
  expect(recognizer.start).toHaveBeenCalledOnce()
  act(() => {
    recognizer.report(['finishing the first turn', true])
    recognizer.end()
    vi.advanceTimersByTime(1)
    recognizer.report(['second turn', false])
  })
  expect(recognizer.start).toHaveBeenCalledTimes(2)
  expect(onPerform).toHaveBeenCalledTimes(2)
})

it.each(['stop', 'discard', 'unmount'])('cancels recovery on %s during a delayed end', (reason) => {
  const { recognizer, actions, unmount } = listen()
  act(() => {
    recognizer.report(['first', true])
    vi.advanceTimersByTime(250)
  })
  if (reason === 'unmount') unmount()
  else act(reason === 'stop' ? actions.stopListening : actions.discard)
  act(() => {
    recognizer.end()
    vi.advanceTimersByTime(1000)
  })
  expect(recognizer.start).toHaveBeenCalledOnce()
})

it('preserves network backoff even when end arrives early', () => {
  const { recognizer } = listen()
  act(() => {
    recognizer.onerror?.({ error: 'network' })
    recognizer.end()
    vi.advanceTimersByTime(399)
  })
  expect(recognizer.start).toHaveBeenCalledOnce()
  act(() => vi.advanceTimersByTime(1))
  expect(recognizer.start).toHaveBeenCalledTimes(2)
})
