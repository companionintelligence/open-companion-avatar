import { randomUUID } from 'node:crypto'
import { spokenPrompt } from './liveVoice.mjs'
import { verifyRoute } from '../live-stories/turn.mjs'
import { guideModel, guideNode, museumPool } from './guide.mjs'

// One startup request. Never copy a visitor prompt, write guide history,
// synthesize the answer or hold a pool worker beyond the operator's policy.
export async function preparePool({ signal, ask = museumPool, rooms = [], startRoom }) {
  signal.throwIfAborted()
  const expected = guideNode()
  const input = {
    session: randomUUID(),
    messages: [{ role: 'user', content: 'Respond with just the word ready.' }]
  }
  if (startRoom !== undefined) {
    const room = rooms.find((r) => r.id === startRoom)
    if (!room) throw Error('Unknown museum start room')
    // Use only the published catalogue. Never prime a visitor's conversation.
    input.messages.unshift({ role: 'system', content: spokenPrompt(room) })
  }
  let route
  let complete = false
  let content = false
  for await (const row of ask(input, signal)) {
    signal.throwIfAborted()
    if (complete || !row || row.error) throw Error('Invalid museum warmup')
    if (!route) {
      verifyRoute(row.meta, expected)
      if (row.meta.backend !== 'ollama' || row.done || row.message) throw Error('Unexpected warmup backend')
      route = row.meta
      continue
    }
    if (row.meta || row.model !== guideModel || (row.done_reason && row.done_reason !== 'stop'))
      throw Error('Unexpected museum warmup response')
    if (typeof row.message?.content === 'string' && row.message.content.trim()) content = true
    complete = row.done === true && row.done_reason === 'stop'
  }
  signal.throwIfAborted()
  if (!route || !content || !complete) throw Error('Incomplete museum warmup')
  return { served: expected, model: guideModel }
}
