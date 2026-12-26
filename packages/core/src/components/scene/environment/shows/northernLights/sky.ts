import { Vector3, type IUniform } from 'three'
import { sceneTime } from '../../levels'
import type { Aurora } from './aurora'

const three = ({ x, y, z }: Vector3) => `vec3(${[x, y, z].map((n) => n.toFixed(4)).join(', ')})`

/** The way the galaxy's axis points. Its band crosses the sky at a right angle to it, up from the right. */
export const galaxy = new Vector3(0.62, 0.52, 0.58).normalize()

/** `night`: the empty sky, for whatever mirrors it. A phone's tone curve swallows the dark, so it is brighter there. */
export const nightCode = /* glsl */ `
  #ifdef TONE_MAPPING
    const vec3 nightLow = vec3(0.0200, 0.0390, 0.0850), nightHigh = vec3(0.0125, 0.0235, 0.0580);
    const vec3 late = vec3(0.008, 0.014, 0.020);
  #else
    const vec3 nightLow = vec3(0.0085, 0.0235, 0.0740), nightHigh = vec3(0.0030, 0.0088, 0.0350);
    const vec3 late = vec3(0.007, 0.015, 0.031);
  #endif
  vec3 night(vec3 way) {
    float up = max(way.y, 0.0);
    // The last light of a day that ended hours ago is low on the left.
    float side = 0.75 + 0.25 * dot(way.xz, vec2(-0.7, -0.7));
    return mix(nightLow, nightHigh, smoothstep(0.0, 0.42, up)) + late * exp(-up * 9.0) * side;
  }`

/**
 * `skyAt`: the galaxy, thin clouds very high up, the northern lights, and a shooting star every twenty seconds or so.
 * The other stars are points of their own (`Stars.tsx`).
 */
export const skyCode = (aurora: Aurora) => /* glsl */ `
  ${aurora.glsl}
  ${nightCode}
  uniform sampler2D noises;
  uniform float time;

  /** It glides down to the left, is there for a good second, and comes and goes softly. */
  vec3 meteor(vec3 way) {
    float turn = floor(time / 21.0);
    vec3 chance = hash31(turn + 3.0);
    float t = (time - turn * 21.0 - 9.0 - 9.0 * chance.x) / 1.25;
    if (t < 0.0 || t > 1.0) return vec3(0.0);
    float side = mix(-0.55, 0.62, chance.y), up = mix(0.24, 0.42, chance.z);
    vec2 at = vec2(atan(way.x, -way.z), asin(clamp(way.y, -1.0, 1.0))) - vec2(side, up);
    vec2 course = normalize(vec2(chance.y > 0.5 ? -1.0 : 1.0, -0.34 - 0.3 * chance.x));
    float along = dot(at, course) - 0.27 * t, off = dot(at, vec2(-course.y, course.x));
    float tail = along > 0.0 ? exp(-along * along * 90000.0) : exp(along * 17.0);
    float wide = 0.0011 + 0.0006 * exp(along * 40.0);
    float shown = smoothstep(0.0, 0.3, t) * (1.0 - smoothstep(0.45, 1.0, t));
    return vec3(0.75, 0.88, 1.0) * tail * exp(-off * off / (wide * wide)) * shown * 0.85;
  }

  vec3 skyAt(vec3 way) {
    vec3 light = night(way);
    float up = way.y;
    vec3 side = ${three(galaxy)};
    // Along the band: from its highest place to both sides, so that its ends meet under the land.
    vec3 top = normalize(vec3(0.0, 1.0, 0.0) - side * side.y), right = cross(top, side);
    float off = dot(way, side);
    if (abs(off) < 0.42) {
      // Stars too many to tell apart, with dust before them.
      vec3 along = way - side * off;
      vec2 at = vec2(atan(dot(along, right), dot(along, top)) * 0.32, off * 0.9);
      vec4 a = texture2D(noises, at * 1.7), b = texture2D(noises, at * 5.1 + 0.37);
      float dust = smoothstep(0.42, 0.72, a.b * 0.55 + b.r * 0.45);
      dust *= 1.0 - smoothstep(0.0, 0.16, abs(off + 0.02 * (a.g - 0.5)));
      float band = exp(-off * off * 52.0) * (0.35 + 0.66 * a.r + 0.44 * b.g) * (1.0 - 0.72 * dust);
      light += vec3(0.031, 0.040, 0.060) * band * smoothstep(0.03, 0.35, up);
    }
    // The glow all round the curtains, and the curtains.
    vec3 round = auroraAt(way, 5.5);
    light += round * vec3(0.09, 0.13, 0.17) + auroraAt(way, 0.0);
    // Streaks of cloud that take the colour of what shines on them.
    float low = smoothstep(0.0, 0.05, up) * (1.0 - smoothstep(0.06, 0.34, up));
    if (low > 0.0) {
      vec2 at = way.xz / (up + 0.13);
      float cloud = texture2D(noises, at * vec2(0.035, 0.13) + vec2(time * 0.0009, 0.2)).g * 0.62;
      cloud += texture2D(noises, at * vec2(0.11, 0.37) + vec2(time * 0.0016, 0.6)).r * 0.38;
      cloud = smoothstep(0.48, 0.86, cloud) * low;
      light = mix(light, vec3(0.015, 0.034, 0.080) + round * 0.7, cloud * 0.55);
    }
    return light + meteor(way);
  }`

export const skyUniforms = (aurora: Aurora, noises: IUniform): Record<string, IUniform> => ({
  ...aurora.uniforms,
  noises,
  time: sceneTime
})
