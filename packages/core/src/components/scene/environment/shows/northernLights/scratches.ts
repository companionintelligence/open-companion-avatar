import { seededRandom } from '../../../avatar/orb/orbRandom'
import type { Plate } from './etching'
import { crystalClusters } from './crystalShapes'
import { frostedPost, jettyEnd } from './place'

/** The cracks and bubbles repeat after this many metres. */
const iceTile = 12

/**
 * What is in the ice. Red are cracks, as fine as they are at the surface, green is the milky wall that each of them
 * stands on, blue are bubbles that froze on their way up, alpha is how far down each wall goes. The ice looks at it
 * several times, each time a little deeper, so that walls and columns come of it.
 */
function cracks(): number[] {
  const random = seededRandom(4711)
  const strokes: number[] = []
  /** It runs on in short straight pieces, turns now and then, and splits. */
  // After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
  const crack = (x: number, y: number, way: number, length: number, width: number, depth: number, splits: number) => {
    let heading = way
    for (let gone = 0; gone < length; ) {
      const step = 0.08 + random() * 0.26
      const turn = random() < 0.08 ? (random() - 0.5) * 1.6 : 0
      heading += (random() - 0.5) * 0.5 + turn + (way - heading) * 0.12
      const left = Math.min(1, (length - gone) / (length * 0.5) + 0.1) * Math.min(1, (gone + 0.15) / 0.6)
      let [px, py] = [x, y]
      for (let part = 1; part <= 3; part++) {
        const t = part / 3
        const off = part < 3 ? (random() - 0.5) * 0.05 : 0
        const qx = x + Math.cos(heading) * step * t - Math.sin(heading) * off
        const qy = y + Math.sin(heading) * step * t + Math.cos(heading) * off
        const open = left * (0.35 + 0.9 * random())
        const light = left * (0.4 + 0.6 * random())
        strokes.push(px, py, qx, qy, width * open, 0.03 + width * 4 * left, light, 0, depth, depth)
        ;[px, py] = [qx, qy]
      }
      ;[x, y] = [px, py]
      gone += step
      if (splits > 0 && random() < 0.13) {
        const aside = (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.8)
        crack(x, y, heading + aside, (length - gone) * (0.25 + random() * 0.4), width * 0.6, depth * 0.7, splits - 1)
      }
    }
  }
  const anywhere = () => random() * iceTile
  const turn = () => random() * Math.PI * 2
  // How many, how long, how wide, how deep: each from so much, and up to so much more. And how often they split.
  for (const [count, [long, longer], [wide, wider], [deep, deeper], splits] of [
    [4, [8, 5], [0.026, 0.012], [1, 0], 2],
    [9, [3, 5], [0.011, 0.01], [0.6, 0.4], 2],
    [26, [0.8, 2.4], [0.004, 0.005], [0.3, 0.4], 1],
    [110, [0.12, 0.6], [0.0025, 0], [0.1, 0.2], 0]
  ] as const)
    for (let i = 0; i < count; i++) {
      const [length, width, depth] = [long + random() * longer, wide + random() * wider, deep + random() * deeper]
      crack(anywhere(), anywhere(), turn(), length, width, depth, splits)
    }
  // Bubbles come in swarms, a few large and flat among many small ones.
  for (let swarm = 0; swarm < 30; swarm++) {
    const [x, y, wide, count] = [anywhere(), anywhere(), 0.25 + random() * 0.9, 8 + random() * 34]
    for (let i = 0; i < count; i++) {
      const [way, out] = [turn(), wide * Math.sqrt(random())]
      const [px, py] = [x + Math.cos(way) * out, y + Math.sin(way) * out]
      strokes.push(px, py, px, py, 0.006 + 0.06 * random() ** 4, 0, 0.35 + 0.65 * random(), 1, random(), 0)
    }
  }
  return strokes
}

/**
 * Snow on the ice, along the wind. Red is how high it lies, green are the wide dull places in the ice, blue the small
 * waves on the snow, alpha are frost flowers: tufts that grow by themselves on bare ice.
 */
const drifts = /* glsl */ `
  vec4 plate(vec2 at) {
    float bend = roughly(at * vec2(4.0, 3.0), vec2(4.0, 3.0), 1.0);
    vec2 p = at + vec2(0.0, (bend - 0.5) * 0.11);
    float tongues = roughly(p * vec2(3.0, 11.0), vec2(3.0, 11.0), 11.0);
    float patches = roughly(p * vec2(3.0, 5.0), vec2(3.0, 5.0), 23.0);
    float ribs = roughly(p * vec2(70.0, 26.0), vec2(70.0, 26.0), 31.0);
    float flowers = 0.0;
    vec2 seat = at * 96.0;
    for (int i = 0; i < 9; i++) {
      vec2 cell = floor(seat) + vec2(float(i % 3), float(i / 3)) - 1.0;
      vec2 own = mod(cell, 96.0);
      float chance = hash12(own + 3.1);
      if (chance > 0.45) continue;
      vec2 off = seat - cell - vec2(hash12(own + 7.7), hash12(own + 11.3));
      float way = atan(off.y, off.x), size = 0.06 + 0.22 * hash12(own + 5.5);
      size *= 0.75 + 0.35 * sin(way * 6.0 + chance * 40.0);
      flowers = max(flowers, 1.0 - smoothstep(0.1, 1.0, length(off) / size));
    }
    return vec4(tongues * 0.62 + patches * 0.38, roughly(at * 5.0, vec2(5.0), 47.0), ribs, flowers);
  }`

/** The frost reaches this far from its post on the last moment, and what of the lake its picture shows. */
const frostReach = 7.4
const rime = { from: [-4.6, -8.1], size: [10.2, 7.3] } as const

/** The tip of a stem, which runs on over the ice. */
interface Tip {
  x: number
  y: number
  way: number
  bend: number
  /** Metres that it goes on, and metres until its next shoots. */
  left: number
  until: number
  own: number
}

/** A feather of frost on its way from a stem: where it began, which way it goes, how far it is and can get. */
interface Feather {
  x: number
  y: number
  dx: number
  dy: number
  got: number
  long: number
  wide: number
  own: number
  since: number
}

/**
 * Ferns of frost, grown as real ones do: every stem runs on, sends out feathers to both sides at sixty degrees, and all
 * of them stop before what was there first. All grow at the same time, so when the frost gets to a place is known, and
 * is kept in alpha: 1 is at once, 0 is last. Red are the ribs, green what fills them.
 */
// After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
function ferns(small: boolean): number[] {
  const random = seededRandom(77)
  // How far the stems get in one step, and how close two of them come. A phone's picture is coarser, and so is this.
  const [pace, cell, coarse] = small ? [0.036, 0.027, 1.45] : [0.024, 0.018, 1]
  const [cols, rows] = rime.size.map((n) => Math.ceil(n / cell))
  const taken = new Int32Array(cols * rows)
  const seat = (x: number, y: number) => {
    const [i, j] = [Math.floor((x - rime.from[0]) / cell), Math.floor((y - rime.from[1]) / cell)]
    return i < 0 || j < 0 || i >= cols || j >= rows ? -1 : j * cols + i
  }
  const strokes: number[] = []
  let count = 0
  let tips: Tip[] = []
  let feathers: Feather[] = []
  const start = (x: number, y: number, way: number, left: number) =>
    tips.push({ x, y, way, bend: (random() - 0.5) * 0.7, left, until: 0.01 + random() * 0.03, own: ++count })
  // From the post over the ice, the farther the straighter ahead, and a few back over the boards.
  for (let i = 0; i < 13; i++) {
    const way = -Math.PI * (0.03 + (0.95 * (i + 0.5 * random())) / 12.5)
    start(frostedPost.x, frostedPost.z, way, 3.4 + 4 * random() * (0.4 + Math.abs(Math.cos(way))))
  }
  for (let i = 0; i < 6; i++) start(frostedPost.x, frostedPost.z, 1.5 + i * 0.36 + random() * 0.2, 0.5 + random() * 0.8)
  // Where a crystal comes, and in many small places between, it begins anew as soon as the first has come near.
  const seeds = [
    ...crystalClusters.map(({ x, z, high }) => ({ x, z, size: 0.35 + high * 0.42, arms: 9 })),
    ...Array.from({ length: 70 }, () => ({
      x: rime.from[0] + rime.size[0] * (0.05 + 0.9 * random()),
      z: jettyEnd - 0.4 - 4.6 * random() ** 1.4,
      size: 0.16 + 0.55 * random() ** 1.6,
      arms: 6
    }))
  ].map((one) => ({ ...one, when: Math.hypot(one.x - frostedPost.x, one.z - frostedPost.z) * 0.96 }))
  for (const { x, z, high } of crystalClusters)
    for (let i = 0; i < 7; i++) {
      // The white foot of each group.
      const [way, out] = [random() * 6.3, random() * 0.34 * high]
      const [px, pz, wide] = [x + Math.cos(way) * out, z + Math.sin(way) * out, 0.14 + 0.3 * high * random()]
      const now = 1 - (Math.hypot(px - frostedPost.x, pz - frostedPost.z) * 0.96 + 0.15) / frostReach
      strokes.push(px, pz, px, pz, 0, wide, 0.9, 0, now, now)
    }
  for (let gone = 0; gone < frostReach; gone += pace) {
    const now = 1 - gone / frostReach
    for (const { x, z, size, arms, when } of seeds)
      if (when <= gone && when > gone - pace) {
        const turn = random() * 6
        for (let i = 0; i < arms; i++)
          start(x, z, turn + (i / arms) * Math.PI * 2 + (random() - 0.5) * 0.3, size * (0.6 + 0.6 * random()))
      }
    feathers = feathers.filter((one) => {
      const { x, y, dx, dy, long, wide, own, since } = one
      const next = one.got + pace * 0.7
      const ahead = seat(x + dx * (next + cell), y + dy * (next + cell))
      if (next < long && ahead >= 0 && (!taken[ahead] || taken[ahead] === own)) {
        one.got = next
        taken[seat(x + dx * next, y + dy * next)] = own
        return true
      }
      const { got } = one
      if (got < 0.015) return false
      const width = wide * Math.min(1, 0.3 + got / 0.1)
      strokes.push(x, y, x + dx * got, y + dy * got, width, 0.0135 * coarse, 0.55 + 0.45 * random(), 2)
      strokes.push(1 - since / frostReach, now)
      return false
    })
    const growing = tips
    tips = []
    for (const tip of growing) {
      tip.way += tip.bend * pace + (random() - 0.5) * 0.07
      const [x, y] = [tip.x + Math.cos(tip.way) * pace, tip.y + Math.sin(tip.way) * pace]
      const ahead = seat(x + Math.cos(tip.way) * cell * 1.5, y + Math.sin(tip.way) * cell * 1.5)
      if (ahead < 0) continue
      if (taken[ahead] && taken[ahead] !== tip.own && gone > 0.15) continue
      taken[seat(x, y)] = tip.own
      const thin = Math.min(1, tip.left / 0.8)
      strokes.push(tip.x, tip.y, x, y, 0.0016 + 0.0028 * thin, 0.006 + 0.016 * thin, 0.5 + 0.5 * thin, 0)
      strokes.push(now, now - pace / frostReach)
      tip.x = x
      tip.y = y
      tip.left -= pace
      tip.until -= pace
      if (tip.left <= 0) continue
      tips.push(tip)
      while (tip.until < 0) {
        const [px, py] = [x + Math.cos(tip.way) * tip.until, y + Math.sin(tip.way) * tip.until]
        const wide = (0.014 + 0.014 * random()) * coarse
        tip.until += wide * 1.6
        const most = Math.min(0.8, (0.07 + 0.42 * random()) * Math.sqrt(tip.left + 0.12) + 0.03)
        for (const side of [-1, 1]) {
          const way = tip.way + side * (0.98 + random() * 0.14)
          const [dx, dy] = [Math.cos(way), Math.sin(way)]
          const long = most * (0.8 + 0.4 * random())
          feathers.push({ x: px, y: py, dx, dy, got: 0, long, wide, own: tip.own, since: gone })
        }
      }
    }
  }
  return strokes
}

export const cracksPlate = (small: boolean): Plate => ({
  dots: small ? [1024, 1024] : [2048, 2048],
  from: [0, 0],
  size: [iceTile, iceTile],
  repeats: true,
  strokes: cracks
})
export const driftsPlate = (small: boolean): Plate => ({
  dots: small ? [512, 512] : [1024, 1024],
  from: [0, 0],
  size: [1, 1],
  repeats: true,
  code: drifts
})
export const frostPlate = (small: boolean): Plate => ({
  dots: small ? [1536, 1100] : [2048, 1466],
  ...rime,
  strokes: () => ferns(small)
})
