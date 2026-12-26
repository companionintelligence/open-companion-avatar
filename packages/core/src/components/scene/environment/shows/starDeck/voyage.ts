import { MathUtils, type Vector2, type Vector4 } from 'three'
import type { Body } from './giant'
import { degree, wayTo } from './ways'

/** Where the ship flies to: straight ahead and a little up, so that the visitor sees it over the companion's head. */
export const ahead = wayTo(0, 7)

/** What the shaders of the sky and of the streaks are told. */
export interface Course {
  /** How much of the sky with the hole is there, and of the one with the planet. */
  here: { value: number }
  there: { value: number }
  /** How fast the ship flies, from 0 to 1, and how far it has flown, in metres. */
  rush: { value: number }
  gone: { value: number }
  /** By how much the ship has turned away from the hole: cosine and sine. */
  turned: { value: Vector2 }
  /** How far the sky slides by in the moment that one picture takes, while the ship turns. */
  slide: { value: number }
  /** The same, but it fades slowly, for what must not come back all at once. */
  unrest: { value: number }
  /** The way to the planet and to each moon, and the sine of the angle that it covers. */
  bodies: { value: Vector4[] }
  /** 1 for a visitor who asked for less motion. */
  still: { value: number }
}

/** The ship turns to the left, so that the hole passes the whole window before it is gone. */
const away = -42 * degree

/** Metres a second at full speed. */
export const fastest = 170

/**
 * How far the jump has got, evenly from 0 to 1. The level is eased at both ends, and this is what it was before that.
 * So the way there, the way back, and a change of mind halfway are all one course.
 */
const evenly = (level: number) => 0.5 - Math.sin(Math.asin(1 - 2 * Math.min(1, Math.max(0, level))) / 3)

/**
 * How large the planet looks when the jump has got so far, as a share of its size in the end. It takes the last third
 * of the way, and slows down before it stands.
 */
const nearness = (p: number) => Math.exp(-4 * (1 - Math.min(1, Math.max(0, (p - 0.7) / 0.3))) ** 1.5)

/**
 * Sets the course for a level of the jump. First the ship turns and leaves the hole behind, then the stars run together
 * to a tunnel, and at the end the planet comes up out of the point that all of them come from. A visitor who asked for
 * less motion sees one sky fade into the other.
 */
export function steer(course: Course, bodies: readonly Body[], level: number): void {
  const p = evenly(level)
  const still = course.still.value > 0
  const turning = still ? 0 : Math.min(1, p / 0.46)
  const turn = MathUtils.smoothstep(turning, 0, 1)
  course.here.value = still ? 1 - MathUtils.smoothstep(p, 0, 0.45) : 1 - MathUtils.smoothstep(p, 0.17, 0.4)
  course.there.value = still ? MathUtils.smoothstep(p, 0.55, 1) : MathUtils.smoothstep(p, 0.62, 0.86)
  course.rush.value = still ? 0 : MathUtils.smoothstep(p, 0.05, 0.38) * (1 - MathUtils.smoothstep(p, 0.72, 0.98))
  course.turned.value.set(Math.cos(away * turn), Math.sin(away * turn))
  // As much as the ship turns fast, from the first moment on: sharp threads that move would flicker.
  course.slide.value = 2.6 * degree * 4 * turning * (1 - turning)
  const far = still ? 0 : bodies[0].far * (1 / nearness(p) - 1)
  bodies.forEach(({ way, size, far: near }, i) => {
    const [x, y, z] = way.map((share, k) => share * near + ahead[k] * far)
    const distance = Math.hypot(x, y, z)
    course.bodies.value[i].set(x / distance, y / distance, z / distance, (size * near) / distance)
  })
}
