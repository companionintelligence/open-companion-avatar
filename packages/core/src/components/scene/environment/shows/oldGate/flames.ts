import type { IUniform } from 'three'

/**
 * How high the flames stand, from 0 (only coals) to 1, and over that for a moment as they catch. What they shine on
 * goes by it as well.
 */
export const flames: IUniform<number> = { value: 1 }
