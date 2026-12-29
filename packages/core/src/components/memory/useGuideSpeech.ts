import { useCallback, useEffect, useRef, useState } from 'react'
import { CAST } from '../../services/characters'
import { deviceVoice } from '../../services/tts/deviceVoice'
import { listenLocally } from '../../services/memory/localQuestion'
import type { Guide } from '../../services/memory/guideDialogue'

export function useGuideSpeech() {
  const active = useRef<SpeechSynthesisUtterance | null>(null)
  const mic = useRef<AbortController | null>(null)
  const [speech, setSpeech] = useState('')
  const [word, setWord] = useState<number>()
  const [listening, setListening] = useState(false)
  const [notice, setNotice] = useState('')
  const stop = useCallback(() => {
    mic.current?.abort()
    mic.current = null
    setListening(false)
    if (active.current) {
      active.current = null
      window.speechSynthesis?.cancel()
    }
    setSpeech('')
    setWord(undefined)
  }, [])
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      stop()
    }
  }, [stop])
  function speak(guide: Guide, text: string) {
    stop()
    if (document.hidden) return
    const synth = window.speechSynthesis
    const voices = synth?.getVoices().filter((v) => v.localService && /^en(?:[-_]|$)/i.test(v.lang)) ?? []
    const cast = CAST.find((c) => c.id === guide)?.voice
    const voice = (cast && deviceVoice(voices, cast.gender, cast.accent, cast.profile?.alternate)) || voices[0]
    if (!voice || !window.SpeechSynthesisUtterance) {
      setNotice('No local English voice available. Install a device voice or read the replies.')
      return
    }
    const line = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang
    line.pitch = cast?.profile?.pitch ?? 1
    line.rate = { oscar: 0.96, june: 1, iris: 1.04 }[guide]
    setNotice('')
    active.current = line
    line.onstart = () => {
      if (active.current === line) setSpeech(text)
    }
    line.onboundary = (e) => {
      if (active.current === line && e.name === 'word') setWord(e.charIndex)
    }
    const finish = (failed = false) => {
      if (active.current !== line) return
      active.current = null
      setWord(undefined)
      setSpeech('')
      if (failed) setNotice('Could not read that reply. Try the speaker button again.')
    }
    line.onend = () => finish()
    line.onerror = () => finish(true)
    try {
      synth.speak(line)
    } catch {
      finish(true)
    }
  }
  async function hear(onText: (text: string) => void) {
    stop()
    const job = new AbortController()
    mic.current = job
    setListening(true)
    setNotice('')
    try {
      const phrase = await listenLocally(job.signal)
      if (!job.signal.aborted) onText(phrase)
    } catch {
      if (!job.signal.aborted) setNotice('Local speech recognition was unavailable. You can type instead.')
    } finally {
      if (mic.current === job) {
        mic.current = null
        setListening(false)
      }
    }
  }
  return { hear, listening, speak, stop, speech, word, notice }
}
