import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { defaultSTTConfig, type STTConfig } from './sttConfig'
import { useVoiceBlocked } from '../consent/remoteConsent'
import type { MicrophoneProblem } from '../vad/microphoneProblem'


interface STTPerformResult {
  text: string
  interrupt: number
  confidence: number
  spoken: boolean
  human: boolean
  comment: string
  rcounter: number
  bcounter: number
  final: boolean
  bargein: boolean
}

interface UseSTTServiceProps {
  config?: Partial<STTConfig>
  onPerform?: (result: STTPerformResult) => void
  onInterimTranscript?: (text: string) => void
  /** Speech will not be transcribed, because the recognizer was refused, has no microphone or does not work. */
  onDenied?: (problem: MicrophoneProblem) => void
}

/** How often in a row the recognizer may fail before the visitor is told. */
const patience = 3

interface SpeechRecognitionAlternative {
  transcript: string
  confidence: number
}

interface SpeechRecognitionResult {
  [index: number]: SpeechRecognitionAlternative
  isFinal: boolean
  length: number
}

interface SpeechRecognitionResultList {
  [index: number]: SpeechRecognitionResult
  length: number
}

interface SpeechRecognitionEventType {
  resultIndex: number
  results: SpeechRecognitionResultList
}

interface BaseSpeechRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  /** Stops without returning a result for what has been heard. */
  abort(): void
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: Event) => void) | null
  onresult: ((event: SpeechRecognitionEventType) => void) | null
}

interface ExtendedSpeechRecognition extends BaseSpeechRecognition {
  start2: () => void
  stop2: (drop?: boolean) => void
}

interface WindowWithSpeech extends Window {
  SpeechRecognition?: { new (): BaseSpeechRecognition }
  webkitSpeechRecognition?: { new (): BaseSpeechRecognition }
}

/** Whether speech can become text here: through a server, or through the browser's recognizer, which Firefox lacks. */
export function canTranscribe(remote: boolean): boolean {
  const { SpeechRecognition, webkitSpeechRecognition } = window as WindowWithSpeech
  return remote || Boolean(SpeechRecognition || webkitSpeechRecognition)
}

export interface RecognitionResult {
  text: string
  final: boolean
  confidence: number
}

/**
 * Collect every recognition result from `event.resultIndex` onward as trimmed
 * {text, final, confidence}. Pulled out of the onresult handler as a pure function so the
 * continuous-recognition contract — process ALL new results in each event, not just the first —
 * is unit-testable without a DOM or a live SpeechRecognition. (A prior `i < 1` loop bound
 * processed only index 0, silently dropping every finalized segment after the first in a
 * continuous session.)
 */
export function collectRecognitionResults(event: SpeechRecognitionEventType): RecognitionResult[] {
  const out: RecognitionResult[] = []
  for (let i = event.resultIndex; i < event.results.length; ++i) {
    const data = event.results[i]
    out.push({ text: data[0].transcript.trim(), final: data.isFinal, confidence: data[0].confidence || 1 })
  }
  return out
}

/**
 * Speech input through the browser's SpeechRecognition. On Chromium it sends the microphone audio to the
 * browser vendor's servers. With `config.remote` the app transcribes through its own server instead
 * (remoteStt.ts), and this service never makes or starts a recognizer.
 *
 * In the apps the recognizer's audio can reach whoever runs it, so it is not started until the person
 * has allowed that (remoteConsent.ts). On iOS the system asks that itself, with its own alert.
 */
export const useSTTService = ({
  config: configPartial = {},
  onPerform,
  onInterimTranscript,
  onDenied
}: UseSTTServiceProps = {}) => {
  const config = { ...defaultSTTConfig, ...configPartial }
  const [isListening, setIsListening] = useState(false)
  const [allowed, setAllowed] = useState(true)
  const [desired, setDesired] = useState(false)
  // True while the person has not allowed the recognizer to hear them.
  const blocked = useVoiceBlocked(false)

  const recognitionRef = useRef<ExtendedSpeechRecognition | null>(null)
  const rcounterRef = useRef(1)
  const bcounterRef = useRef(1)
  /** Set by discard(): results are ignored until a new session has started. */
  const droppedRef = useRef(false)
  const retryRef = useRef({ count: 0, timerId: 0 as number | undefined })
  // Until it has returned a word once, the recognizer may be one that never will: Android's web view has one even where
  // nothing answers behind it. It then ends every time with neither a word nor an error.
  const wordsRef = useRef({ known: false, awaited: false, missed: 0 })

  // The recognizer is made once and its handlers live as long as it does, while the caller passes new
  // callbacks on every render, closing over that render's settings and conversation. What the handlers call
  // and read is kept here, committed after each render, so a result always goes to the current ones.
  const latestRef = useRef({ allowed, desired, blocked, remote: config.remote, onPerform, onInterimTranscript, onDenied })
  useLayoutEffect(() => {
    latestRef.current = { allowed, desired, blocked, remote: config.remote, onPerform, onInterimTranscript, onDenied }
  })

  /** Whether the recognizer should be running now. */
  const wanted = useCallback(() => {
    const { allowed, desired, blocked, remote } = latestRef.current
    return allowed && desired && !blocked && !remote
  }, [])

  const clearRetry = useCallback(() => {
    if (retryRef.current.timerId) {
      clearTimeout(retryRef.current.timerId)
      retryRef.current.timerId = undefined
    }
  }, [])

  /** Transcribes no more until somebody tries again, and has the visitor told why. */
  const giveUp = useCallback((problem: MicrophoneProblem) => {
    Object.assign(wordsRef.current, { awaited: false, missed: 0 })
    setAllowed(false)
    latestRef.current.onDenied?.(problem)
  }, [])

  /** Somebody spoke, and no word came of it. Returns whether that was once too often. */
  const missWords = useCallback(() => {
    const words = wordsRef.current
    words.awaited = false
    if (++words.missed < patience) return false
    giveUp('speech-down')
    return true
  }, [giveUp])

  /** The VAD is certain that somebody is speaking, so the recognizer should have words for it. */
  const expectWords = useCallback(() => {
    const words = wordsRef.current
    if (words.known || !wanted()) return
    // It can also hang, and never end what it began before.
    if (words.awaited && missWords()) return
    words.awaited = true
  }, [wanted, missWords])

  const initRecognition = useCallback(() => {
    if (recognitionRef.current || latestRef.current.remote) return

    const windowWithSpeech = window as WindowWithSpeech

    if (!windowWithSpeech.webkitSpeechRecognition && !windowWithSpeech.SpeechRecognition) {
      console.error('STT: Speech recognition not supported in this browser')
      latestRef.current.onDenied?.('unsupported')
      return
    }

    const SpeechRecognitionClass = windowWithSpeech.SpeechRecognition || windowWithSpeech.webkitSpeechRecognition
    if (!SpeechRecognitionClass) {
      console.error('STT: Speech recognition constructor not found')
      return
    }

    const recognition = new SpeechRecognitionClass() as ExtendedSpeechRecognition

    recognition.lang = config.language
    recognition.continuous = config.continuous
    recognition.interimResults = true

    // Web Speech stops asynchronously. Calling start() before end throws and
    // strands the next turn if the browser takes longer than a retry timer.
    let phase: 'idle' | 'listening' | 'ending' = 'idle'
    let resumeOnEnd = false
    const start2 = () => {
      if (phase === 'ending') {
        resumeOnEnd = true
        return
      }
      if (phase === 'listening') return
      try {
        phase = 'listening'
        recognition.start()
        droppedRef.current = false
      } catch {
        phase = 'idle'
        giveUp('speech-down')
      }
    }

    const stop2 = (drop = false) => {
      resumeOnEnd = false
      if (phase !== 'listening' && !drop) return
      try {
        if (phase === 'listening') phase = 'ending'
        if (drop) recognition.abort()
        else recognition.stop()
      } catch {
        phase = 'idle'
      }
    }

    const scheduleRestart = (delayMs: number) => {
      clearRetry()
      if (!wanted()) return
      retryRef.current.timerId = window.setTimeout(() => {
        retryRef.current.timerId = undefined
        if (wanted()) start2()
      }, delayMs)
    }

    recognition.onerror = (event) => {
      if (droppedRef.current) return
      const errorType = (event as Event & { error?: string }).error

      stop2()

      // Decide backoff based on error type
      let delayMs = 200
      let shouldRestart = true

      switch (errorType) {
        case 'not-allowed':
        case 'service-not-allowed':
          // Permission denied or service not allowed – do not loop
          shouldRestart = false
          giveUp('speech-denied')
          break
        case 'audio-capture':
          // No microphone available
          shouldRestart = false
          giveUp('missing')
          break
        case 'language-not-supported':
          // It would answer the same however often it is asked.
          shouldRestart = false
          giveUp('speech-down')
          break
        case 'network':
          // Exponential backoff for transient network failures
          retryRef.current.count++
          delayMs = 200 * Math.pow(2, retryRef.current.count)
          // A browser may have a recognizer and no service behind it. "Listening" must not stand there for ever.
          if (retryRef.current.count >= patience || !navigator.onLine) {
            retryRef.current.count = 0
            shouldRestart = false
            giveUp('speech-down')
          }
          break
        case 'no-speech':
        case 'aborted':
        default:
          // Quick restart for benign/transient issues
          retryRef.current.count = 0
          delayMs = 200
          break
      }

      if (shouldRestart) scheduleRestart(delayMs)
      else clearRetry()
    }

    recognition.onstart = () => {
      if (phase === 'listening') setIsListening(true)
    }

    recognition.onend = () => {
      setIsListening(false)
      phase = 'idle'
      const resume = resumeOnEnd
      resumeOnEnd = false
      // With `resume` the next sentence has begun already, and what is awaited is a word of that one.
      if (!resume && wordsRef.current.awaited && missWords()) return
      if (resume && wanted()) start2()
    }

    recognition.onresult = (event: SpeechRecognitionEventType) => {
      // Dropped: a result after discard(), or still on its way when the app moved to remote transcription
      // or the person withdrew their consent.
      if (droppedRef.current || latestRef.current.remote || latestRef.current.blocked) return
      // It has started before it finds out that it cannot reach its service. Only a result shows that it can.
      retryRef.current.count = 0
      const results = collectRecognitionResults(event)
      if (results.some(({ text }) => text)) wordsRef.current = { known: true, awaited: false, missed: 0 }
      for (const { text, final, confidence } of results) {
        const comment = `User vocalization ${bcounterRef.current} final ${final}`

        const performResult: STTPerformResult = {
          text,
          interrupt: performance.now(),
          confidence,
          spoken: true,
          human: true,
          comment,
          rcounter: rcounterRef.current,
          bcounter: bcounterRef.current,
          final,
          bargein: true
        }

        latestRef.current.onPerform?.(performResult)

        if (!final) {
          latestRef.current.onInterimTranscript?.(text)
          bcounterRef.current++
        } else {
          latestRef.current.onInterimTranscript?.('')
          rcounterRef.current++
          bcounterRef.current = 1
        }
      }
      // Keep a continuous session open if the next phrase is already in flight.
      // A successful final needs no error backoff. Let the current event finish
      // and recheck the VAD gate before starting again, never before end.
      if (results.at(-1)?.final && phase === 'listening' && !droppedRef.current) {
        stop2()
        scheduleRestart(0)
      }
    }

    recognition.start2 = start2
    recognition.stop2 = stop2

    recognitionRef.current = recognition
  }, [wanted, clearRetry, giveUp, missWords, config.continuous, config.language])

  const updateListening = useCallback(() => {
    if (!recognitionRef.current) return

    if (allowed && desired && !blocked && !config.remote) {
      recognitionRef.current.start2()
    } else {
      recognitionRef.current.stop2()
    }
  }, [allowed, desired, blocked, config.remote])

  /**
   * Drops whatever the recognizer has heard and not yet reported, so it never becomes a turn. Chromium ignores
   * abort() after stop() and still returns a result, so results are also ignored until a new session starts.
   */
  const discard = useCallback(() => {
    droppedRef.current = true
    wordsRef.current.awaited = false
    const recognition = recognitionRef.current
    if (!recognition) return
    clearRetry()
    recognition.stop2(true)
  }, [clearRetry])

  const setAllowedState = useCallback((state: boolean) => {
    setAllowed(state)
  }, [])

  const setDesiredState = useCallback(
    (state: boolean) => {
      setDesired(state)
      if (state) {
        initRecognition()
      }
    },
    [initRecognition]
  )

  useEffect(() => {
    updateListening()
  }, [updateListening])

  // Moving to remote transcription ends the browser's recognizer, if one was already running, and so
  // does withdrawing consent for it.
  useEffect(() => {
    if (config.remote || blocked) discard()
  }, [config.remote, blocked, discard])

  useEffect(() => {
    return () => {
      clearRetry()
      const recognition = recognitionRef.current
      if (!recognition) return
      recognition.onstart = recognition.onend = recognition.onresult = recognition.onerror = null
      recognition.stop2()
      recognitionRef.current = null
    }
  }, [clearRetry])


  const state = useMemo(() => ({
    isListening,
    allowed,
    desired
  }), [isListening, allowed, desired])

  const actions = useMemo(
    () => ({
      setAllowed: setAllowedState,
      setDesired: setDesiredState,
      startListening: () => setDesiredState(true),
      stopListening: () => setDesiredState(false),
      expectWords,
      discard
    }),
    [setAllowedState, setDesiredState, expectWords, discard]
  )

  return useMemo(
    () => ({
      state,
      actions
    }),
    [state, actions]
  )
}
