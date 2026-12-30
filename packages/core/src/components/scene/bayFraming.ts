import type { SceneConfig } from './sceneTypes'

type Vec3 = [number, number, number]
export type Framing = NonNullable<SceneConfig['bayFraming']>
export interface CameraView {
  target: Vec3
  position: Vec3
}

// Distances in metres for a head bone 1.6 m above the floor, 50° vertical FOV.
// The portrait crop leaves extra space for hair, gestures and the tour controls.
const shots = {
  full:  { distance: 2.65, drop: 0.67, lower: 0.45 },
  mid:   { distance: 1.47, drop: 0.30, lower: 0.12 },
  upper: { distance: 1.04, drop: 0.15, lower: 0.02 },
  head:  { distance: 0.73, drop: 0.04, lower: -0.035 }
}

/** Keep the original room camera, including its landscape offset, as the source of truth. */
export function composeView(view: CameraView, shot: Framing, shift: number, museum = false, animal = false): CameraView {
  const [x, y, z] = view.target
  if (shot === 'room') return shift ? { ...view, target: [x + shift, y, z] } : view

  // Head location already includes the avatar's rotation and VRM offset.
  const [cx, headY, cz] = view.position
  const dx = cx - x
  const dz = cz - z
  const depth = Math.hypot(dx, dz)
  if (depth < 0.001 || headY <= 0) return view
  if (animal) {
    // The Maine Coon's eyes sit below the camera and forward of its chest.
    // The room eye is 64 cm high. Scale the Studio crops with the model.
    const size = headY / 0.64
    const [back, eye, aim] = {
      full: [1.58, 0.58, 0.345],
      mid: [1.19, 0.54, 0.38],
      upper: [0.83, 0.515, 0.414],
      head: [0.56, 0.488, 0.466]
    }[shot]
    const radius = size * back * (shift === 0 ? 1.1 : 1)
    return {
      position: [x + dx / depth * radius, eye * size, z + dz / depth * radius],
      target: [x, aim * size, z]
    }
  }
  const portrait = shift === 0
  // Keep the guide clear of the museum controls. In landscape compose to their right.
  // On phones they span the screen, so instead leave more room above the crown.
  const close = museum && (shot === 'head' || shot === 'upper')
  const pan = close && !portrait ? -0.44 : shift
  const headroom = close && portrait ? 0.079 : 0
  const scale = headY / 1.6
  const { distance, drop, lower } = shots[shot]
  const radius = Math.max(0.55, distance * scale * (portrait ? 1.18 : 1))
  return {
    position: [x + (dx / depth) * radius, headY - lower * scale, z + (dz / depth) * radius],
    target: [x + pan * radius / 2.27, headY + (headroom - drop) * scale, z]
  }
}

/** A straight dolly from behind the presenter could pass through their head. Cut instead. */
export function canDolly(from: Vec3, room: CameraView): boolean {
  const [x, , z] = room.target
  const dx = room.position[0] - x
  const dz = room.position[2] - z
  return (from[0] - x) * dx + (from[2] - z) * dz > 0.4 * Math.hypot(dx, dz)
}
