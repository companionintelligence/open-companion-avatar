/** Directions and small sums on them, for the numbers that the shaders are written with. */
export type Way = readonly [number, number, number]

export const degree = Math.PI / 180

/** The way to a place in the sky: degrees to the right of straight ahead, and degrees up. */
export const wayTo = (aside: number, up: number): Way => [
  Math.sin(aside * degree) * Math.cos(up * degree),
  Math.sin(up * degree),
  -Math.cos(aside * degree) * Math.cos(up * degree)
]

const cross = (a: Way, b: Way): Way => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Way): Way => {
  const length = Math.hypot(...a)
  return [a[0] / length, a[1] / length, a[2] / length]
}
const both = (a: Way, s: number, b: Way, t: number): Way => [
  a[0] * s + b[0] * t,
  a[1] * s + b[1] * t,
  a[2] * s + b[2] * t
]

/** To the right and up, as seen by somebody who looks `ahead` with the head leaned by `roll` degrees. */
export function frameOf(ahead: Way, roll: number): { right: Way; up: Way } {
  const level = unit(cross(ahead, [0, 1, 0]))
  const upright = cross(level, ahead)
  const [c, s] = [Math.cos(roll * degree), Math.sin(roll * degree)]
  return { right: both(level, c, upright, s), up: both(level, -s, upright, c) }
}

/** The normal of a flat ring there, of which one sees the upper side from `above` degrees over its edge. */
export const ringNormal = (ahead: Way, roll: number, above: number): Way =>
  both(frameOf(ahead, roll).up, Math.cos(above * degree), ahead, -Math.sin(above * degree))

/** For GLSL. */
export const glslNumber = (value: number): string => value.toFixed(6)
export const glslWay = (way: Way): string => `vec3(${way.map(glslNumber).join(', ')})`
