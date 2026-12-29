import { voiceGuide, spokenPrompt } from './liveVoice.mjs'

// The browser already speaks the SSE text on its own timed route. Share the
// native guide's validation, private history and clause boundaries without
// generating the audio twice. No headers or visitor input can select a worker.
export function webGuide(rooms, { ask, prompt = spokenPrompt } = {}) {
  const guide = voiceGuide(rooms, { ask, prompt, speak: () => undefined })
  return async (input, send, signal) => {
    let route, emitted = false, result
    await guide(input, (row) => {
      signal.throwIfAborted()
      if (row.route) {
        route = row.route
      } else if (row.done) {
        if (!row.live && row.served === 'local-safety') {
          send({ type: 'chunk', content: row.answer }, { served: 'local-safety' })
        } else if (!route || !emitted || row.requestId !== route.id) {
          throw Error('Incomplete museum turn')
        }
        send({ type: 'done' }, route)
        result = row
      } else {
        if (!route || !row.text) throw Error('No verified museum worker')
        send({ type: 'chunk', content: (emitted ? ' ' : '') + row.text }, route)
        emitted = true
      }
    }, signal)
    return result
  }
}
