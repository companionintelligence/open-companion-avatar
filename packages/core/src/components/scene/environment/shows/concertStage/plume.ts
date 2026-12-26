import { MathUtils, Vector3, type IUniform } from 'three'

/**
 * The way the smoke goes. Each machine blows its plume up and to the middle, along a quarter of an ellipse and a bit
 * on, and it gets thicker on its way. Over the riser the two fold round each other: pink goes over, and teal under.
 *
 * The smoke itself, the beams that shine into it and the boards that mirror it all work with these numbers. In them
 * `along` is 0 at the mouth of a machine and 1 over the middle of the stage. `side` is -1 for the left machine and 1
 * for the right one.
 */
export const half = 2.62
export const foot = 0.42
const tall = [2.12, 1.86]
const deep = [1.2, 1.42]
const over = [0.3, -0.1]

/**
 * How deep a place is in the smoke when it is there in full, in metres: below 0 outside. The same as `smokeAt` for the
 * shaders. Billows make a plume up to half as thick again: that is `swell`. The skin of the smoke is found by many
 * thousands of looks at this, so it makes no arrays.
 */
export function depthAt(x: number, y: number, z: number, swell = 1): number {
  let depth = -Infinity
  for (let i = 0; i < 2; i++) {
    const u = (i ? x : -x) / half
    const v = (y - foot) / tall[i]
    const k = Math.hypot(u, v)
    const steep = Math.hypot(u / half, v / tall[i])
    const along = Math.atan2(v, u) / (Math.PI / 2)
    const up = Math.max(along, 0)
    const out = ((k - 1) * k) / steep - over[i] * MathUtils.smoothstep(up, 0.75, 1.35)
    const there = MathUtils.smoothstep(along, -0.03, 0.01) * (1 - MathUtils.smoothstep(along, 0.95, 1.42))
    const wide = (0.05 + 0.6 * Math.pow(up, 0.75)) * Math.sqrt(there)
    depth = Math.max(depth, wide * swell - Math.hypot(out, z + 2.2 + deep[i] * up))
  }
  return depth
}

/** How far the smoke has got along its way, how far its end has once the machines have stopped, and how thick it is. */
export type Reach = IUniform<Vector3>
export const makeReach = (): Reach => ({ value: new Vector3(-0.05, -0.5, 0) })

/** For any shader: the smoke without its billows. */
export const PLUME = /* glsl */ `
uniform vec3 reach;

/** What a place is to one of the plumes. */
struct Course {
  /** How far along it is. */
  float along;
  /** How far it is from the middle line: outward in the arch, and to the front. */
  vec2 off;
  /** Which way is outward, in x and y. */
  vec2 outward;
  /** How thick the plume is here. */
  float wide;
  /** How far behind the head of the plume it is, as long as that is still on its way. */
  float front;
  /** How deep it is in the plume: below 0 outside. */
  float depth;
};

Course courseAt(vec3 p, float side) {
  vec2 size = vec2(${half}, side < 0.0 ? ${tall[0]} : ${tall[1]});
  vec2 q = vec2(p.x * side, p.y - ${foot}) / size;
  vec2 rise = q / size;
  float k = length(q), steep = length(rise);
  Course here;
  here.along = atan(q.y, q.x) / 1.5707963;
  float up = max(here.along, 0.0);
  here.outward = rise / steep * vec2(side, 1.0);
  here.off.x = (k - 1.0) * k / steep;
  here.off.y = p.z + 2.2 + (side < 0.0 ? ${deep[0].toFixed(2)} : ${deep[1].toFixed(2)}) * up;
  // Past the middle one goes on upward and the other dives.
  here.off.x -= (side < 0.0 ? ${over[0].toFixed(2)} : ${over[1].toFixed(2)}) * smoothstep(0.75, 1.35, up);
  here.wide = 0.05 + 0.6 * pow(up, 0.75);
  // It ends past the middle. When the machines have stopped, its other end thins out too.
  float there = smoothstep(reach.y - 0.02, reach.y + 0.3, here.along);
  there *= smoothstep(-0.03, 0.01, here.along) * (1.0 - smoothstep(0.95, 1.42, here.along));
  here.wide *= sqrt(there);
  here.front = (reach.x - here.along) * 3.64;
  // Its head is round.
  float inner = here.wide - length(here.off);
  float close = max(0.3 - abs(inner - here.front), 0.0);
  here.depth = min(inner, here.front) - close * close / 1.2;
  return here;
}

/** How deep a place is in the smoke, in metres: below 0 outside. */
float smokeAt(vec3 p) {
  return max(courseAt(p, -1.0).depth, courseAt(p, 1.0).depth);
}

/** How much light gets through the smoke from a place to the eye: six looks on that part of the way where it can be. */
float clearTo(vec3 p, vec3 eye) {
  if (reach.z < 0.01) return 1.0;
  vec3 way = eye - p;
  vec2 ends = clamp((vec2(-4.2, -1.7) - p.z) / (way.z + 1e-4), 0.0, 1.0);
  float first = min(ends.x, ends.y);
  float stride = min(max(ends.x, ends.y) - first, 3.0 / length(way)) / 6.0;
  float deep = 0.0;
  for (int i = 0; i < 6; i++) deep += max(smokeAt(p + way * (first + stride * (0.5 + float(i)))) + 0.04, 0.0);
  return mix(1.0, exp(-deep * stride * length(way) * 19.0), min(reach.z, 1.0));
}
`
