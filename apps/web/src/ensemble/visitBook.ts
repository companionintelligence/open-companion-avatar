import { castScope } from './continuity'
import {
  freshVisit,
  keepTurns,
  recall,
  validVisit,
  visitCatchUp,
  visitRoutes,
  visitStop,
  isVisitId,
  type VisitId,
  type VisitCard,
  type VisitLog,
  type Life,
  type Memory
} from '@ci-avatar/core'

const visitKey = (source: VisitId) => 'ci.scene.visits.1.' + castScope(source)
const transient = new Map<string, VisitLog>()
export function writeVisit(source: VisitId, log?: VisitLog) {
  try {
    if (log) localStorage.setItem(visitKey(source), JSON.stringify(log))
    else localStorage.removeItem(visitKey(source))
    transient.delete(visitKey(source))
  } catch {
    if (log) transient.set(visitKey(source), log)
    else transient.delete(visitKey(source))
  }
}
function savedVisit(source: VisitId) {
  if (transient.has(visitKey(source))) return transient.get(visitKey(source))
  try {
    const data: unknown = JSON.parse(localStorage.getItem(visitKey(source)) ?? 'null')
    if (validVisit(data)) return data
  } catch {
    /* No persistent storage in some private windows. */
  }
}
// Both ends of a friendship share one record. Only the first host can start
// its clock. Opening an invitation never creates a save in an unrelated world.
export function invitations(id: VisitId, life: Life, start = false): VisitCard[] {
  return visitRoutes(id).map((source) => {
    const stored = savedVisit(source)
    const log = stored
      ? visitCatchUp({ source, log: stored }, life.period, source === id ? life.plans : undefined)
      : freshVisit(life.period)
    if ((stored && stored !== log) || (!stored && start && source === id)) writeVisit(source, log)
    return { source, log }
  })
}
export function clearVisits(id: VisitId) {
  for (const source of visitRoutes(id)) {
    writeVisit(source)
    keepTurns(castScope('visit.' + source))
  }
}
export function arrivalFor(id: string, search: string) {
  const q = new URLSearchParams(search)
  const source = q.get('visit')
  const stop = q.get('stop')
  if (!isVisitId(source) || !stop || !/^\d{1,9}$/.test(stop)) return
  const step = Number(stop)
  if (visitStop(source, step).host !== id || (savedVisit(source)?.step ?? 0) !== step) return
  return { source, step, tie: savedVisit(source)?.tie ?? 0 }
}
export function visitLink({ source, log }: VisitCard) {
  const { host } = visitStop(source, log.step, log.tie)
  return '?env=' + host + '&visit=' + source + '&stop=' + log.step
}
// Store conversation in source order so a note entrusted to one particular
// person follows them when the host and the travelling guest swap places.
export function orient(memory: Memory, swap: boolean): Memory {
  if (!swap) return memory
  return {
    notes: [memory.notes[1], memory.notes[0]],
    turns: memory.turns.map((t) => ({ ...t, first: t.first === 0 ? 1 : 0 }))
  }
}
export function visitMemory(source: VisitId, host: VisitId, memory?: Memory) {
  const key = castScope('visit.' + source)
  if (memory) keepTurns(key, orient(memory, source !== host))
  return orient(recall(key), source !== host)
}
