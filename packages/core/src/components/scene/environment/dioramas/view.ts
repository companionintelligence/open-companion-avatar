import { entrance } from './ground'
type Vec3 = [number, number, number]

// Offset from the selected companion's feet to the centre of the exchange.
export const centre: Vec3 = [-entrance.x, 0, -entrance.z]

export function dioramaView(aspect: number, heading: number) {
  const distance = Math.max(5.35, 1.7 + 4.27 / Math.max(.25, aspect))
  const offset = aspect < 1 ? 0 : -.18
  const place = (dy: number, dz: number): Vec3 => [
    (centre[0] + offset) * Math.cos(heading) + (centre[2] + dz) * Math.sin(heading),
    dy,
    (centre[2] + dz) * Math.cos(heading) - (centre[0] + offset) * Math.sin(heading)
  ]
  return { target: place(1.3, Math.max(0, distance - 9.9)), position: place(1.55, distance) }
}
