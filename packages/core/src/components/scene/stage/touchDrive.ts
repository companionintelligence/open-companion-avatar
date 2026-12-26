import type { Action, Point } from '@ci-avatar/engine/walk'
import { aimAt, direct, director } from '../../../services/stage'
import type { ManualWalk, Performance } from '../environment/live/performance'

/** 0 is the page avatar, 1 the partner, 2 the guest, 3 the other resident in a diorama. */
export type TouchRole = 0 | 1 | 2 | 3

/** The pad and the canvas share one owner. Frame input never goes through React state. */
export class TouchDrive {
  readonly cast: Performance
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

  take() {
    if (this.manual) return this.manual
    const drive: ManualWalk = { right: 0, forward: 0, look: Math.PI, moving: false }
    if (this.role !== 0) this.cast.manual = { [this.role]: drive }
    this.manual = drive
    return drive
  }

  go(point: Point) {
    const drive = this.take()
    drive.right = drive.forward = 0
    if (this.role === 0) {
      aimAt(point)
      direct({ do: 'there' })
    } else drive.target = point
  }

  stop() {
    const drive = this.manual
    if (drive) {
      drive.target = undefined
      drive.right = drive.forward = 0
    }
    if (this.role === 0) direct({ do: 'stop' })
  }

  release() {
    if (this.role !== 0 && this.cast.manual?.[this.role] === this.manual) this.cast.manual = undefined
    this.manual = undefined
  }
}
