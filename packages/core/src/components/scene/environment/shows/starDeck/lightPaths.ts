import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three'

/**
 * The way light takes round a black hole, worked out once, so that the shader has only to look it up.
 *
 * All lengths are in radii of the hole. A ray that would pass it at a distance `b` turns round it by an angle, and at
 * each angle it is `1 / u` away. `u'' = 1.5 u² - u` is all of the physics. The columns are `b`, closer together where
 * it matters: a ray that comes nearer than `caught` never gets out. The rows are angles from 0 to half a turn, and each
 * place holds `u` there, half a turn later, and by how much the ray is bent in the end.
 */
export const caught = 1.5 * Math.sqrt(3)
export const farthest = 15

const [columns, rows, steps] = [256, 64, 4]

export function lightPaths(): DataTexture {
  const data = new Uint16Array(columns * rows * 4)
  const half = DataUtils.toHalfFloat
  const turn = Math.PI / (rows - 1) / steps
  for (let i = 0; i < columns; i++) {
    const x = (i + 0.5) / columns
    const b = Math.max(
      x < 0.5 ? caught * (1 - (1 - 2 * x) ** 2) : caught + (farthest - caught) * (2 * x - 1) ** 2,
      1e-3
    )
    let [u, speed, bend] = [0, 1 / b, 6]
    let [inside, away] = [false, false]
    // The third half turn is not kept, but the rays that only just get away do so in it.
    for (let j = 0; j < 3 * (rows - 1) + 1; j++) {
      const seen = half(inside ? 1.4 : away ? 0 : u)
      // The end of one half turn is the start of the next.
      const third = Math.floor(j / (rows - 1))
      const row = j % (rows - 1)
      if (third < 2) data[(row * columns + i) * 4 + third] = seen
      if (row === 0 && (third === 1 || third === 2)) data[((rows - 1) * columns + i) * 4 + third - 1] = seen
      for (let k = 0; k < steps && !inside && !away; k++) {
        speed += (1.5 * u * u - u) * turn * 0.5
        u += speed * turn
        speed += (1.5 * u * u - u) * turn * 0.5
        if (u > 1.4) inside = true
        if (u < 0) {
          away = true
          bend = Math.min((j * steps + k + 1) * turn - u / speed - Math.PI, 6)
        }
      }
    }
    for (let j = 0; j < rows; j++) data[(j * columns + i) * 4 + 2] = half(bend)
  }
  const table = new DataTexture(data, columns, rows, RGBAFormat, HalfFloatType)
  table.minFilter = table.magFilter = LinearFilter
  table.needsUpdate = true
  return table
}
