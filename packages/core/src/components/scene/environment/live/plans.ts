import type { Life, Resident } from './life'

// Slot order is also the rotation of hosts. The existing bond counters use
// a different ordering (01, 02, 12) and measure familiarity, even for rivals.
export const planPairs = [
  [0, 1],
  [1, 2],
  [2, 0]
] as const
export const planSlots = [0, 1, 2] as const
export type Approach = 0 | 1 | 2 // let them choose, collaborate, compete
type Triple = [number, number, number]
export type Plans = {
  rounds: number
  due: number
  suggestion: Approach
  built: Triple
  ties: Triple
  latest: Triple
}
export function initialPlans(): Plans {
  return { rounds: 0, due: 1, suggestion: 0, built: [0, 0, 0], ties: [0, 0, 0], latest: [0, 0, 0] }
}
const numberIn = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max
const triple = (a: Triple, low: number, high: number) =>
  Array.isArray(a) && a.length === 3 && planSlots.every((i) => numberIn(a[i], low, high))
export function validPlans(p: Plans) {
  return (
    !!p &&
    typeof p === 'object' &&
    !Array.isArray(p) &&
    Object.keys(p).every((key) => ['rounds', 'due', 'suggestion', 'built', 'ties', 'latest'].includes(key)) &&
    numberIn(p.rounds, 0, 300000000) &&
    numberIn(p.due, 1, p.rounds === 0 ? 1 : 3) &&
    numberIn(p.suggestion, 0, 2) &&
    triple(p.ties, -4, 4) &&
    triple(p.built, 0, 2) &&
    triple(p.latest, 0, 2) &&
    planSlots.every(
      (i) =>
        Boolean(p.built[i]) === p.rounds > i &&
        Boolean(p.latest[i]) === Boolean(p.built[i]) &&
        (p.rounds > i + 3 || p.latest[i] === p.built[i])
    )
  )
}
export function pairSlot(a: Resident, b: Resident): Resident {
  return a + b === 1 ? 0 : a + b === 3 ? 1 : 2
}
export function nextPlan(p: Plans) {
  return (p.rounds % 3) as Resident
}
export function tieName(p: Plans, slot: Resident) {
  const t = p.ties[slot]
  return t <= -4
    ? 'Fierce rivals'
    : t < 0
      ? 'Friendly rivals'
      : t >= 4
        ? 'Close friends'
        : t >= 2
          ? 'Friends'
          : t === 1
            ? 'Warming up'
            : p.latest[slot]
              ? 'Truce'
              : 'Getting acquainted'
}
function shift(t: number, positive: boolean, n: number) {
  return Math.max(-4, Math.min(4, t + (positive ? 2 : -2) * n))
}
export function teamBond(p: Plans, a: Resident, b: Resident): Plans {
  const slot = pairSlot(a, b)
  const ties: Triple = [...p.ties]
  ties[slot] = ties[slot] < 0 ? Math.min(0, ties[slot] + 2) : Math.min(4, ties[slot] + 1)
  return { ...p, ties }
}
// A strong working history makes collaboration more likely. Left to their
// own devices, each cast has at least one pair with a competitive streak.
function approach(l: Life, p: Plans, id: string, slot: Resident): 1 | 2 {
  const t = p.ties[slot]
  if (t !== 0) return t > 0 ? 1 : 2
  const [a, b] = planPairs[slot]
  if (l.bonds[a + b - 1] > 0 || p.latest[slot]) return 1
  let seed = 0
  for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) % 997
  return slot === seed % 3 ? 2 : 1
}
export function intention(l: Life, id: string): 1 | 2 {
  const p = l.plans ?? initialPlans()
  return p.suggestion || approach(l, p, id, nextPlan(p))
}
// First installation at the next change of shift. Subsequent meetings are a
// day apart. Each pair then uses its permanent installation for an ongoing
// activity. Closed-form repeats bound the work even after years away.
export function advancePlans(l: Life, id: string, elapsed: number): Plans {
  const p = l.plans ?? initialPlans()
  if (elapsed <= 0) return p
  if (elapsed < p.due) return { ...p, due: p.due - elapsed }
  const count = 1 + Math.floor((elapsed - p.due) / 3)
  const next: Plans = {
    rounds: p.rounds + count,
    due: 3 - ((elapsed - p.due) % 3),
    suggestion: 0,
    ties: [...p.ties],
    built: [...p.built],
    latest: [...p.latest]
  }
  for (let i = 0; i < Math.min(3, count); i++) {
    const slot = ((p.rounds + i) % 3) as Resident
    let events = 1 + Math.floor((count - i - 1) / 3)
    let way = i === 0 ? intention(l, id) : approach(l, p, id, slot)
    if (!next.built[slot]) next.built[slot] = way
    // Only the first meeting can have visitor input. At the next one they
    // decide for themselves, including whether to keep a truce.
    next.latest[slot] = way
    next.ties[slot] = shift(p.ties[slot], way === 1, 1)
    if (--events) {
      way = approach(l, next, id, slot)
      next.latest[slot] = way
      next.ties[slot] = shift(next.ties[slot], way === 1, events)
    }
  }
  return next
}
