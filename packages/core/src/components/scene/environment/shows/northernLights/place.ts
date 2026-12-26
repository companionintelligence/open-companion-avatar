/**
 * Where things are on the frozen lake, metres. The numbers at the top of `scripts/rooms/northern_lights.py`: the room
 * was built round them, so one changes only together with the other.
 */

/** The ice lies this far under the jetty's boards. */
export const iceLevel = -0.35
/** An ellipse: its middle, and half as wide and as long as it is. */
export const lake = { x: 0, z: -22, wide: 30, long: 25 }
/** The boards end here, over the ice, and are this wide to each side. */
export const jettyEnd = -2.45
export const jettySide = 2.7
/** Stones that stand in the ice: where, and half as wide, as high and half as deep as each is. */
export const stones: readonly { at: readonly [number, number]; size: readonly [number, number, number] }[] = [
  { at: [-3.1, -8.2], size: [0.475, 0.7, 0.375] },
  { at: [-2.1, -8.9], size: [0.25, 0.46, 0.225] },
  { at: [4.6, -9.6], size: [0.65, 0.9, 0.475] }
]
/** The post that the frost comes from, and where the largest crystals come up. */
export const frostedPost = { x: 2.15, z: -2.05 }
export const crystalHeart = { x: 1.9, z: -3.7 }

/** The flames in the lanterns of ice: on the crate, at the jetty's end, along its sides, on the path to the hut. */
export const flames: readonly (readonly [number, number, number])[] = [
  [-2.26, 0.53, 0.24],
  [-1.98, 0.51, 0.33],
  [-2.17, 0.52, 0.57],
  [-0.86, 0.13, -2.31],
  [0.84, 0.12, -2.32],
  [1.08, 0.14, -2.3],
  [-2.52, 0.19, -1.42],
  [2.53, 0.18, -1.3],
  [-2.53, 0.19, 1.75],
  [2.53, 0.19, 1.35],
  [-2.5, 0.19, 3.35],
  [2.5, 0.2, 3.25],
  [-0.86, 0.17, 5.25],
  [0.98, 0.17, 5.7],
  [0.02, 0.21, 7.45],
  [1.96, 0.23, 6.85],
  [1.4, 0.25, 8.75]
]

/** The cabin across the lake: its windows, the lamp at its door, the lights on the way down to the ice, its chimney. */
export const windows: readonly (readonly [number, number, number])[] = [
  [-8.2, 2.01, -48.22],
  [-6.35, 2.01, -48.68]
]
export const porch: readonly [number, number, number] = [-5.73, 2.16, -48.71]
export const wayDown: readonly (readonly [number, number, number])[] = [
  [-5.2, 0.6, -47.7],
  [-3.95, 0.4, -46.95],
  [-4.5, 0.3, -46.2],
  [-3.25, 0.2, -45.45]
]
export const chimney: readonly [number, number, number] = [-6.11, 5.25, -51.64]

/** The hut on the shore behind the visitor: its window, the lamp by its door, the top of its pipe. */
export const hut: Record<'window' | 'lamp' | 'pipe', readonly [number, number, number]> = {
  window: [3.47, 1.44, 8.77],
  lamp: [1.91, 1.81, 9.37],
  pipe: [4.29, 3.67, 10.65]
}
