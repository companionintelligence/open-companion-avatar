import { Color, MathUtils, Vector3, type IUniform } from 'three'

/**
 * The lamps of the stage: where they hang, where they look at each moment of the show, and in which colour. The beams,
 * the pools on the boards and the heads that turn all read the same uniforms, so what turns, turns as one.
 */

type Vec3 = readonly [number, number, number]

/** The points the lamps turn about, the same as at the top of `scripts/rooms/concert_stage.py`. */
export const hanging: readonly Vec3[] = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((x) => [x, 3.62, -3.6])
const standing: readonly Vec3[] = [-3.4, -1.6, 0.2, 2.9].map((x) => [x, 0.24, -5.1])
export const turning = [...hanging, ...standing]
/** Those that are always on and never move: the middle of the glass, and where the light lands. */
const still: readonly { at: Vec3; to: Vec3; color: string }[] = [
  { at: [-2, 3.6, -3.46], to: [-1.9, 0, -2.1], color: '#ff5fae' },
  { at: [-1, 3.6, -3.46], to: [-0.72, 0, -1.9], color: '#ff5fae' },
  { at: [1, 3.6, -3.46], to: [0.72, 0, -1.9], color: '#4fdde6' },
  { at: [2, 3.6, -3.46], to: [1.9, 0, -2.1], color: '#4fdde6' }
]
/** The mouths of the two fountains of sparks. */
export const fountains: readonly Vec3[] = [
  [-1, 0.34, -2.72],
  [1, 0.34, -2.72]
]
/** How far a fountain leans to the middle, as a share of its height. On a phone its top would else be cut off. */
export const lean = 0.09

/** All that shines through the haze, in this order: hanging, standing, still, and the glow over the fountains. */
export const lamps = turning.length + still.length + fountains.length
export const firstStill = turning.length
export const firstFountain = turning.length + still.length

/**
 * The colours of the show, each beside those it can turn into. A lamp that goes from gold to teal goes by way of pink
 * and violet: straight ahead it would be grey for a moment.
 */
const path = ['#ffa02e', '#ff4fa4', '#6f4dff', '#3fdbe6'].map((color) => new Color(color))
const [gold, pink, violet, teal] = [0, 1, 2, 3]
/** Which colour each lamp has in each quarter of the show. */
const colours = [
  [pink, violet, gold, gold, violet, teal, violet, pink, teal, violet],
  [violet, pink, teal, pink, teal, violet, teal, violet, violet, pink],
  [gold, teal, violet, violet, pink, gold, pink, teal, pink, teal],
  [teal, gold, pink, teal, gold, pink, violet, gold, violet, gold]
]

/** The show keeps time with its music, which has 100 beats a minute: twelve bars, and then it starts over. */
const bar = 2.4
const round = 12 * bar
const turn = Math.PI * 2

/**
 * The drums of the music, as its script `scripts/rooms/sounds/concert_stage.py` has them, in beats of a bar. The lamps
 * on the floor answer the kick, and those overhead the clap. The clap comes in with the third bar, and the last of the
 * 24 has no drums.
 */
const kicks = [0, 2.5]
const claps = [1, 3]
/** How much is left of a stroke: it is there at once, and gone before the next. */
const ringing = (now: number, stroke: number) => {
  const since = ((((now / bar) * 4 - stroke) % 4) + 4) % 4
  return Math.min(1, since * 12) * Math.exp(-3 * since)
}
/** What a lamp shows of the drums. Every other one takes most of each stroke, so the stage as a whole does not flash. */
const answer = (now: number, lamp: number) => {
  const overhead = lamp < hanging.length
  const bars = (now / bar) % 24
  if (bars >= 23 || (overhead && bars < 2)) return 0
  const [own, other] = (overhead ? claps : kicks).map((stroke) => ringing(now, stroke))
  return lamp % 2 ? other + 0.35 * own : own + 0.35 * other
}

/** How much of it there is `after` the last change, when it stays for `length` and changes within `soft` seconds. */
const during = (now: number, from: number, length: number, soft: number) => {
  const since = (((now - from + soft / 2) % round) + round) % round
  return MathUtils.smoothstep(since, 0, soft) * (1 - MathUtils.smoothstep(since, length, length + soft))
}

export interface Rig {
  /** Where the light of each leaves it, which way it goes, and its colour by its strength. */
  from: IUniform<Float32Array>
  aim: IUniform<Float32Array>
  tint: IUniform<Float32Array>
  /** What each lamp that turns nods about: a line across its yoke. */
  axis: IUniform<Float32Array>
  /** Seconds since the show began, and how strong the show, the sparks and the smoke are. */
  update(now: number, show: number, sparks: number, smoke: number): void
}

export function makeRig(): Rig {
  const from = new Float32Array(lamps * 3)
  const aim = new Float32Array(lamps * 3)
  const tint = new Float32Array(lamps * 3)
  const axis = new Float32Array(turning.length * 3)
  const way = new Vector3()
  const light = new Color()

  still.forEach(({ at, to }, i) => {
    way.set(to[0] - at[0], to[1] - at[1], to[2] - at[2]).normalize()
    from.set(at, (firstStill + i) * 3)
    way.toArray(aim, (firstStill + i) * 3)
  })
  fountains.forEach((at, i) => {
    from.set(at, (firstFountain + i) * 3)
    way
      .set(-Math.sign(at[0]) * lean, 1, 0)
      .normalize()
      .toArray(aim, (firstFountain + i) * 3)
  })
  const stillLight = still.map(({ color }) => new Color(color))
  const sparkLight = new Color('#ffb04a')

  const update = (now: number, show: number, sparks: number, smoke: number) => {
    const at = now % round
    // Three figures of four bars each. All begin and end where the next one can take over.
    const fan = during(at, 0, 4 * bar, 2)
    const cross = during(at, 4 * bar, 4 * bar, 2)
    const wheel = during(at, 8 * bar, 4 * bar, 2)
    // The fan comes back a second before the round is over, and closed. Else all beams would jump as the next begins.
    const open =
      at > round - 1
        ? 0
        : MathUtils.smoothstep(at, 0.4, 2.2 * bar) * (1 - 0.35 * MathUtils.smoothstep(at, 2.6 * bar, 4.2 * bar))
    hanging.forEach((lamp, i) => {
      const c = lamp[0] / 2.5
      const sway = (turn * now) / (4 * bar)
      let x = fan * c * (0.12 + 3.5 * open)
      let z = fan * (-2.3 + 2.3 * open * (1 - 0.3 * c * c))
      x += cross * (-lamp[0] * 1.15 + 0.6 * Math.sin(sway))
      z += cross * (-1.3 + 0.8 * Math.sin(sway + i * 0.6))
      const step = (turn * now) / (3 * bar) + (i * Math.PI) / 3
      x += wheel * (lamp[0] * 1.2 + 0.8 * Math.cos(step))
      z += wheel * (-1 + 1.1 * Math.sin(step))
      way.set(x - lamp[0], -lamp[1], z - lamp[2]).normalize()
      way.toArray(aim, i * 3)
      way
        .set(way.z, 0, -way.x)
        .normalize()
        .toArray(axis, i * 3)
    })
    standing.forEach((lamp, i) => {
      const inward = -Math.sign(lamp[0] - 0.1)
      const side =
        fan * inward * (0.05 - 0.5 * open) +
        cross * inward * (0.42 + 0.16 * Math.sin((turn * now) / (4 * bar) + i)) +
        wheel * 0.5 * Math.sin((turn * now) / (4 * bar) + i * 1.3)
      const ahead = 0.16 + 0.1 * Math.sin((turn * now) / (6 * bar) + i * 2)
      way
        .set(side, 1, ahead)
        .normalize()
        .toArray(aim, (hanging.length + i) * 3)
      // These sway from side to side, so their yokes stay as they are.
      way
        .set(0.25 * Math.sin(now * 0.2 + i), 0, 1)
        .normalize()
        .toArray(axis, (hanging.length + i) * 3)
    })
    turning.forEach((lamp, i) => {
      for (let k = 0; k < 3; k++) from[i * 3 + k] = lamp[k] + 0.17 * aim[i * 3 + k]
      const quarter = at / (3 * bar)
      const which = Math.floor(quarter)
      const breath = 0.86 + 0.14 * Math.sin((turn * now) / (3 * bar) + i * 0.9)
      const [was, next] = [colours[which % 4][i], colours[(which + 1) % 4][i]]
      const on = was + (next - was) * MathUtils.smoothstep(quarter - which, 0.5, 1)
      const first = Math.min(Math.floor(on), path.length - 2)
      light
        .copy(path[first])
        .lerp(path[first + 1], on - first)
        .multiplyScalar(show * breath * (0.85 + 1.3 * answer(now, i)))
      light.toArray(tint, i * 3)
    })
    // Smoke gives every beam more to shine on. While the show is on the still ones step back.
    stillLight.forEach((color, i) =>
      light
        .copy(color)
        .multiplyScalar((1 + 0.5 * smoke) * (1 - 0.55 * show))
        .toArray(tint, (firstStill + i) * 3)
    )
    fountains.forEach((_, i) =>
      light
        .copy(sparkLight)
        .multiplyScalar(sparks)
        .toArray(tint, (firstFountain + i) * 3)
    )
  }
  return { from: { value: from }, aim: { value: aim }, tint: { value: tint }, axis: { value: axis }, update }
}
