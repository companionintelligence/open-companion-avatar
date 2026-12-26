import type { DioramaId } from '../environmentTypes'
import type { V } from './kit'

// Keep the floor the director walks and the vertices the renderer draws in the same coordinate system.
export const entrance = { x: -1.48, z: 1.32, yaw: 0 }
export const stations: Record<DioramaId, { start: V; socket: V }> = {
  'cinder-gate': { start: [-0.89, 0.88, -0.62], socket: [1.18, 0.88, 1.64] },
  'tidewatch': { start: [-1.2, 0.87, -1.35], socket: [0.9, 0.88, 1.88] },
  'aurora-post': { start: [-0.68, 0.87, 0.75], socket: [1.32, 0.88, 1.86] },
  'storm-orchard': { start: [1.53, 0.89, -0.28], socket: [-0.62, 0.89, 1.78] },
  'star-ferry': { start: [-1.07, 0.87, -0.59], socket: [1.53, 0.88, 1.38] }
}

function fade(t: number, start: number, end: number) {
  const u = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return u * u * (3 - 2 * u)
}

// A clear track from the clearing to the landmark. Use it for the snow bank,
// terrain surface, vegetation exclusions and path lighting together.
export function trackCentre(id: DioramaId, z: number) {
  if (id === 'cinder-gate') return -5.52
  if (id === 'aurora-post') return -6.57
  return 3.22 + 3.18 * fade(-z, 3.9, 16)
}

export function trackDistance(id: DioramaId, x: number, z: number) {
  if (id === 'tidewatch' || id === 'star-ferry') return Infinity
  return Math.hypot(x - trackCentre(id,z), Math.max(0,z,-19-z))
}

export function elevation(x: number, z: number, id?: DioramaId) {
  if (id === 'star-ferry' || id === 'tidewatch') return 0
  const r = Math.hypot(x, z)
  const rise = .63 * Math.sin(x * .25 + z * .09) + .49 * Math.sin(z * .42 - x * .14)
  const rough = .14 * Math.cos(z * 1.18 + x * .56) + .038 * Math.sin(x * 2.8 - z * 2.87)
  const base = fade(r, 3.1, 12) * (.32 + rough + rise * .61) +
    fade(r, 11, 33) * (1.37 + 1.83 * Math.sin(z * .17 - x * .12)) - fade(r, 38, 65) * 4
  if (!id) return base
  const track = 1 - fade(trackDistance(id, x, z), 1.55, 3.5)
  const grade = .04 + 1.12 * fade(-z, 2.2, 15.2)
  if (id !== 'aurora-post') return base + track * (grade - base)
  const coast = Math.hypot(x * .74, z + 7.3) + .55*Math.cos(1.75*x+z)
  const basin = (1 - fade(coast, 7.8, 9.9))*fade(r, 2.23, 3.3)
  const ground = base * (1 - basin) - .23 * basin
  return ground + track * (grade - ground)
}
