import { Quaternion, Vector3, Vector4 } from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { crystalHeart, frostedPost } from './place'

/**
 * Ice crystals as solids between flat planes. The planes are kept, because the shader follows the light through each
 * crystal from the plane where it comes in to the one where it goes out.
 *
 * A shape stands on y = 0, is about 1 wide to each side, and is made to fit a crystal by its own width and height.
 */
export interface Shape {
  /** Normal and distance: inside is where dot(normal, place) is less than w. Exactly `most` of them. */
  planes: Vector4[]
  height: number
}

/** As many planes as the shader looks at. A shape with fewer has some that nothing reaches. */
export const most = 14

// After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
const plane = (normal: Vector3, through: Vector3) => {
  const n = normal.clone().normalize()
  return new Vector4(n.x, n.y, n.z, n.dot(through))
}

/** The side of the solid that lies in one plane: a large square, cut by all the others. */
function sideOf(planes: readonly Vector4[], which: number): Vector3[] {
  const own = planes[which]
  const n = new Vector3(own.x, own.y, own.z)
  const u = new Vector3(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0).cross(n).normalize()
  const v = n.clone().cross(u)
  const heart = n.clone().multiplyScalar(own.w)
  let side = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ].map(([a, b]) =>
    heart
      .clone()
      .addScaledVector(u, a * 60)
      .addScaledVector(v, b * 60)
  )
  planes.forEach((other, i) => {
    if (i === which) return
    const over = (p: Vector3) => p.x * other.x + p.y * other.y + p.z * other.z - other.w
    side = side.flatMap((p, k) => {
      const next = side[(k + 1) % side.length]
      const [a, b] = [over(p), over(next)]
      const cut = a * b < 0 ? [p.clone().lerp(next, a / (a - b))] : []
      return a <= 0 ? [p, ...cut] : cut
    })
  })
  return side
}

/** One crystal: a column with `sides` uneven sides, some of its corners cut off, under a slanted roof. */
// After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
function shape(seed: number, sides: number, height: number, blunt: number): Shape {
  const random = seededRandom(seed)
  const planes: Vector4[] = [new Vector4(0, -1, 0, 0.3)]
  const turn = random() * 6.28
  const ways = Array.from({ length: sides }, (_, i) => turn + ((i + (random() - 0.5) * 0.55) / sides) * Math.PI * 2)
  const reach = ways.map(() => 0.74 + random() * 0.34)
  const slim = 0.03 + random() * 0.03
  ways.forEach((way, i) => {
    const out = new Vector3(Math.cos(way), 0, Math.sin(way))
    planes.push(plane(out.clone().setY(slim), out.clone().multiplyScalar(reach[i])))
  })
  const tip = new Vector3((random() - 0.5) * 0.5, height, (random() - 0.5) * 0.5)
  ways.forEach((way, i) => {
    // Some of the roof's sides are missing, so that no crystal has a pencil's point.
    if (i % 2 && random() < 0.5) return
    const lean = blunt + (random() - 0.5) * 0.3
    const about = way + (random() - 0.5) * 0.4
    planes.push(
      plane(
        new Vector3(Math.cos(about) * Math.sin(lean), Math.cos(lean), Math.sin(about) * Math.sin(lean)),
        tip.clone().setY(height - (random() < 0.5 ? random() * 0.5 : 0))
      )
    )
  })
  for (let i = 0; planes.length < most && i < 3; i++) {
    const [a, b] = [i * 2, i * 2 + 1].map((k) => k % sides)
    const way = Math.atan2(Math.sin(ways[a]) + Math.sin(ways[b]), Math.cos(ways[a]) + Math.cos(ways[b]))
    const out = new Vector3(Math.cos(way), 0, Math.sin(way))
    const corner = (reach[a] + reach[b]) / 2 / Math.max(0.4, Math.cos((ways[b] - ways[a]) / 2))
    planes.push(plane(out.clone().setY(slim), out.clone().multiplyScalar(corner * (0.86 + random() * 0.06))))
  }
  while (planes.length < most) planes.push(new Vector4(0, 1, 0, 1000))
  return { planes, height }
}

export const shapes: readonly Shape[] = [
  shape(11, 6, 7.5, 0.95),
  shape(23, 5, 6.2, 0.85),
  shape(37, 6, 5.2, 1.05),
  shape(41, 5, 8.4, 0.9),
  shape(59, 6, 4.4, 0.8)
]

export interface Crystal {
  shape: number
  at: Vector3
  turn: Quaternion
  /** Half as wide as it is, and how high it stands, metres. */
  wide: number
  high: number
  /** When it comes, as a share of the time that all of it takes. */
  birth: number
  seed: number
}

/** How far under the ice the zero of a crystal is, metres. */
export const rooted = 0.01

/**
 * What of a crystal stands above the ice, in the measures of its shape: three corners for each triangle, and the normal
 * of the side it lies in. The piece below would stand out of the ice in its mirror image.
 */
// After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
export function sidesOf({ shape, turn, wide, high }: Crystal): { corners: Vector3[]; normals: Vector3[] } {
  const { planes, height } = shapes[shape]
  const up = new Vector3(0, 1, 0).applyQuaternion(turn.clone().invert())
  const all = [...planes, new Vector4(-up.x * wide, (-up.y * high) / height, -up.z * wide, -rooted)]
  const [corners, normals]: Vector3[][] = [[], []]
  planes.forEach((own, i) => {
    if (own.w > 900) return
    const side = sideOf(all, i)
    const n = new Vector3(own.x, own.y, own.z)
    for (let k = 1; k + 1 < side.length; k++) {
      const [a, b, c] = [side[0], side[k], side[k + 1]]
      const right = b.clone().sub(a).cross(c.clone().sub(a)).dot(n) > 0
      corners.push(a, right ? b : c, right ? c : b)
      normals.push(n, n, n)
    }
  })
  return { corners, normals }
}

/**
 * Where they stand: each cluster has a middle, its tallest crystal, and how many. The first count most. A phone held
 * upright does not show the largest, so where only a few are drawn the one beside the companion is tall as well.
 */
export const crystalClusters: { x: number; z: number; high: number; tall?: number; count: number; few: number; spread: number }[] = [
  { x: crystalHeart.x, z: crystalHeart.z, high: 1.95, count: 13, few: 5, spread: 0.42 },
  { x: -1.12, z: -3.62, high: 0.95, count: 7, few: 3, spread: 0.26 },
  { x: 0.86, z: -4.15, high: 0.8, tall: 1.6, count: 5, few: 4, spread: 0.24 },
  { x: -2.7, z: -3.15, high: 1.15, count: 7, few: 2, spread: 0.3 },
  { x: 3.35, z: -2.75, high: 0.85, count: 5, few: 1, spread: 0.26 },
  { x: -0.35, z: -4.9, high: 0.55, count: 3, few: 0, spread: 0.18 }
]

/** All the crystals, or the few that phones and other small devices draw. */
export function crystals(small: boolean): Crystal[] {
  const random = seededRandom(90125)
  const up = new Vector3(0, 1, 0)
  return crystalClusters.flatMap(({ x, z, high: usual, tall: onPhones, count, few, spread }) => {
    const high = (small && onPhones) || usual
    const away = Math.hypot(x - frostedPost.x, z - frostedPost.z)
    const all = Array.from({ length: count }, (_, i): Crystal => {
      // The first stands nearly upright in the middle. The others lean away from it, the lower the more.
      const way = i * 2.4 + random() * 0.9
      const size = i === 0 ? 1 : (0.72 * (1 - i / count) ** 0.8 + 0.16) * (0.85 + random() * 0.3)
      const lean = i === 0 ? 0.1 : 0.22 + (1 - size) * 0.55 + random() * 0.16
      const out = i === 0 ? 0 : spread * (0.55 + 0.6 * random())
      const tall = high * size
      const turn = new Quaternion().setFromAxisAngle(new Vector3(Math.sin(way), 0, -Math.cos(way)), lean)
      return {
        shape: (i * 3 + Math.round(x * 7) + 50) % shapes.length,
        at: new Vector3(x + Math.cos(way) * out, 0, z + Math.sin(way) * out),
        turn: turn.multiply(new Quaternion().setFromAxisAngle(up, random() * 6.28)),
        wide: 0.045 + 0.075 * tall * (0.8 + random() * 0.4),
        high: tall,
        birth: 0.15 + 0.085 * Math.min(away, 5) + 0.05 * random() + (i === 0 ? 0 : 0.05),
        seed: random()
      }
    })
    return small ? all.slice(0, few) : all
  })
}
