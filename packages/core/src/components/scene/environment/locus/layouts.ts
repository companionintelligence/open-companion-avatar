import type { Point, Stage, Vec3 } from '@ci-avatar/engine/walk'

type Rect = [minX: number, minZ: number, maxX: number, maxZ: number]

/**
 * Room measurements in metres. Turn the model about Y after subtracting origin.
 * The survey grid faces the view, so its −Z is the view and +Z is the visitor.
 * Boxes describe the actual edges of furniture and floor. The walker adds its own clearance.
 */
function room(
  origin: Vec3,
  yaw: number,
  distance: number,
  bounds: Rect,
  obstacles: Rect[],
  left: [number, number],
  right: [number, number]
) {
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const cx = origin[0] * cos + origin[2] * sin
  const cz = origin[2] * cos - origin[0] * sin
  const point = (x: number, z: number): Point => ({ x: x - cx, z: z - cz })
  const box = ([x, z, endX, endZ]: Rect) => [point(x, z), point(endX, z), point(endX, endZ), point(x, endZ)]
  const floor: Stage['floor'] = { bounds: [box(bounds)], objects: obstacles.map(box), circles: [] }
  return { origin, yaw, distance, floor, left: point(...left), right: point(...right) }
}

const across = Math.PI / 2

export const layouts = {
  // The cab points down the +X axis. The forward seat and the aisle need separate widths.
  'ocean-line-car': room(
    [1.08, 0.013, 0], across, 2.7,
    [-1.15, -3.44, 1.15, 3.1],
    [[-1.15, -2.4, -0.45, 3.1], [0.45, -2.4, 1.15, 3.1], [-0.41, -3.4, 0.41, -2.56]],
    [-0.1, -2.15], [0.12, -0.47]
  ),
  // Between the glass doors and the reflecting pool. Leave a passage behind the deck chairs.
  'horizon-atelier': room(
    [1.16, 0.2, 4.78], Math.PI, 1.95,
    [-4.04, -5.34, 4.18, -2.71],
    [[0.78, -4.74, 2.87, -3.88], [-4.04, -5.34, -3.39, -4.33]],
    [-2.25, -4.48], [0, -4.47]
  ),
  // Ground floor, clear of the window desk, lounge chair and stair landing.
  'atrium-loft': room(
    [-2.35, 0.31, 1.25], Math.PI, 3.15,
    [-1.15, -3.94, 5.32, 2.46],
    [
      [-0.45, -3.04, 1.66, -1.55],
      [3.82, -3.01, 5.32, -1.42],
      [-1.15, 0.72, -0.18, 2.46],
      [4.3, 1.6, 5.32, 2.46]
    ],
    [0.48, -0.62], [3.89, -0.94]
  ),
  // The dry terrace lane wraps around the fire table and stops at the pool coping.
  'hilltop-villa': room(
    [0.07, 0, -4.4], 0, 3.25,
    [-4.68, -6.78, 5.52, -0.47],
    [
      [-4.68, -4.36, -2.08, -3.59],
      [-1.51, -5.15, -0.56, -3.02],
      [-4.68, -2.8, -3.45, -1.7],
      [2.24, -4.27, 4.85, -0.96],
      [1.75, -4.54, 2.14, -4.18]
    ],
    [-2.83, -5.92], [1.49, -5.05]
  ),
  // The gravel garden is recessed. Keep the low cushions with the tea table.
  'moon-viewing-tea-deck': room(
    [-0.63, 0, 0.08], 0, 2.33,
    [-3.03, -2.6, 3, 2.6],
    [
      [-3.03, -2.6, -0.34, -0.5],
      [0.41, -1.6, 1.7, 0.86],
      [1.92, 1.45, 2.21, 1.79],
      [2.71, 0.08, 3, 0.41],
      [2.57, -2.6, 3, -2.17]
    ],
    [-2.24, 0.01], [1.13, 1.46]
  ),
  // The inner edge of the west gallery follows the reflecting pool.
  'courtyard-gallery': room(
    [2.9, 0.32, 1.45], Math.PI, 2.94,
    [-5.9, -4.56, -2.06, 3.77],
    [
      [-5.9, -4.56, -5.16, -3.49],
      [-5.46, -2.83, -3.13, -1.97],
      [-4.62, -2, -3.96, -1.36],
      [-5.9, -1.07, -4.02, 1.65]
    ],
    [-3.52, -0.72], [-2.56, -3.46]
  ),
  'christmas-cabin-living-room': room(
    [0, 0, -1.75], 0, 3,
    [-2.48, -3.39, 3.17, 2.31],
    [
      [-2.48, -3.39, -0.99, -0.97],
      [-0.46, -0.8, 0.08, 0.32],
      [0.71, -1.34, 1.67, 0.82],
      [1.9, -1.27, 3.17, 0.25],
      [-1.98, 1, -0.91, 2.05],
      [2.56, -3.39, 3.17, -2.61],
      [2.72, -1.74, 3.17, -1.27]
    ],
    [-0.61, -1.57], [1.6, -2.13]
  ),
  'cloud-garden-cabin': room(
    [0.34, 0, -1.98], 0, 2.93,
    [-2.48, -4, 2.38, 3.03],
    [
      [-2.48, -3.39, -0.63, -2.61],
      [-0.87, -1.02, 0.87, 0.41],
      [1.37, 0.4, 2.38, 1.59],
      [1.94, -2.69, 2.38, -1.53],
      [-2.48, -2.22, -2.12, -1.53]
    ],
    [-1.67, -1.69], [1.46, -2.95]
  ),
  'tidal-veranda': room(
    [-1.45, 0.017, -0.94], 0, 2.68,
    [-3.54, -1.89, 5.51, 1.86],
    [
      [-3.54, -1.89, -2.5, -0.23],
      [-2.24, -1.89, -1.8, -1.7],
      [-0.86, -1.89, 4.25, -0.65],
      [0.09, -0.7, 0.81, 0.26],
      [2.57, -0.7, 3.29, 0.26],
      [4.11, -1.89, 5.51, -1.28]
    ],
    [-2.71, 0.75], [0.96, 1.04]
  ),
  // The lantern room is thirty metres above the shore. Stay inside the window ring.
  'lighthouse-lantern-room': room(
    [-0.98, 30, -1.47], Math.PI, 1.96,
    [-1.14, 0.44, 2.84, 2.5],
    [
      [-1.14, 0.44, 1.02, 1.04],
      [-1.14, 1.90, -0.19, 2.5],
      [0.48, 1.88, 0.94, 2.5],
      [1.7, 1.94, 2.84, 2.5],
      [1.64, 0.44, 2.31, 0.79]
    ],
    [-0.64, 1.45], [2.4, 1.34]
  ),
  // The first bay has two benches and a planter. Beyond it the colonnade curves.
  'cloud-promenade-terrace': room(
    [1.88, 0, -6.45], across, 3.1,
    [-9.81, -7.44, -2.22, 4.05],
    [
      [-7.81, -3.75, -5.78, -3.12],
      [-5.72, -6.54, -4.67, -4.21],
      [-5.61, -2.27, -4.73, -1.29],
      [-9.53, -7.44, -8.51, -6.56],
      [-4.37, -7.44, -3.39, -6.56]
    ],
    [-8.89, -2.3], [-4.1, -2.8]
  ),
  'free-capsule': room(
    [-0.08, 0, -0.42], 0, 2.11,
    [-1.75, -1.89, 1.76, 1.74],
    [[-1.75, -1.31, -0.67, -0.06], [0.78, -1.35, 1.76, -0.06]],
    [-1.23, 0.77], [1.05, 0.72]
  )
} as const
