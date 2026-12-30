import type { Vector3 } from 'three'
import type { Anchor } from './presenceFraming'

type Position = Pick<Vector3, 'x' | 'y' | 'z'>

// Floor space is in metres. Don't extrapolate across the room when the
// controller is almost horizontal or the tracking pose isn't usable.
export function floorPoint(origin: Position, direction: Position, head: Position): Anchor | null {
  if (!(direction.y < -0.085 && origin.y > 0)) return null
  const t = -origin.y / direction.y
  const x = origin.x + t * direction.x
  const z = origin.z + t * direction.z
  const d = Math.hypot(x - head.x, z - head.z)
  return d >= 1.1 && d <= 4.5 ? [x, 0, z] : null
}
export function frontOf(head: Position, direction: Position): Anchor | null {
  const length = Math.hypot(direction.x, direction.z)
  if (length < 0.15 || !Number.isFinite(head.x + head.z + length)) return null
  return [head.x + (2.2 * direction.x) / length, 0, head.z + (2.2 * direction.z) / length]
}
