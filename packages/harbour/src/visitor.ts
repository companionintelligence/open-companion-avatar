import type { HarbourLife, Resident, Place } from './life.js'

export const service = 'https://opencompanion.org/api/harbour-turn'
const origins = ['https://homes.ci.computer', 'https://ci-virtual-home.pages.dev']
export const supportsHostedCast = (origin: string) => origins.includes(origin)

// Send only the selected resident's relevant account of this visit. No chat
// transcript from other residents, identifiers, save file or credentials.
export function visitorTurn(life: HarbourLife, id: Resident, question: string, hour: number, place?: Place) {
  const all = life.memories(id)
  const facts = all.filter((e) => e.kind !== 'conversation' && e.kind !== 'private')
  const story = life.story()
  const history = all
    .filter((e) => e.kind === 'conversation')
    .slice(0, 2)
    .reverse()
    .map((e) => e.text.slice(0, 850))
  const memories = [
    ...facts.filter((e) => e.kind === 'note').slice(0, 4),
    ...facts.filter((e) => e.kind !== 'note').slice(0, 6)
  ].map((e) => ({ kind: e.kind, text: e.text.slice(0, 450) }))
  return {
    id,
    question,
    hour: ((hour % 24) + 24) % 24,
    place: place ?? life.routine(id, hour).place,
    step: story.step,
    bond: story.bond,
    memories,
    history
  }
}
export type VisitorTurn = ReturnType<typeof visitorTurn>
