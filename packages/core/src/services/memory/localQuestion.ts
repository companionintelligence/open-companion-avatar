// Room questions must never fall back to browser speech recognition that can stream audio off device.
interface LocalRecognition {
  processLocally: boolean
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: (event: { results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void
  onerror: () => void
  onend: () => void
  start(): void
  abort(): void
}
interface RecognitionFactory {
  new (): LocalRecognition
  available?(options: { langs: string[]; processLocally: true }): Promise<string>
}
function factory(): RecognitionFactory | null {
  const ctor = (globalThis as typeof globalThis & { SpeechRecognition?: RecognitionFactory }).SpeechRecognition
  return ctor?.available && 'processLocally' in ctor.prototype ? ctor : null
}

export const localQuestionSupported = () => !!factory()

export async function listenLocally(signal: AbortSignal): Promise<string> {
  const ctor = factory()
  const unavailable = new Error('Local speech recognition is unavailable. Type a question instead.')
  if (
    !ctor?.available ||
    signal.aborted ||
    (await ctor.available({ langs: ['en-US'], processLocally: true })) !== 'available' ||
    signal.aborted
  )
    throw unavailable
  const recognition = new ctor()
  recognition.processLocally = true
  if (!recognition.processLocally) throw unavailable
  recognition.lang = 'en-US'
  recognition.continuous = false
  recognition.interimResults = false
  return new Promise<string>((resolve, reject) => {
    let settled = false
    const finish = (phrase?: string) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', abort)
      clearTimeout(timer)
      try {
        recognition.abort()
      } catch {
        /* already stopped */
      }
      if (phrase?.trim() && phrase.length <= 220) resolve(phrase.trim())
      else reject(unavailable)
    }
    const abort = () => finish()
    const timer = setTimeout(abort, 15_000)
    signal.addEventListener('abort', abort, { once: true })
    recognition.onerror = abort
    recognition.onend = abort
    recognition.onresult = (event) => {
      const result = event.results[0]
      if (result?.isFinal) finish(result[0]?.transcript)
    }
    try {
      recognition.start()
    } catch {
      finish()
    }
  })
}
