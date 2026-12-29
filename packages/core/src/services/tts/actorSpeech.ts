/** A cast line can use an English voice installed on this device. */
export function deviceSpeech(person: { voice: string }, words: string, signal: AbortSignal) {
  const voices = window.speechSynthesis?.getVoices().filter((v) => v.localService && v.lang.startsWith('en'))
  if (!voices?.length || typeof SpeechSynthesisUtterance === 'undefined') return
  const hash = Array.from(person.voice).reduce((v, c) => v * 31 + c.charCodeAt(0), 0)
  return new Promise<void>((resolve, reject) => {
    const line = new SpeechSynthesisUtterance(words)
    line.voice = voices[hash % voices.length]
    line.rate = 0.91 + (hash % 10) * 0.017
    line.pitch = 0.87 + (hash % 13) * 0.022
    const abort = () => {
      speechSynthesis.cancel()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    line.onend = () => {
      signal.removeEventListener('abort', abort)
      resolve()
    }
    line.onerror = () => {
      signal.removeEventListener('abort', abort)
      reject(Error('Speech unavailable'))
    }
    speechSynthesis.speak(line)
  })
}
