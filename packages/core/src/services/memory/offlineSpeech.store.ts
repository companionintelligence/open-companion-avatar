// The mobile store build excludes the optional speech model and its runtime.
// Keep this module free of runtime imports so Vite cannot emit that worker.
import type * as Web from './offlineSpeech'

export const supportsOfflineSpeech: typeof Web.supportsOfflineSpeech = () => false
export const loadOfflineSpeech: typeof Web.loadOfflineSpeech = () =>
  Promise.reject(new Error('Local transcription unavailable'))
