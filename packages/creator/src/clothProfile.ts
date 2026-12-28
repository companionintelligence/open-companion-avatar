import type { Recipe } from './types'
import type { Point } from './tailor'

export const hemCount = 12
export const hemName = (i: number) => 'Hem_' + i
export function bodyCapsules(r: Recipe) {
  const d = 1 + r.build * 0.0016
  const w = (1 + r.build * 0.0026) * (0.093 + 0.00028 * (r.hips ?? 0))
  const bodies: { name: string; offset: Point; tail: Point; radius: number }[] = [
    {
      name: 'Hips',
      offset: [-w, -0.003, 0],
      tail: [w, -0.003, 0],
      radius: Math.min(0.089 * d, 0.068 * (1 + r.build * 0.0026))
    }
  ]
  // Leg joints use the local +Y axis along the femur.
  for (const name of ['LeftUpLeg', 'RightUpLeg']) {
    bodies.push({ name, offset: [0, 0, 0], tail: [0, 0.26, 0], radius: 0.078 * d })
  }
  return bodies
}
