import { randomUUID } from 'node:crypto'
import { verifyRoute } from '../live-stories/turn.mjs'
import { guideModel, guideNode, museumPool } from './guide.mjs'

// One startup request. Never copy a visitor prompt, write guide history,
// synthesize the answer or hold a pool worker beyond the operator's policy.
export async function preparePool({ signal, ask = museumPool }) {
  signal.throwIfAborted()
  const expected = guideNode()
  const input = {
    session: randomUUID(),
    messages: [{ role: 'user', content: 'Respond with just the word ready.' }]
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
