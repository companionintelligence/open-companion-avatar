/**
 * Why voice input does not work, as far as the person can act on it:
 *
 *   - `unsupported`: nothing here can turn speech into text, neither the browser nor a server;
 *   - `unheard`: the server could not transcribe what was just said, and the microphone is still on;
 *   - `denied`: they, or their device, refused the microphone;
 *   - `speech-denied`: speech recognition is refused or turned off, so nothing can be transcribed;
 *   - `speech-down`: there is a recognizer, and it cannot reach its service or never returns a word;
 *   - `missing`: there is no microphone to use;
 *   - `failed`: anything else, such as a voice detector that did not load.
 */
export type MicrophoneProblem =
  | 'unsupported'
  | 'unheard'
  | 'denied'
  | 'speech-denied'
  | 'speech-down'
  | 'missing'
  | 'failed'

/** Classifies what opening the microphone failed with, by the names getUserMedia gives its errors. */
export function microphoneProblem(error: unknown): MicrophoneProblem {
  const name = typeof error === 'object' && error !== null && 'name' in error ? error.name : undefined
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing'
  return 'failed'
}
