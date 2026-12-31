import { urgentReply } from '../../packages/core/src/services/llm/config/urgentReply.ts'

// One native session. Keep the most recent four complete text turns in
// memory. Camera input, interrupted output and safety answers stay out.
export function conversation(generate) {
  let history = []
  let generation = 0
  function reset() {
    generation++
    history = []
  }
  return {
    reset,
    interrupt() {
      generation++
    },
    async ask(question, name) {
      const fixed = urgentReply(question)
      if (fixed) {
        reset()
        return { line: fixed.response, commit() {} }
      }
      const stamp = ++generation
      const answer = await generate(question, name, history.slice())
      if (stamp !== generation) return
      if (typeof answer !== 'string' || !answer.trim()) throw Error('Empty local reply')
      const line = answer.trim().slice(0, 320)
      return {
        line,
        commit() {
          if (stamp !== generation) return
          generation++
          history = [...history, { q: question, a: line }].slice(-4)
        }
      }
    }
  }
}
