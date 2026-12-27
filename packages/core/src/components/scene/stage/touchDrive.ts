import { distance, type Action, type Point, type Vec3 } from '@ci-avatar/engine/walk'
import { aimAt, direct, director } from '../../../services/stage'
import type { ManualWalk, Performance, Signal } from '../environment/live/performance'

/** 0 is the page avatar, 1 the partner, 2 the guest, 3 the other resident in a diorama. */
export type TouchRole = 0 | 1 | 2 | 3

type Reaction = {
  role: TouchRole
  signal: Signal
  watch?: TouchRole
  elapsed: number
  turnAfter: number
  started: boolean
}

/** The pad and the canvas share one owner. Frame input never goes through React state. */
export class TouchDrive {
  readonly cast: Performance
  recenter = 0
  peerRole?: TouchRole
  private reactions = new Map<TouchRole, Reaction>()
  private arrival?: { point: Point; elapsed: number; done: (reached: boolean) => void }
  private reach?: { elapsed: number; done: () => void }
  role: TouchRole = 0
  manual?: ManualWalk
  select?: (role: TouchRole) => void
  walk?: (point: Point) => void
  interact?: (action: Action) => void

  constructor(cast: Performance = { since: 0 }) {
    this.cast = cast
  }

  position(role: TouchRole) {
    if (role === 0) return director.position
    if (role === 1) return this.cast.listeningTo
    if (role === 2) return this.cast.guestAt
    return this.cast.firstAt
  }

  get focus() {
    const signal = this.cast.signals?.[0]
    if (!signal || performance.now() - signal.start > 2500) return
    return { x: signal.at[0], z: signal.at[2] }
  }

  get peer() {
    if (this.peerRole !== undefined) return this.position(this.peerRole)
  }

  signal(role: TouchRole, kind: Signal['kind'], at: Vec3, delay = 0, watch?: TouchRole, turnAfter = 0) {
    const signals = (this.cast.signals ??= {})
    // Copy the coordinates. The focus may move from a fixture to a face,
    // but the fixture itself belongs to the scene and must never move.
    const signal: Signal = { kind, at: [...at], start: performance.now() + delay }
    signals[role] = signal
    this.reactions.set(role, { role, signal, watch, elapsed: -delay, turnAfter, started: false })
  }

  private respond(dt: number) {
    if (!this.reactions.size) return
    const now = performance.now()
    for (const reaction of this.reactions.values()) {
      const { role, signal, watch } = reaction
      const person = watch !== undefined ? this.position(watch) : undefined
      reaction.elapsed += dt * 1000
      if (reaction.elapsed >= 2600 || (watch !== undefined && !person) || !this.position(role)) {
        this.reactions.delete(role)
        if (this.cast.signals) delete this.cast.signals[role]
        continue
      }
      // The mixer reads a start timestamp. Keep its time on the same bounded
      // clock as touch and arrival, even when a tab is briefly suspended.
      signal.start = now - reaction.elapsed
      if (person && reaction.elapsed >= reaction.turnAfter) {
        const ease = 1 - Math.exp(-10 * dt)
        const [x, y, z] = signal.at
        signal.at = [x + (person.x - x) * ease, y + (1.48 - y) * ease, z + (person.z - z) * ease]
      }
      if (reaction.started || reaction.elapsed < 0) continue
      reaction.started = true
      // Supporting actors consume their own signal in the mixer. Only the
      // page avatar needs an explicit performance cue from the director.
      if (role === 0 && (signal.kind === 'wave' || signal.kind === 'nod') && !director.busy && !director.steering) {
        direct({ do: 'perform', move: signal.kind })
      }
    }
    if (!this.reactions.size) this.cast.waiting = undefined
  }

  /** A switch takes effect at hand contact, after the actor has turned. */
  onContact(done: () => void) {
    this.reach = { elapsed: 0, done }
  }

  cancelAction() {
    this.peerRole = undefined
    this.reactions.clear()
    this.cast.waiting = undefined
    this.cast.approach = undefined
    this.cast.demonstration = undefined
    this.arrival = this.reach = this.cast.signals = undefined
  }

  /** Driven by the stage clock, so a suspended tab cannot complete a journey.
   * Neither a rejected route nor a stopped walk is proof of arrival. */
  tick(dt: number) {
    this.respond(Math.min(dt, 0.1))
    if (!this.manual) return
    const contact = this.reach
    if (contact) {
      contact.elapsed += Math.min(dt, 0.1)
      if (this.role ? contact.elapsed >= 0.78 : director.touch || !director.busy) {
        this.reach = undefined
        contact.done()
      }
    }
    const job = this.arrival
    if (!job) return
    job.elapsed += Math.min(dt, 0.1)
    const walking = this.role ? this.manual.target || this.manual.moving : director.busy || director.steering
    if (job.elapsed < 0.16 || (walking && job.elapsed < 45)) return
    const at = this.position(this.role)
    this.arrival = undefined
    if (walking) this.stop()
    job.done(!walking && !!at && distance(at, job.point) < 0.32)
  }

  take() {
    if (this.manual) return this.manual
    const drive: ManualWalk = { right: 0, forward: 0, look: Math.PI, moving: false }
    if (this.role !== 0) this.cast.manual = { [this.role]: drive }
    this.manual = drive
    return drive
  }

  go(point: Point, done?: (reached: boolean) => void) {
    this.cancelAction()
    if (done) this.arrival = { point, done, elapsed: 0 }
    const drive = this.take()
    drive.right = drive.forward = 0
    if (this.role === 0) {
      if (done) this.cast.approach = point
      aimAt(point)
      direct({ do: 'there' })
    } else drive.target = point
  }

  stop() {
    this.cancelAction()
    const drive = this.manual
    if (drive) {
      drive.target = undefined
      drive.right = drive.forward = 0
    }
    if (this.role === 0) direct({ do: 'stop' })
  }

  release() {
    this.cancelAction()
    if (this.role !== 0 && this.cast.manual?.[this.role] === this.manual) this.cast.manual = undefined
    this.manual = undefined
  }
}
