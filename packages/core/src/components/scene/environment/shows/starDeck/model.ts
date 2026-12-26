import { seededRandom } from '../../../avatar/orb/orbRandom'

/**
 * The ship, drawn in lines of light for the table in its lounge. It flies toward +X, it is 0.58 m long, and its middle
 * is at 0. A long slender hull carries a ring that turns to give weight, a round lounge with a wide window at the bow,
 * three fins that give off heat, and four engines.
 */
export interface Line {
  from: readonly [number, number, number]
  to: readonly [number, number, number]
  /** Which way is out there: lines on the far side are fainter. */
  out: readonly [number, number, number]
  /** How bright, and how thick, in millimetres. */
  light: number
  thick: number
  /**
   * 0 stands still in the ship, 1 turns with the ring, 2 is a star that it passes, 3 is the place where the visitor is,
   * and 4 is a beam from the table, which does not turn with the ship.
   */
  kind: 0 | 1 | 2 | 3 | 4
}

type Point = [number, number, number]

const tau = Math.PI * 2

/** How thick the hull is along its length: x and radius, from the bow to the stern. */
const hull: [number, number][] = [
  [0.29, 0.004],
  [0.275, 0.016],
  [0.25, 0.021],
  [0.17, 0.017],
  [0.15, 0.024],
  [0.06, 0.029],
  [-0.02, 0.029],
  [-0.05, 0.022],
  [-0.12, 0.022],
  [-0.145, 0.036],
  [-0.215, 0.04],
  [-0.235, 0.028]
]

export function linesOfShip(): Line[] {
  const lines: Line[] = []
  const add = (from: Point, to: Point, out: Point, light: number, thick: number, kind: Line['kind'] = 0) =>
    lines.push({ from, to, out, light, thick, kind })
  const onRing = (x: number, radius: number, angle: number): Point => [
    x,
    Math.cos(angle) * radius,
    Math.sin(angle) * radius
  ]
  const ring = (x: number, radius: number, steps: number, light: number, thick: number, kind: Line['kind'] = 0) => {
    for (let i = 0; i < steps; i++) {
      const [a, b] = [(i / steps) * tau, ((i + 1) / steps) * tau]
      add(onRing(x, radius, a), onRing(x, radius, b), onRing(0, 1, (a + b) / 2), light, thick, kind)
    }
  }

  // The hull: ribs all round, and long lines between them.
  hull.forEach(([x, radius], i) => {
    ring(x, radius, 16, i % 3 === 1 ? 0.9 : 0.55, i % 3 === 1 ? 1.1 : 0.8)
    const next = hull[i + 1]
    if (next)
      for (let k = 0; k < 8; k++) {
        const angle = ((k + 0.5) / 8) * tau
        add(onRing(x, radius, angle), onRing(next[0], next[1], angle), onRing(0, 1, angle), 0.5, 0.8)
      }
  })
  for (let i = 1; i < 9; i++) ring(0.15 - i * 0.021, 0.0285, 12, 0.25, 0.6)

  // The lounge at the bow, flat and round, with its window at the front.
  const [lounge, wide, high] = [0.205, 0.055, 0.017]
  for (const [level, share, light] of [
    [-1, 0.72, 0.6],
    [-0.35, 1, 0.8],
    [0.55, 1, 0.8],
    [1, 0.7, 0.6]
  ])
    for (let i = 0; i < 32; i++) {
      const [a, b] = [(i / 32) * tau, ((i + 1) / 32) * tau]
      const at = (angle: number): Point => [
        lounge + Math.cos(angle) * wide * share,
        0.012 + level * high,
        Math.sin(angle) * wide * share
      ]
      add(at(a), at(b), [Math.cos((a + b) / 2), level * 0.5, Math.sin((a + b) / 2)], light, 1)
    }
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * tau
    const front = Math.cos(angle) > 0.18
    const at = (level: number, share: number): Point => [
      lounge + Math.cos(angle) * wide * share,
      0.012 + level * high,
      Math.sin(angle) * wide * share
    ]
    const out: Point = [Math.cos(angle), 0, Math.sin(angle)]
    add(at(-0.35, 1), at(0.55, 1), out, front ? 1.5 : 0.4, front ? 1.6 : 0.8)
    if (i % 2 === 0) add(at(0.55, 1), at(1, 0.7), [out[0], 0.6, out[2]], 0.4, 0.7)
    if (i % 2 === 0) add(at(-0.35, 1), at(-1, 0.72), [out[0], -0.6, out[2]], 0.35, 0.7)
  }

  // The ring, on six spokes. It has thickness: four circles, and frames between them.
  const [middle, inner, outer, half] = [0.015, 0.128, 0.152, 0.013]
  for (const [x, radius, light] of [
    [middle - half, inner, 0.55],
    [middle + half, inner, 0.55],
    [middle - half, outer, 0.95],
    [middle + half, outer, 0.95]
  ])
    ring(x, radius, 48, light, 1, 1)
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * tau
    const out = onRing(0, 1, angle)
    add(
      onRing(middle - half, outer, angle),
      onRing(middle + half, outer, angle),
      out,
      i % 3 ? 0.5 : 1.1,
      i % 3 ? 0.8 : 1.3,
      1
    )
    if (i % 3 === 0)
      for (const side of [-half, half])
        add(onRing(middle + side, inner, angle), onRing(middle + side, outer, angle), out, 0.5, 0.8, 1)
  }
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * tau
    for (const side of [-0.05, 0.05])
      add(
        onRing(middle, 0.029, angle + side * 1.6),
        onRing(middle, inner, angle + side),
        onRing(0, 1, angle),
        0.6,
        0.8,
        1
      )
    for (let k = 1; k < 5; k++) {
      const radius = 0.029 + (k / 5) * (inner - 0.029)
      add(onRing(middle, radius, angle - 0.05), onRing(middle, radius, angle + 0.05), onRing(0, 1, angle), 0.45, 0.7, 1)
    }
  }

  // Three fins, swept back.
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * tau
    const corner = (x: number, radius: number): Point => onRing(x, radius, angle)
    const outline = [corner(-0.045, 0.024), corner(-0.115, 0.108), corner(-0.175, 0.108), corner(-0.14, 0.036)]
    const side = onRing(0, 1, angle + tau / 4)
    outline.forEach((from, k) => k < 3 && add(from, outline[k + 1], side, 0.9, 1))
    for (let k = 1; k < 6; k++) {
      const share = k / 6
      const between = (a: Point, b: Point): Point => [0, 1, 2].map((n) => a[n] + (b[n] - a[n]) * share) as Point
      add(between(outline[0], outline[1]), between(outline[3], outline[2]), side, 0.4, 0.6)
    }
  }

  // Four engines round the stern: bells that open to the back.
  for (let i = 0; i < 4; i++) {
    const angle = ((i + 0.5) / 4) * tau
    const [, y, z] = onRing(0, 0.036, angle)
    const bell: [number, number][] = [
      [-0.2, 0.009],
      [-0.235, 0.01],
      [-0.25, 0.017],
      [-0.285, 0.022]
    ]
    const at = (k: number, turn: number): Point => [
      bell[k][0],
      y + Math.cos(turn) * bell[k][1],
      z + Math.sin(turn) * bell[k][1]
    ]
    bell.forEach((_, k) => {
      for (let n = 0; n < 12; n++) {
        const [a, b] = [(n / 12) * tau, ((n + 1) / 12) * tau]
        add(at(k, a), at(k, b), onRing(0, 1, (a + b) / 2), k === 3 ? 1.3 : 0.5, k === 3 ? 1.2 : 0.7)
        if (k < 3 && n % 2 === 0) add(at(k, a), at(k + 1, a), onRing(0, 1, a), 0.4, 0.6)
      }
    })
  }

  // A soft glow round all of it.
  add([-0.24, 0, 0], [0.24, 0.004, 0], [0, 0, 0], 0.075, 80)
  add([lounge, 0.012, 0], [lounge, 0.012, 0], [0, 0, 0], 0.09, 90)
  for (let i = 0; i < 12; i++)
    add(
      onRing(middle, 0.14, (i / 12) * tau),
      onRing(middle, 0.14, ((i + 1) / 12) * tau),
      onRing(0, 1, ((i + 0.5) / 12) * tau),
      0.03,
      42,
      1
    )

  // The visitor is here.
  add([lounge + 0.012, 0.012, 0], [lounge + 0.012, 0.012, 0], [0, 1, 0], 2.4, 4.5, 3)

  // Twelve beams come up from the lenses in the table and carry it, and a broad one from the lens in the middle.
  const table = -0.375
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * tau
    const at = (y: number, radius: number): Point => [Math.sin(angle) * radius, y, Math.cos(angle) * radius]
    add(at(table, 0.15), at(0.24, 0.29), [0, 0, 0], 0.42, 40, 4)
  }
  add([0, table, 0], [0, 0.2, 0], [0, 0, 0], 0.42, 95, 4)

  // Stars that run past it during a jump.
  const random = seededRandom(7)
  for (let i = 0; i < 70; i++) {
    const [angle, radius, x] = [random() * tau, 0.06 + 0.2 * Math.sqrt(random()), random()]
    add(
      [x, Math.cos(angle) * radius, Math.sin(angle) * radius],
      [x, 0, 0],
      [0, 0, 0],
      0.4 + 1.2 * random() ** 2,
      0.9,
      2
    )
  }
  return lines
}
