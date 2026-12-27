import type { makeActor } from '../dioramas/cast'
import type { Performance } from './performance'

// Suspend the ordinary walkers rather than splicing their routes. The pair
// walk back onto those exact marks before the routine resumes.
export function working(
  actor: ReturnType<typeof makeActor>,
  show: Performance,
  role: 1 | 2,
  t: number,
  height?: (x: number, z: number) => number
) {
  const players = show.exchange?.players
  if (!players) return false
  const worker = players[role - 1]
  const partner = role === 1
  const speaking = partner ? show.speaking === 1 : !!show.guestSpeaking
  if (partner) show.listeningTo = worker.mark
  else show.guestAt = worker.mark
  actor.pose(
    {
      t,
      a: players[1].mark,
      b: players[0].mark,
      speaker: partner === speaking ? 1 : 0,
      speaking: speaking ? (performance.now() - show.since) / 1000 : 100,
      live: speaking,
      ground: height?.(worker.mark.x, worker.mark.z),
      exploring: true,
      line: {},
      firstGrip: 0,
      secondGrip: 0,
      attention: 0,
      fixture: worker.gaze,
      prop: [...worker.gaze],
      effect: 0,
      asideTime: 0,
      contact: worker.hand
    },
    undefined,
    speaking ? show.voice?.() : undefined
  )
  return true
}
