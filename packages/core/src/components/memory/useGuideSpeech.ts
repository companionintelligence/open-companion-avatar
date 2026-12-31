import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Turn } from '../../services/memory/guideDialogue'
import {
  localVoices,
  playGuideReply,
  primeVoice,
  supportsVoiceDownloads,
  type GuideAudio
} from '../../services/memory/guidePlayback'
import { localQuestionSupported, listenLocally } from '../../services/memory/localQuestion'
import { loadOfflineSpeech, supportsOfflineSpeech } from '../../services/memory/offlineSpeech'
import { MOBILE_STORE_BUILD } from '../../services/tts/ttsConfig'

type Conversation = {
  current: () => boolean
  submit: (question: string, signal: AbortSignal) => Promise<Turn | undefined>
}
type Mode =
  | { live: true; interrupt?: boolean }
  | { dictate: (words: string) => void }
  | { read: Pick<Turn, 'guide' | 'answer'> }
type Phase = 'idle' | 'listening' | 'transcribing' | 'waiting' | 'reply' | 'pause'

const endChat =
  /^(?:(?:hey )?(?:oscar|june|iris)[, ]+)?(?:please )?(?:stop(?: listening| voice chat)?|end voice chat|mute(?: microphone)?)[.!?]*$/i
// A short acoustic gap keeps a phone speaker's last word out of the next question.
const settle = () => new Promise((resolve) => setTimeout(resolve, 350))

export function useGuideSpeech(conversation: Conversation) {
  const latest = useRef(conversation)
  useLayoutEffect(() => {
    latest.current = conversation
  })
  const active = useRef<AbortController | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [live, setLive] = useState(false)
  const [notice, setNotice] = useState('')
  const [caption, setCaption] = useState('')
  const [frame, setFrame] = useState<GuideAudio>()
  const [downloaded, setDownloaded] = useState(false)
  const [deviceVoice, setDeviceVoice] = useState(() => !!localVoices().length)
  const model = useRef<AbortController | null>(null)
  const [recognizer, setRecognizer] = useState<Awaited<ReturnType<typeof loadOfflineSpeech>>>()
  const [download, setDownload] = useState('')

  const stop = useCallback(() => {
    active.current?.abort()
    active.current = null
    setLive(false)
    setPhase('idle')
    setFrame(undefined)
    setCaption('')
    setNotice('')
  }, [])

  const unload = useCallback(() => {
    stop()
    model.current?.abort()
    model.current = null
    setRecognizer(undefined)
    setDownload('')
  }, [stop])

  useEffect(() => {
    const update = () => setDeviceVoice(!!localVoices().length)
    const hide = () => {
      if (document.hidden) unload()
    }
    const synth = window.speechSynthesis
    synth?.addEventListener?.('voiceschanged', update)
    update()
    const timer = window.setTimeout(update, 1200)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', unload)
    return () => {
      window.clearTimeout(timer)
      synth?.removeEventListener?.('voiceschanged', update)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', unload)
      unload()
    }
  }, [unload])

  async function load() {
    if (MOBILE_STORE_BUILD || !supportsOfflineSpeech() || document.hidden || !conversation.current()) return
    unload()
    const job = new AbortController()
    model.current = job
    setDownload('Preparing speech recognition…')
    try {
      const result = await loadOfflineSpeech(job.signal, (message) => {
        if (!job.signal.aborted) setDownload(message)
      })
      if (!job.signal.aborted) {
        setRecognizer(result)
        setDownload('')
      }
    } catch {
      if (!job.signal.aborted) {
        unload()
        setNotice('Could not load speech recognition. Check your connection or type instead.')
      }
    }
  }

  // One owner for dictation, read-aloud, and live turns. A cancelled task cannot
  // submit, change the next guide's captions, or reopen a microphone after Stop.
  async function run(mode: Mode) {
    stop()
    if (!conversation.current() || document.hidden) return
    const job = new AbortController()
    const { signal } = job
    active.current = job
    const current = () => !signal.aborted && !document.hidden && latest.current.current()
    const speak = async (turn: Pick<Turn, 'guide' | 'answer'>) => {
      setPhase('reply')
      setCaption('')
      await playGuideReply(turn, downloaded, {
        signal,
        progress: (text) => {
          if (current()) setCaption(text)
        },
        frame: (audio) => {
          if (!current()) return
          setFrame(audio)
          setCaption('')
        }
      })
    }
    const pause = async () => {
      setPhase('pause')
      await settle()
    }
    let failure = 'Could not speak. Check your device audio or try the speaker button again.'
    try {
      if ('read' in mode) {
        if (downloaded) primeVoice(true)
        await speak(mode.read)
        return
      }
      recognizer?.prime()
      if ('live' in mode) {
        if (!downloaded && !localVoices().length) {
          setDeviceVoice(false)
          setNotice('Choose a local English voice first.')
          return
        }
        primeVoice(downloaded)
        setLive(true)
        if (mode.interrupt) await pause()
      }
      while (current()) {
        failure = 'No local transcript. Check microphone access and on-device recognition, then try again or type.'
        setPhase('listening')
        const phrase = (
          recognizer
            ? await recognizer.listen(signal, {
                onProcessing: () => {
                  if (current()) setPhase('transcribing')
                }
              })
            : await listenLocally(signal, {
                onInterim: (words) => {
                  if (current()) setCaption(words)
                }
              })
        ).trim()
        if (!current()) return
        setCaption('')
        if (!phrase || phrase.length > 500) {
          setNotice('Try a shorter question or type instead.')
          return
        }
        if ('dictate' in mode) {
          mode.dictate(phrase)
          return
        }
        if (endChat.test(phrase)) {
          setNotice('Voice chat stopped.')
          return
        }
        failure = 'Voice chat paused. Check the last message before trying again.'
        setPhase('waiting')
        const turn = await latest.current.submit(phrase, signal)
        if (!current() || !turn) return
        failure = 'The reply is in the conversation. Check your device audio and tap its speaker to try again.'
        await speak(turn)
        if (current()) await pause()
      }
    } catch {
      if (current()) setNotice(failure)
    } finally {
      if (active.current === job) {
        job.abort()
        active.current = null
        setLive(false)
        setPhase('idle')
        setFrame(undefined)
        setCaption('')
      }
    }
  }

  const listening = phase === 'listening'
  const reading = phase === 'reply'
  const dictating = !live && (listening || phase === 'transcribing')
  const status = {
    idle: notice,
    listening: caption || 'Listening…',
    transcribing: 'Transcribing on this device…',
    waiting: 'Microphone off · Preparing your reply…',
    reply: frame ? 'Speaking…' : caption || 'Preparing the voice…',
    pause: 'Your turn…'
  }[phase]
  return {
    start: () => run({ live: true }),
    interrupt: () => run({ live: true, interrupt: true }),
    hear: (dictate: (words: string) => void) => run({ dictate }),
    speak: (read: Pick<Turn, 'guide' | 'answer'>) => run({ read }),
    stop,
    live,
    listening,
    dictating,
    reading,
    status,
    frame,
    recognitionReady: !!recognizer || localQuestionSupported(),
    playbackReady: downloaded || deviceVoice,
    offersVoices: supportsVoiceDownloads(),
    downloaded,
    chooseVoice: (useDownload: boolean) => {
      stop()
      setDownloaded(useDownload)
      if (useDownload) primeVoice(true)
    },
    prime: () => primeVoice(downloaded),
    offersRecognition: !MOBILE_STORE_BUILD && supportsOfflineSpeech(),
    recognitionLoaded: !!recognizer,
    download,
    load,
    unload
  }
}
