import { Vector3 } from 'three'
import { degree, frameOf, glslWay, ringNormal, wayTo, type Way } from './ways'

/** A round thing in the sky: where it stands, how large it looks, and how far away it is, in radii of the planet. */
export interface Body {
  way: Way
  size: number
  far: number
}

const body = (aside: number, up: number, radius: number, far: number): Body => ({
  way: wayTo(aside, up),
  size: Math.sin(radius * degree),
  far
})

/** What stands where after the jump: the planet and its two moons, its axis, and where the map of it begins. */
interface Place {
  bodies: readonly Body[]
  axis: Vector3
  seam: Vector3
}

interface Planet {
  aside: number
  up: number
  radius: number
  ringAbove: number
  ringRoll: number
}

function placed({ aside, up, radius, ringAbove, ringRoll }: Planet, ...moons: readonly [Body, Body]): Place {
  const planet = body(aside, up, radius, 1 / Math.sin(radius * degree))
  return {
    bodies: [planet, ...moons],
    axis: new Vector3(...ringNormal(planet.way, ringRoll, ringAbove)),
    seam: new Vector3(...frameOf(planet.way, ringRoll).right)
  }
}

/** To the left, so that the companion's head has the dark sky behind it, and small enough for a laptop to show all of it. */
export const wide = placed(
  { aside: -13.8, up: 7, radius: 6.5, ringAbove: 9, ringRoll: 21 },
  body(8.6, 10.6, 0.85, 4.6),
  body(16.2, 6.2, 0.42, 9)
)
/** Smaller, and right over the companion's head. */
const narrow = placed(
  { aside: -1.2, up: 10, radius: 5.2, ringAbove: 10, ringRoll: 18 },
  body(8.4, 7.4, 0.8, 4.6),
  body(4.4, 4.6, 0.36, 9)
)

/**
 * The place for a window of so many pixels. A phone held upright shows only 12 degrees to each side, and on one that
 * lies on its side the app's own panel covers the left part of the sky.
 */
export const placeFor = (width: number, height: number): Place => (width < height || height < 500 ? narrow : wide)

/** The sun of that place stands to the right, high up and a little behind the planet. */
const sun = wayTo(80, 40)

/** Draws the planet with its rings and moons. `bodies` holds the way to each of them and how large it is now. */
export const giant = /* glsl */ `
uniform sampler2D globe;
uniform vec4 bodies[3];
uniform vec3 axis, seam;
const vec3 SUN = ${glslWay(sun)};
// The tone curve of phones and headsets makes pale things white.
#ifdef TONE_MAPPING
  const float BRIGHT = 0.44;
#else
  const float BRIGHT = 0.62;
#endif

/** The lanes of the hole's gas serve as grooves too. Their picture runs there and back, so that it has no seam. */
vec3 grooves(float column, float v, float fine) {
  return textureGrad(gas, vec2(column, 1.0 - abs(mod(v, 2.0) - 1.0)), vec2(0.0), vec2(0.0, fine)).rgb;
}

/**
 * The rings at this many radii of the planet, where one pixel sees 'fine' of them: their colour, and how much light
 * they hold back. A thin inner ring, a broad bright one, a gap, and an outer one with a narrow gap, all of them full of
 * grooves.
 */
vec4 ringAt(float r, float fine) {
  float v = (r - 1.26) / 1.02;
  if (v < 0.0 || v > 1.0) return vec4(0.0);
  vec3 wide = grooves(0.13, v * 0.94 + 0.03, fine) - vec3(0.42, 0.52, 0.49);
  float groove = grooves(0.61, v * 3.1, fine * 3.1).g - 0.60;
  float thin = grooves(0.37, v * 8.0, fine * 8.0).g + 0.6 * grooves(0.83, v * 19.0, fine * 19.0).g - 0.79;
  float ice = mix(0.20, 0.92, smoothstep(0.20, 0.25, v));
  ice = mix(ice, 0.62, smoothstep(0.60, 0.64, v));
  ice *= clamp(1.05 + 1.2 * wide.g + 1.4 * groove + 2.2 * thin, 0.10, 1.35);
  ice *= smoothstep(0.0, 0.05, v) * (1.0 - smoothstep(0.985, 1.0, v));
  float soft = max(0.004, fine);
  float gap = 1.0 - smoothstep(0.024 - soft, 0.024 + soft, abs(v - 0.635));
  float narrow = (1.0 - smoothstep(0.006 - soft, 0.006 + soft, abs(v - 0.90))) * min(1.0, 0.012 / soft);
  ice *= 1.0 - 0.95 * gap - 0.8 * narrow;
  vec3 tint = mix(vec3(0.42, 0.50, 0.62), vec3(0.86, 0.77, 0.64), smoothstep(0.12, 0.36, v));
  tint = mix(tint, vec3(0.60, 0.64, 0.70), smoothstep(0.60, 0.70, v));
  tint *= clamp(0.94 + 1.2 * wide.g + 0.7 * wide.b + 1.2 * groove + 1.4 * thin, 0.28, 1.25);
  return vec4(max(tint, 0.0), clamp(ice, 0.0, 1.0));
}

/** A small round moon with the sun on it. Each has a 'seed' of its own, so that their ground is not the same. */
vec4 moonAt(vec3 way, float pixel, vec4 moon, float seed) {
  // Rounding can take 'along' a hair over 1, and a root of less than 0 is a black pixel on some chips.
  float along = dot(way, moon.xyz), off = max(1.0 - along * along, 0.0), size = max(moon.w, pixel);
  if (along < 0.0 || off > size * size * 1.7) return vec4(0.0);
  float inside = sqrt(off) / size;
  vec3 n = normalize(way * (along - size * sqrt(max(1.0 - inside * inside, 0.0))) - moon.xyz);
  float ground = 0.55 * noise3(n * 3.0 + seed) + 0.3 * noise3(n * 8.0) + 0.25 * noise3(n * 21.0);
  // Old craters: rims that are lit on one side.
  vec3 cell = n * 6.0, seat = floor(cell) + 0.5 + (hash33(floor(cell)) - 0.5) * 0.6;
  float bowl = length(cell - seat);
  ground *= 1.0 - 0.35 * (1.0 - smoothstep(0.26, 0.34, bowl)) + 0.25 * (1.0 - smoothstep(0.0, 0.08, abs(bowl - 0.34)));
  float lit = smoothstep(-0.04, 0.40, dot(n, SUN) + 0.10 * (ground - 0.5));
  vec3 light = mix(vec3(0.60, 0.68, 0.80), vec3(0.92, 0.88, 0.82), ground) * (0.20 + 0.75 * ground) * lit;
  float cover = (1.0 - smoothstep(1.0 - pixel / size, 1.0 + pixel / size, inside)) * min(1.0, moon.w / pixel);
  return vec4(light + vec3(0.003, 0.006, 0.012), cover);
}

/** The planet, its rings and its moons before 'behind'. */
vec3 withGiant(vec3 behind, vec3 way, float pixel) {
  vec3 light = behind;
  vec4 far_ = moonAt(way, pixel, bodies[1], 13.35), farther = moonAt(way, pixel, bodies[2], 6.6);
  light = mix(light, far_.rgb, far_.a);
  light = mix(light, farther.rgb, farther.a);
  vec4 giant = bodies[0];
  float R = giant.w, along = dot(way, giant.xyz), off = 1.0 - along * along, edge = sqrt(max(off, 0.0)) / R;
  if (along < 0.0 || edge > 2.6) return light;
  // How far to the ball, and how far to the plane of the rings.
  float deep = sqrt(max(R * R - off, 0.0)), ball = along - deep;
  vec3 n = normalize(way * ball - giant.xyz);
  float slope = dot(way, axis), far = dot(giant.xyz, axis) / (abs(slope) < 1e-4 ? 1e-4 : slope);
  vec3 spot = (way * far - giant.xyz) / R;
  float r = length(spot), one = pixel / R;

  float cover = 1.0 - smoothstep(1.0 - one, 1.0 + one, edge);
  vec3 body = vec3(0.0);
  // Its place on the map, worked out for every pixel. How much of the map one pixel sees is not known inside a branch.
  float lat = asin(clamp(dot(n, axis), -1.0, 1.0)), lon = atan(dot(n, seam), -dot(n, cross(axis, seam)));
  vec2 place = vec2(lon / 6.2831853 + 0.5 + time * 0.0006, lat / 3.14159265 + 0.5);
  vec2 across = dFdx(place), down = dFdy(place);
  if (cover > 0.0) {
    vec3 cloud = textureGrad(globe, place, across, down).rgb;
    float sunny = dot(n, SUN), facing = clamp(-dot(n, way), 0.0, 1.0);
    // The rings lay their shadow on it.
    float toRing = -dot(n, axis) / dot(SUN, axis);
    float shade = toRing > 0.0 ? ringAt(length(n + SUN * toRing), 0.012 + 3.0 * one).a : 0.0;
    float day = smoothstep(-0.10, 0.55, sunny);
    vec3 dusk = mix(vec3(1.0, 0.60, 0.42), vec3(1.0), smoothstep(-0.05, 0.42, sunny));
    body = cloud * dusk * day * (0.42 + 0.58 * max(sunny, 0.0)) * (1.0 - 0.86 * shade) * 1.2;
    // Its night side has a little light from the rings and the clouds of stars.
    body += cloud * vec3(0.008, 0.015, 0.030) * (0.6 + 0.8 * facing);
    // The air stands brighter against the edge.
    float haze = pow(1.0 - facing, 3.2);
    body = mix(body, vec3(0.40, 0.67, 1.0) * smoothstep(-0.32, 0.45, sunny) * 1.1, haze * 0.8);
  }
  vec3 rim = (way - giant.xyz * along) / max(edge * R, 1e-5);
  float glow = exp(-max(edge - 1.0, 0.0) * 34.0) * 0.55 + exp(-max(edge - 1.0, 0.0) * 7.0) * 0.07;
  light += vec3(0.30, 0.58, 1.0) * glow * smoothstep(-0.35, 0.6, dot(rim, SUN)) * (1.0 - cover);
  light = mix(light, body, cover);

  if (far > 0.0 && r > 1.2 && r < 2.3 && (far < ball || edge > 1.0)) {
    // Seen from so low, one pixel sees much more of them before and behind the planet than beside it.
    vec3 off_ = normalize(cross(cross(way, axis), axis));
    vec4 ring = ringAt(r, one / max(abs(slope), 0.02) * abs(dot(normalize(spot), off_)) + one);
    // The planet's shadow on them.
    float back = dot(spot, SUN), clear = back > 0.0 ? 1.0 : smoothstep(0.96, 1.05, sqrt(max(r * r - back * back, 0.0)));
    light = light * (1.0 - ring.a * 0.94) + ring.rgb * ring.a * (0.025 + 0.975 * clear) * BRIGHT;
  }
  return light;
}
`
