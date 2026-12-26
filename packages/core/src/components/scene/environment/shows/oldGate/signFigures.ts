import { DataTexture, LinearFilter, RedFormat, UnsignedByteType, type IUniform } from 'three'

/**
 * The figures carved in the old gate. They are invented: rings, arcs, dots and short strokes, from no script and with
 * no meaning. Each lies in a square from -1 to 1, with +Y up.
 */
type Mark =
  | readonly ['ring', x: number, y: number, radius: number]
  /** From one angle to a larger one, degrees, counterclockwise from the right. */
  | readonly ['arc', x: number, y: number, radius: number, from: number, to: number]
  | readonly ['dot', x: number, y: number]
  | readonly ['stroke', x0: number, y0: number, x1: number, y1: number]

/** Half as wide as the stroke of the chisel, and as a dot. */
const chisel = 0.075
const point = 0.13

/** In the order of `signs` in `measures.ts`, and the palm's ring as the last. */
const figures: readonly (readonly Mark[])[] = [
  // Left and right at the foot: something rises over a line, and three moons.
  [
    ['stroke', -0.72, -0.28, 0.72, -0.28],
    ['arc', 0, -0.28, 0.5, 0, 180],
    ['dot', 0, -0.68],
    ['dot', 0, 0.62]
  ],
  [
    ['ring', 0, 0, 0.36],
    ['dot', -0.68, 0],
    ['dot', 0.68, 0],
    ['arc', 0, 0, 0.72, 50, 130],
    ['arc', 0, 0, 0.72, 230, 310]
  ],
  // Water, and a shell.
  [
    ['arc', -0.36, 0, 0.36, 0, 180],
    ['arc', 0.36, 0, 0.36, 180, 360],
    ['dot', -0.36, -0.42],
    ['dot', 0.36, 0.42]
  ],
  [
    ['arc', 0, -0.55, 1.12, 48, 132],
    ['stroke', 0, -0.4, 0, 0.3],
    ['stroke', -0.2, -0.36, -0.5, 0.16],
    ['stroke', 0.2, -0.36, 0.5, 0.16],
    ['dot', 0, -0.7]
  ],
  // A pod, and two bows with a stone between them.
  [
    ['arc', 0.62, 0, 0.96, 128, 232],
    ['arc', -0.62, 0, 0.96, -52, 52],
    ['dot', 0, 0.3],
    ['dot', 0, -0.3]
  ],
  [
    ['arc', -0.86, 0, 0.62, -62, 62],
    ['arc', 0.86, 0, 0.62, 118, 242],
    ['dot', 0, 0.55],
    ['dot', 0, -0.55]
  ],
  // The wedges, from the right end of the arch over the keystone to the left.
  [
    ['ring', 0, 0, 0.3],
    ['stroke', 0, 0.46, 0, 0.8],
    ['stroke', -0.4, -0.23, -0.7, -0.4],
    ['stroke', 0.4, -0.23, 0.7, -0.4]
  ],
  [
    ['ring', 0, -0.1, 0.62],
    ['ring', 0, -0.4, 0.3],
    ['dot', 0, 0.76]
  ],
  [
    ['ring', 0, 0, 0.38],
    ['dot', -0.58, -0.58],
    ['dot', 0.58, -0.58],
    ['dot', 0.58, 0.58],
    ['dot', -0.58, 0.58]
  ],
  // Four leaves that turn their backs on each other.
  [
    ['arc', -0.82, -0.82, 0.64, 0, 90],
    ['arc', 0.82, -0.82, 0.64, 90, 180],
    ['arc', 0.82, 0.82, 0.64, 180, 270],
    ['arc', -0.82, 0.82, 0.64, 270, 360],
    ['dot', 0, 0]
  ],
  [
    ['arc', 0, 0.78, 0.66, 210, 330],
    ['arc', 0, -0.78, 0.66, 30, 150],
    ['dot', -0.6, 0],
    ['dot', 0.6, 0]
  ],
  // The keystone: a gate in a gate.
  [
    ['arc', 0, -0.05, 0.68, 0, 180],
    ['stroke', -0.68, -0.05, -0.68, -0.66],
    ['stroke', 0.68, -0.05, 0.68, -0.66],
    ['arc', 0, -0.05, 0.34, 0, 180],
    ['stroke', -0.34, -0.05, -0.34, -0.66],
    ['stroke', 0.34, -0.05, 0.34, -0.66],
    ['dot', 0, -0.4]
  ],
  [
    ['ring', 0, 0.44, 0.27],
    ['ring', -0.45, -0.34, 0.27],
    ['ring', 0.45, -0.34, 0.27],
    ['dot', 0, -0.06]
  ],
  // Something small goes round something large.
  [
    ['ring', 0, 0, 0.3],
    ['arc', 0, 0, 0.7, 78, 372],
    ['dot', 0.5, 0.5]
  ],
  // Rain over a hill.
  [
    ['arc', 0, -0.66, 0.64, 0, 180],
    ['stroke', -0.46, 0.24, -0.46, 0.5],
    ['stroke', 0, 0.36, 0, 0.72],
    ['stroke', 0.46, 0.24, 0.46, 0.5]
  ],
  // A spiral.
  [
    ['arc', 0, 0, 0.2, 180, 360],
    ['arc', -0.1, 0, 0.3, 0, 180],
    ['arc', 0.05, 0, 0.45, 180, 360],
    ['arc', -0.075, 0, 0.575, 0, 180],
    ['dot', -0.65, -0.32]
  ],
  [
    ['arc', 0, -0.62, 0.42, 0, 180],
    ['arc', 0, -0.62, 0.84, 25, 155],
    ['dot', 0, 0.62],
    ['dot', -0.5, 0.48],
    ['dot', 0.5, 0.48]
  ],
  // For the palm.
  [
    ['ring', 0, 0, 0.84],
    ['arc', 0, 0, 0.52, 20, 70],
    ['arc', 0, 0, 0.52, 110, 160],
    ['arc', 0, 0, 0.52, 200, 250],
    ['arc', 0, 0, 0.52, 290, 340],
    ['dot', 0, 0]
  ]
]

/** How far a place is from a mark's edge: negative within it. */
function distance(mark: Mark, x: number, y: number): number {
  const [dx, dy] = [x - mark[1], y - mark[2]]
  if (mark[0] === 'dot') return Math.hypot(dx, dy) - point
  if (mark[0] === 'ring') return Math.abs(Math.hypot(dx, dy) - mark[3]) - chisel
  if (mark[0] === 'stroke') {
    const [bx, by] = [mark[3] - mark[1], mark[4] - mark[2]]
    const t = Math.min(1, Math.max(0, (dx * bx + dy * by) / (bx * bx + by * by)))
    return Math.hypot(dx - bx * t, dy - by * t) - chisel
  }
  const [, , , radius, from, to] = mark
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  if ((((angle - from) % 360) + 360) % 360 <= to - from) return Math.abs(Math.hypot(dx, dy) - radius) - chisel
  const end = (degrees: number) => {
    const a = (degrees * Math.PI) / 180
    return Math.hypot(dx - radius * Math.cos(a), dy - radius * Math.sin(a))
  }
  return Math.min(end(from), end(to)) - chisel
}

/** The picture of all figures: its columns and rows, and how far from the middle of a cell its edge is. */
export const sheet = { columns: 6, rows: 3, reach: 1.15, deepest: 0.5 } as const
const cell = 48
let picture: IUniform<DataTexture> | undefined

/**
 * All figures in one picture that says how far each dot is from the nearest stroke, from `-deepest` as black to
 * `deepest` as white. So a small picture has sharp strokes from close by, and a glow of any width round them.
 */
export function signSheet(): IUniform<DataTexture> {
  if (picture) return picture
  const [wide, tall] = [sheet.columns * cell, sheet.rows * cell]
  const data = new Uint8Array(wide * tall)
  figures.forEach((figure, i) => {
    const [left, low] = [(i % sheet.columns) * cell, Math.floor(i / sheet.columns) * cell]
    const at = (n: number) => (((n + 0.5) / cell) * 2 - 1) * sheet.reach
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < cell; x++) {
        const d = figure.reduce((least, mark) => Math.min(least, distance(mark, at(x), at(y))), 9)
        data[(low + y) * wide + left + x] = Math.round(255 * Math.min(1, Math.max(0, d / (2 * sheet.deepest) + 0.5)))
      }
  })
  const texture = new DataTexture(data, wide, tall, RedFormat, UnsignedByteType)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  return (picture = { value: texture })
}
