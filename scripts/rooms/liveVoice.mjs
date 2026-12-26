import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'
import { clauses, model } from '../live-stories/turn.mjs'
import { guideModel, guideNode, instruction, makeGuide, museumPool, museumQueue, serializeInference } from './guide.mjs'

async function* checkedRows(source) {
  for await (const row of source) {
    if (row.done_reason && row.done_reason !== 'stop') throw Error('Incomplete museum answer')
    const content = row.message?.content
    if (
      content != null &&
      (typeof content !== 'string' || Array.from(content).some((c) => c.charCodeAt(0) < 9))
    )
      throw Error('Invalid spoken answer')
    yield row
  }
}

export function spokenPrompt(room) {
  return instruction(room) + '\nStart with a useful four to six word answer. Then give one short detail.'
}

// Reuse the gallery's safety check, visitor isolation and expiry. Speech can start
// before the last token. Only a finished stream may enter conversation history.
export function voiceGuide(rooms, { ask = museumPool, speak, prompt = spokenPrompt }) {
  // Compile the same local classifier before a visitor starts talking.
  urgentReply('What is a tape drive?')
  async function answer(messages, session, signal, emit) {
    if (model !== guideModel) throw Error('Expected Qwen4')
    const source = ask({ session, messages }, signal)
    const parts = []
    let route
    for await (const row of clauses(checkedRows(source), guideNode())) {
      signal.throwIfAborted()
      if (row.meta) {
        route = row.meta
        await emit({ route })
        continue
      }
      const text = row.text
      if ([...parts, text].join(' ').length > 320 || /[<>]/.test(text)) throw Error('Invalid spoken answer')
      const audio = await speak(text, signal)
      signal.throwIfAborted()
      await emit({ text, audio })
      parts.push(text)
    }
    signal.throwIfAborted()
    return {
      answer: parts.join(' '),
      live: true,
      served: route.served,
      model,
      requestId: route.id,
      ...(route.connection === 'dedicated' ? { connection: 'dedicated' } : {})
    }
  }
  const run = makeGuide(rooms, serializeInference(answer, museumQueue), Date.now, prompt)
  return async (input, emit, signal) => {
    const controller = new AbortController()
    try {
      const active = AbortSignal.any([signal, controller.signal])
      active.throwIfAborted()
      const result = await run(input, active, emit)
      active.throwIfAborted()
      await emit({ ...result, done: true })
    } finally {
      controller.abort()
    }
  }
}
