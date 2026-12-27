import { advancePlans, initialPlans, pairSlot, teamBond, validPlans, type Plans } from './plans'
import { sharedProjects } from './sharedProjects'
import { lifeStories } from './lifeStories'
import type { JourneyId } from '../environmentTypes'
import type { Outcome, Past } from './sceneCast'

export type Resident = 0 | 1 | 2
export const residents = [0, 1, 2] as const
type Trio = [number, number, number]
export const timesOfDay = ['Morning', 'Afternoon', 'Evening'] as const
export const projectStages = ['Getting started', 'Testing an idea', 'Ready to share', 'Sharing the result']
export const trustNames = ['Getting acquainted', 'Familiar face', 'Trusted helper', 'Close friend']
export const bondNames = ['Getting acquainted', 'Working together', 'In sync', 'Close collaborators']

// Edges 0, 1 and 2 join the lead and partner, lead and guest, partner and guest.
// One compact record per world. No free text, generated dialogue or visitor identity.
export type Development = {
  owner: Resident
  partner?: Resident
  follow?: true
  kind: 'practice' | 'help' | 'team' | 'breakthrough'
}
export type Life = {
  plans?: Plans
  period: number
  initiator: Resident
  work: Trio
  trust: Trio
  bonds: Trio
  /** People whose first project the visitor helped with in a previous period. */
  established: number
  helped: number
  deferred: number
  recent: Development[]
  news: Development[]
}

const integer = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
const counts = (v: unknown, max: number) => Array.isArray(v) && v.length === 3 && v.every((n) => integer(n, max))
function development(v: Development) {
  return (
    !!v &&
    typeof v === 'object' &&
    Object.keys(v).every((k) => ['owner', 'partner', 'kind', 'follow'].includes(k)) &&
    (v.follow === undefined || (v.follow === true && v.kind !== 'practice')) &&
    integer(v.owner, 2) &&
    (v.kind === 'team' || v.kind === 'breakthrough'
      ? integer(v.partner, 2) && v.partner !== v.owner
      : (v.kind === 'practice' || v.kind === 'help') && v.partner === undefined)
  )
}
export function validLife(l: Life) {
  return (
    !!l &&
    typeof l === 'object' &&
    Object.keys(l).every((k) =>
      [
        'plans',
        'period',
        'initiator',
        'work',
        'trust',
        'bonds',
        'established',
        'helped',
        'deferred',
        'recent',
        'news'
      ].includes(k)
    ) &&
    (l.plans === undefined || validPlans(l.plans)) &&
    integer(l.period, 300000000) &&
    integer(l.initiator, 2) &&
    counts(l.work, 3) &&
    counts(l.trust, 9) &&
    counts(l.bonds, 9) &&
    integer(l.helped, 7) &&
    integer(l.deferred, 7) &&
    integer(l.established, 7) &&
    residents.every((r) => !(l.established & (1 << r)) || l.trust[r] > 0) &&
    !(l.helped & l.deferred) &&
    Array.isArray(l.recent) &&
    l.recent.length <= 3 &&
    l.recent.every(
      (n) =>
        development(n) && !!n.follow === !!(l.established & (1 << n.owner)) && (n.kind === 'help' || n.kind === 'team')
    ) &&
    new Set(l.recent.map((n) => n.owner)).size === l.recent.length &&
    l.recent.reduce((bits, n) => bits | (1 << n.owner), 0) === l.helped &&
    Array.isArray(l.news) &&
    l.news.length <= 4 &&
    l.news.every(development)
  )
}

// Local calendar days, including DST transitions. Nights belong to the preceding evening until 05:00.
export function periodAt(now: Date) {
  const h = now.getHours()
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000)
  return 3 * day + (h < 5 ? -1 : h < 12 ? 0 : h < 18 ? 1 : 2)
}
export function phaseOf(l: Life) {
  return (l.period % 3) as Resident
}
export function edge(a: Resident, b: Resident) {
  return (a + b - 1) as Resident
}
export function connection(n: number) {
  return n >= 5 ? 3 : n >= 2 ? 2 : n ? 1 : 0
}
export function ally(l: Life, actor: Resident, away: boolean): Resident {
  const available = residents.filter((r) => r !== actor && (away || r !== 2))
  const affinity = (r: Resident) => l.bonds[edge(actor, r)] + 4 * (l.plans?.ties[pairSlot(actor, r)] ?? 0)
  return available.sort((a, b) => affinity(b) - affinity(a))[0]
}
const bump = (n: number) => Math.min(9, n + 1)
export function projects(id: JourneyId, l?: Life) {
  const first = lifeStories[id]
  return residents.map((r) => (l && l.established & (1 << r) ? { ...first[r], ...sharedProjects[id][r] } : first[r]))
}
const next = (r: Resident) => ((r + 1) % 3) as Resident

export function chooseProject(l: Life, away: boolean) {
  const order = [l.initiator, next(l.initiator), next(next(l.initiator))]
  return order.find((r) => (away || r !== 2) && !((l.helped | l.deferred) & (1 << r)))
}
export function newLife(period: number, past: Past = {}): Life {
  const initial: Life = {
    plans: initialPlans(),
    period,
    initiator: (period % 2) as Resident,
    work: [0, 0, 0],
    trust: [0, 0, 0],
    bonds: [0, 0, 0],
    established: 0,
    helped: 0,
    deferred: 0,
    recent: [],
    news: []
  }
  // A returning player from an older release already knows the cast.
  return past.latest && past[past.latest] !== undefined
    ? reflectDecision(initial, past.latest, past[past.latest]!)
    : initial
}
export function reflectDecision(l: Life, kind: Outcome, choice: 0 | 1): Life {
  const owner = kind === 'guest' ? 2 : choice
  const trust: Trio = [...l.trust],
    bonds: Trio = [...l.bonds]
  trust[owner] = bump(trust[owner])
  const pair =
    owner === 2 ? edge(owner, choice) : edge(owner, kind === 'field' || kind === 'plan' ? 2 : owner === 0 ? 1 : 0)
  bonds[pair] = bump(bonds[pair])
  return { ...l, initiator: owner, trust, bonds }
}

export function lendHand(l: Life, owner: Resident, partner?: Resident): Life {
  const bit = 1 << owner
  if (l.helped & bit || partner === owner) return l
  const trust: Trio = [...l.trust],
    bonds: Trio = [...l.bonds],
    work: Trio = [...l.work]
  trust[owner] = bump(trust[owner])
  work[owner] = Math.min(3, work[owner] + (partner === undefined ? 2 : 1))
  if (partner !== undefined) {
    const pair = edge(owner, partner)
    bonds[pair] = bump(bonds[pair])
    work[partner] = Math.min(3, work[partner] + 1)
  }
  const last: Development = partner === undefined ? { owner, kind: 'help' } : { owner, partner, kind: 'team' }
  if (l.established & bit) last.follow = true
  return {
    ...l,
    plans: partner === undefined ? l.plans : teamBond(l.plans ?? initialPlans(), owner, partner),
    recent: [last, ...l.recent],
    work,
    trust,
    bonds,
    helped: l.helped | bit,
    deferred: l.deferred & ~bit,
    initiator: partner ?? next(owner)
  }
}

// Bounded catch-up. Compute from the old checkpoint only, never grant the visitor credit for elapsed time.
// A completed favour produces a follow-up even if the next visit is weeks later.
export function catchUp(l: Life, period: number, id = ''): Life {
  if (period <= l.period) return l
  const elapsed = period - l.period
  const owner = l.recent[0]?.owner ?? l.initiator
  const partner = l.recent[0]?.partner ?? ally(l, owner, true)
  const pair = edge(owner, partner)
  const bonds: Trio = [...l.bonds]
  const work: Trio = [...l.work]
  for (const r of residents) {
    // Starting the new project is a separate milestone from the completed errand.
    work[r] = l.helped & (1 << r) && !(l.established & (1 << r)) ? 0 : (l.work[r] + elapsed) % 4
  }
  const change: Development =
    l.recent[0] ??
    (l.bonds[pair] >= 2 || l.work[owner] + elapsed >= 3
      ? { owner, partner, kind: 'breakthrough', ...(l.established & (1 << owner) ? { follow: true } : {}) }
      : { owner, kind: 'practice' })
  const developments = l.recent.length ? l.recent : [change]
  for (const n of developments)
    if (n.partner !== undefined) {
      const bond = edge(n.owner, n.partner)
      bonds[bond] = bump(bonds[bond])
    }
  const news = [
    ...developments,
    ...l.news.filter(
      (n) => !developments.some((d) => n.owner === d.owner && n.follow === d.follow && reportType(n) === reportType(d))
    )
  ].slice(0, 4)
  return {
    period,
    plans: advancePlans(l, id, elapsed),
    initiator: l.recent.length ? owner : (change.partner ?? next(owner)),
    established: l.established | l.helped,
    trust: l.trust,
    work,
    bonds,
    helped: 0,
    deferred: 0,
    recent: [],
    news
  }
}
const reportType = (n: Development) => (n.kind === 'breakthrough' ? 'team' : n.kind)
export function reportLine(id: JourneyId, n: Development) {
  if (n.kind === 'practice') return lifeStories[id][n.owner].discovery
  const ambition = n.follow ? sharedProjects[id][n.owner] : lifeStories[id][n.owner]
  return n.kind === 'help' ? ambition.later : ambition.together
}
