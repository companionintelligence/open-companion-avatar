import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'

export interface Net {
  at: readonly [number, number, number]
  /** Metres. */
  radius: number
  /** How many panes from one corner of the solid to the next. */
  fine: number
  /** The heights between which it is built, from -1 to 1. */
  from: number
  to: number
  /** A bubble is seen from outside: its rim shines, and nothing touches it. */
  bubble?: boolean
}

/** Outside the window, all round the front of the ship. */
export const net: Net = { at: [0, 1.6, 0], radius: 6.2, fine: 9, from: -0.24, to: 0.5 }

const golden = (1 + Math.sqrt(5)) / 2
/** The twelve corners of the solid that the net is laid on, turned so that none of them faces the room. */
const corners = [
  [-1, golden, 0],
  [1, golden, 0],
  [-1, -golden, 0],
  [1, -golden, 0],
  [0, -1, golden],
  [0, 1, golden],
  [0, -1, -golden],
  [0, 1, -golden],
  [golden, 0, -1],
  [golden, 0, 1],
  [-golden, 0, -1],
  [-golden, 0, 1]
].map(([x, y, z]) =>
  new Vector3(x, y, z)
    .normalize()
    .applyAxisAngle(new Vector3(1, 0, 0), 0.23)
    .applyAxisAngle(new Vector3(0, 1, 0), 0.41)
)
const sides = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1]
]

/**
 * A ball of six-sided panes, with a radius of 1 and `fine` panes from one corner of the solid to the next. `within`
 * says which panes are needed, by the way to their middle. Each pane is a fan of triangles round its middle: `pane` is
 * that middle and a number by chance, the same all over the pane, and `inner` goes from 0 at its edge to 1.
 */
// After VFX Forge, "effects/shield.js" (MIT, © 2026 Kevin Ngo).
export function latticeSphere(fine: number, within: (middle: Vector3) => boolean = () => true): BufferGeometry {
  const angle = corners[0].angleTo(corners[11])
  const part = Array.from({ length: fine + 1 }, (_, i) => Math.sin((i * angle) / fine))
  const random = seededRandom(66)
  // The sides of the solid share the panes on their edges, so each goes by its corners and how near it is to them.
  const panes = new Map<string, { middle: Vector3; chance: number; rim: Vector3[] }>()
  for (const side of sides) {
    const at = (i: number, j: number) => {
      const near = [i, j, fine - i - j]
      const name = [0, 1, 2]
        .filter((n) => near[n])
        .map((n) => `${side[n]}:${near[n]}`)
        .sort()
        .join()
      let pane = panes.get(name)
      if (!pane) {
        const middle = new Vector3()
        near.forEach((share, n) => middle.addScaledVector(corners[side[n]], part[share]))
        panes.set(name, (pane = { middle: middle.normalize(), chance: random(), rim: [] }))
      }
      return pane
    }
    // Between three panes lies one point, as far from the middle of each, and there their corners meet.
    const join = (...three: ReturnType<typeof at>[]) => {
      const [a, b, c] = three.map(({ middle }) => middle)
      const corner = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
      if (corner.dot(a) < 0) corner.negate()
      for (const { rim } of three) rim.push(corner)
    }
    for (let i = 0; i <= fine; i++)
      for (let j = 0; j <= fine - i; j++) {
        at(i, j)
        if (i + j < fine) join(at(i, j), at(i + 1, j), at(i, j + 1))
        if (i + j < fine - 1) join(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1))
      }
  }
  const [position, pane, inner]: number[][] = [[], [], []]
  const [across, up] = [new Vector3(), new Vector3()]
  for (const { middle, chance, rim } of panes.values()) {
    if (!within(middle)) continue
    across.set(0.3, 0.9, 0.31).cross(middle).normalize()
    up.crossVectors(middle, across)
    const turn = (corner: Vector3) => Math.atan2(corner.dot(up), corner.dot(across))
    rim.sort((a, b) => turn(a) - turn(b))
    const flat = rim.reduce((sum, corner) => sum.add(corner), new Vector3()).divideScalar(rim.length)
    rim.forEach((corner, i) => {
      for (const point of [flat, corner, rim[(i + 1) % rim.length]]) {
        position.push(point.x, point.y, point.z)
        pane.push(middle.x, middle.y, middle.z, chance)
        inner.push(point === flat ? 1 : 0)
      }
    })
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('pane', new Float32BufferAttribute(pane, 4))
  geometry.setAttribute('inner', new Float32BufferAttribute(inner, 1))
  return geometry
}
