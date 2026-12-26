import type { Point, Vec3 } from '@ci-avatar/engine/walk'
import { MathUtils } from 'three'
import { pulse, type V } from '../dioramas/kit'

// The floor reserves the service side of each table. Move along a short
// diagonal inside that space, with a pause to turn before each leg.
export function guestMotion([x, y, z]: Vec3, name: string) {
  const seed = [...name].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) >>> 0, 0)
  const side = seed % 2 ? 1 : -1
  const pace = 0.79 + (seed % 12) * 0.014
  const interval = 12 + (seed % 7)
  const prop: V = [x - 0.16, y + 0.04, z - 0.38]
  const fromX = x - 0.1 * side
  const dx = 0.55 * side
  const dz = -0.81
  const length = Math.hypot(dx, dz)
  let elapsed = 0
  let travel = 0
  let distance = 0
  let speed = 0
  let yaw = 0
  let holdUntil = 0
  let tending = 0
  let wasActive = false
  let pending = false
  let lastCue = -10

  return (step: number, lead: Point, other: Point | undefined, active: boolean, speaking: boolean) => {
    const dt = Math.min(0.08, Math.max(0, step))
    elapsed += dt
    const near = (p: Point) => Math.hypot(p.x - x, p.z - z) < 2.4 && p.z > z - 0.4
    const visitor = near(lead) ? lead : other && near(other) ? other : undefined
    if (active !== wasActive) pending = true
    wasActive = active
    if (visitor || speaking || active || pending) holdUntil = elapsed + 2.2
    const cycle = (elapsed + (seed % 4)) % interval
    const stepBack = elapsed > holdUntil && cycle > interval - 5
    const goal = stepBack ? length : 0
    const gap = goal - travel
    const px = fromX + (dx * travel) / length
    const pz = z - 1.02 + (dz * travel) / length
    const facing = visitor ? MathUtils.clamp(Math.atan2(visitor.x - px, visitor.z - pz), -0.84, 0.84) : -side * 0.18
    const walkYaw = Math.atan2(dx * Math.sign(gap), dz * Math.sign(gap))
    const wanted = Math.abs(gap) > 0.05 ? walkYaw : stepBack ? side * 0.68 : facing
    const turn = Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw))
    yaw += MathUtils.clamp(turn, -dt * 4, dt * 4)
    const desired = pace * MathUtils.smoothstep(Math.cos(turn), 0.41, 0.93)
    speed = MathUtils.damp(speed, Math.abs(gap) > 0.05 ? desired : 0, 9, dt)
    const advance = Math.sign(gap) * Math.min(Math.abs(gap), speed * dt)
    travel += advance
    distance += Math.abs(advance)
    const mark = {
      x: fromX + (dx * travel) / length,
      z: z - 1.02 + (dz * travel) / length,
      yaw,
      weight: Math.min(1, speed / pace),
      distance
    }

    // The visitor may use the prop while the attendant is on the rear mark.
    // Start the gesture after the return walk so the hand meets the table.
    if (pending && travel < 0.055 && speed < 0.2) {
      lastCue = elapsed
      pending = false
    }
    const response = pulse(elapsed - lastCue, 0, 0.37, 1.03, 1.55)
    const work = speaking || visitor ? 0 : pulse(cycle, 0.7, 1.25, 2.46, 3.16)
    const reach = Math.max(response, work) * (1 - MathUtils.smoothstep(travel, 0, 0.22))
    tending = MathUtils.damp(tending, reach, 10, dt)
    return { mark, prop, grip: tending * 0.94, visitor: visitor ?? lead }
  }
}
