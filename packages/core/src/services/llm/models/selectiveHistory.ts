import { estimateTokens } from '../../conversation/historyBudget'
import type { LLMMessage } from '../llmTypes'

// The selective worker accepts up to 18 frames of "role hex(utf8)\n".
// Never spend the instruction or the current question to make room for history.
const maxPairs = 8 // Eight pairs leave space for the system and current user.
const byteLimit = 8192
const wireLimit = 16600

export class SelectiveInputError extends Error {}

/** Build a request copy. The local conversation can contain interrupted questions. */
export function selectiveHistory(history: readonly LLMMessage[], question: string): LLMMessage[] | SelectiveInputError {
  const system = history[0]?.role === 'system' ? history[0] : undefined
  const current: LLMMessage = { role: 'user', content: question }
  const utf8 = new TextEncoder()
  let bytes = wireLimit
  // Only the engine has the exact tokenizer. Reserve room for the template and
  // use the estimate only to decide how many *older* exchanges fit.
  let tokens = 2048 - 24
  function admit(row: LLMMessage) {
    const size = utf8.encode(row.content).length
    bytes -= row.role.length + 2 + 2 * size
    tokens -= 8 + estimateTokens(row.content)
    return size <= byteLimit && bytes >= 0
  }
  if (!admit(current) || (system && !admit(system))) {
    return new SelectiveInputError('The message and instructions are too long for this model. Please shorten them and try again.')
  }

  const keep: LLMMessage[] = []
  for (let i = history.length - 1; i > 0 && keep.length < maxPairs * 2; i--) {
    const reply = history[i]
    const request = history[i - 1]
    if (reply.role === 'system') break
    if (reply.role !== 'assistant' || request.role !== 'user') continue
    i--
    if (!request.content.trim() || !reply.content.trim()) continue
    if (!admit(request) || !admit(reply) || tokens < 0) break
    keep.unshift(request, reply)
  }
  if (system) keep.unshift(system)
  keep.push(current)
  return keep
}
