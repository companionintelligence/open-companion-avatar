import type { JourneyId } from '../environmentTypes'
import { visitStories, rivalFinales } from './visitStories'
import type { Approach, Plans } from './plans'

export type VisitId = JourneyId
export type VisitWay = Exclude<Approach, 0>
export type VisitLog = {
  step: number
  tie: number
  at: number
  // A negative value records a gathering the player missed. Never award player credit for it.
  history: number[]
  // Standing just before the last eight meetings, for replaying earlier branches.
  base?: number
}
export type VisitCard = { source: VisitId; log: VisitLog }
export type Gathering = VisitCard & { result?: VisitWay }
export const freshVisit = (at: number): VisitLog => ({ step: 0, tie: 0, at, history: [] })
export const isVisitId = (id: unknown): id is VisitId => typeof id === 'string' && Object.hasOwn(visitStories, id)
export function visitRoutes(id: VisitId) {
  const sources = Object.keys(visitStories) as VisitId[]
  return [id, sources.find((s) => visitStories[s].to === id)!]
}
export function validVisit(value: unknown): value is VisitLog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { step, tie, at, history, base = 0 } = value as VisitLog
  return (
    Object.keys(value).every((k) => ['step', 'tie', 'at', 'history', 'base'].includes(k)) &&
    Number.isInteger(base) &&
    base % 2 === 0 &&
    Math.abs(base) <= Math.min(4, Math.max(0, step - 8) * 2) &&
    Number.isInteger(step) &&
    step >= 0 &&
    step <= 300000000 &&
    Number.isInteger(at) &&
    at >= 0 &&
    at <= 300000000 &&
    Number.isInteger(tie) &&
    tie % 2 === 0 &&
    Math.abs(tie) <= Math.min(4, 2 * step) &&
    Array.isArray(history) &&
    history.length === Math.min(step, 8) &&
    history.every((v) => [1, 2, -1, -2].includes(v)) &&
    history.reduce((t, v) => shift(t, Math.abs(v)), base) === tie
  )
}
export function visitStop(source: VisitId, step: number, tie = 0) {
  const route = visitStories[source]
  const index = step % 4
  const swap = index % 2 === 1
  const host = swap ? route.to : source
  const visitor = swap ? source : route.to
  return {
    host,
    visitor,
    away: index === 1 || index === 2,
    stop: index === 3 && tie < 0 ? rivalFinales[source] : route.stops[index]
  }
}
export function visitBond(tie: number, step: number) {
  return tie === 4
    ? 'Close friends'
    : tie === 2
      ? 'Friends'
      : tie === -4
        ? 'Fierce rivals'
        : tie === -2
          ? 'Friendly rivals'
          : step
            ? 'Truce'
            : 'Getting acquainted'
}
export function visitIdea(card: VisitCard, plans?: Plans): VisitWay {
  const { tie, step } = card.log
  if (tie) return tie > 0 ? 1 : 2
  if (step) return 1
  // A pair's first invitation picks up the mood of the host's home projects.
  const home = plans?.ties[0] ?? 0
  if (home) return home < 0 ? 2 : 1
  return card.source.length % 2 ? 2 : 1
}
const shift = (t: number, way: number) => Math.max(-4, Math.min(4, t + (way === 1 ? 2 : -2)))
export function finishVisit(log: VisitLog, way: VisitWay, period: number): VisitLog {
  return {
    step: log.step + 1,
    at: Math.max(period, log.at),
    tie: shift(log.tie, way),
    ...(log.history.length === 8 ? { base: shift(log.base ?? 0, Math.abs(log.history[0])) } : {}),
    history: [...log.history, way].slice(-8)
  }
}
// Meetings recur once per local day. Once a pair has a preference it is stable
// until the player intervenes. Work and storage stay bounded across long gaps.
export function visitCatchUp(card: VisitCard, period: number, plans?: Plans): VisitLog {
  const { log } = card
  const days = Math.floor((period - log.at) / 3)
  if (days <= 0) return log
  const way = visitIdea(card, plans)
  const skipped = Math.max(0, days - 8)
  const prior = skipped === 1 ? shift(log.tie, way) : skipped > 1 ? (way === 1 ? 4 : -4) : log.tie
  const base =
    days >= 8
      ? prior
      : log.history
          .slice(0, Math.max(0, log.history.length + days - 8))
          .reduce((t, v) => shift(t, Math.abs(v)), log.base ?? 0)
  return {
    ...(log.step + days > 8 ? { base } : {}),
    step: log.step + days,
    at: log.at + days * 3,
    tie: days === 1 ? shift(log.tie, way) : way === 1 ? 4 : -4,
    history: [...log.history, ...Array<number>(Math.min(8, days)).fill(-way)].slice(-8)
  }
}
export function pastVisits({ source, log }: VisitCard) {
  let tie = log.base ?? 0
  return log.history
    .map((signed, i) => {
      const step = log.step - log.history.length + i
      const where = visitStop(source, step, tie)
      tie = shift(tie, Math.abs(signed))
      return {
        ...where,
        step,
        attended: signed > 0,
        way: Math.abs(signed),
        account:
          signed === -1
            ? 'They worked together while you were away.'
            : signed === -2
              ? 'They challenged each other while you were away.'
              : signed === 1
                ? where.stop.together
                : where.stop.contest
      }
    })
    .reverse()
}
