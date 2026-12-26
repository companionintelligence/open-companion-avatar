import { caught, farthest } from './lightPaths'
import { degree, frameOf, glslNumber, glslWay, wayTo } from './ways'

/** Where the black hole stands, how large its black disc is, how far one looks down on its gas, and how that leans. */
const place = { aside: 0, up: 8.7, radius: 3.4, above: 9.5, roll: -12 }

export const wayToHole = wayTo(place.aside, place.up)
const { right, up } = frameOf(wayToHole, place.roll)

/**
 * A black hole with gas round it, seen from so far that all rays to it are alike.
 *
 * Nothing is traced here. Where a ray meets the flat disc of gas follows from one angle, and how far from the hole that
 * is from one look at `lightPaths`. A ray that is bent round the hole meets the disc a second time, from below: the
 * first makes the arch over the hole, the second the thin arcs under it.
 */
export const hole = /* glsl */ `
uniform sampler2D paths, gas;
const vec3 HOLE = ${glslWay(wayToHole)}, RIGHT = ${glslWay(right)}, UP = ${glslWay(up)};
/** How many radii of the hole away it is. */
const float AWAY = ${glslNumber((caught + 0.02) / Math.tan(place.radius * degree))};
const float SLANT = ${glslNumber(Math.sin(place.above * degree))}, FLAT = ${glslNumber(Math.cos(place.above * degree))};
const float CAUGHT = ${glslNumber(caught)}, FARTHEST = ${glslNumber(farthest)};

/** What glows more is not only brighter: it goes from red through amber and gold to white. */
vec3 glowOf(float light) {
  vec3 tint = mix(vec3(1.0, 0.13, 0.012), vec3(1.0, 0.40, 0.085), smoothstep(-2.2, 0.7, log(light + 1e-3)));
  tint = mix(tint, vec3(1.0, 0.62, 0.32), smoothstep(1.2, 5.0, light));
  vec3 glow = 1.0 - exp(-tint * light);
  #ifdef TONE_MAPPING
    // The tone curve of phones and headsets takes the colour out of what is bright.
    glow = glow * mix(vec3(0.52), vec3(0.80, 0.72, 0.62), glow);
  #else
    // Elsewhere the hottest threads go a little over white, so that light spreads from them.
    glow *= 1.0 + 0.35 * smoothstep(2.2, 6.0, light);
  #endif
  return glow;
}

/**
 * The gas where a ray meets the disc, 1 / u from the hole: its light, and in 'a' how much it hides. What is farther in
 * turns faster and would wind the picture of it up, so two looks at that picture take turns, each for a few seconds.
 */
// After VFX Forge, "effects/blackhole.js" (MIT, © 2026 Kevin Ngo).
vec4 gasAt(float u, float lr, vec2 spot, vec4 slope, float side, float steep, float b, float gain) {
  float r = 1.0 / max(u, 0.02);
  if (r < 2.1 || r > 13.0) return vec4(0.0);
  float v = (lr - 0.741937) / 1.83828, turn = atan(spot.y, spot.x) / 6.2831853;
  float speed = 4.6 * inversesqrt(r * r * r) / 6.2831853;
  vec2 lap = time / 3.6 + vec2(0.0, 0.5), age = fract(lap);
  lap = floor(lap);
  float k = 1.0 - abs(2.0 * age.x - 1.0);
  vec2 shift = speed * (age - 0.4) * 3.6 + fract(lap * vec2(0.618034, 0.754878) + vec2(0.0, 0.37));
  vec3 g = mix(
    textureGrad(gas, vec2(turn + shift.y, v), slope.xy, slope.zw),
    textureGrad(gas, vec2(turn + shift.x, v), slope.xy, slope.zw), k).rgb;
  // Two pictures laid over each other are flatter than one: this gives back what is lost. While the ship turns, all of
  // it is flatter, because dark lanes that rush past would flicker.
  float calm = 1.0 / (1.0 + 10.0 * unrest);
  g = (g - 0.5) * 5.6 * calm * inversesqrt(k * k + (1.0 - k) * (1.0 - k));

  // It is brighter and whiter where it comes toward us, on the left.
  float x = 2.4 / r, lean = min(b * u * sqrt(max(1.0 - u, 0.0)), 1.0);
  float pace = min(sqrt(0.5 * u / max(1.0 - u, 0.2)), 0.6);
  float toward = sqrt(1.0 - pace * pace) / (1.0 + pace * side * FLAT * lean);
  float beam = clamp(toward * toward * toward * sqrt(max(1.0 - u, 0.05)), 0.3, 1.7);
  // How much of r one pixel sees: an edge is never sharper than that.
  float blur = r * 1.83828 * max(abs(slope.y), abs(slope.w));
  float edge = smoothstep(2.2 - blur, 2.5 + blur, r + 0.04 * g.g) * (1.0 - smoothstep(10.6, 12.8, r));
  edge *= 1.0 - smoothstep(6.0, 12.0, r - 0.9 * g.r - 0.45 * g.g);
  float light = (0.24 + 2.5 * x * x) * beam * exp(1.05 * g.g + 0.55 * g.r - 0.5 * calm);
  light *= gain / (1.0 + 0.14 * light);
  float thick = edge * mix(5.0, 0.9, smoothstep(3.0, 9.0, r)) * exp(0.45 * g.r + 0.35 * g.b);
  float cover = 1.0 - exp(-thick / max(steep * lean, 0.1));
  return vec4(glowOf(light * edge) * cover, cover);
}

/** What a look at the hole finds: the gas, before and behind it, and the way to the stars that one sees past it. */
struct Hole { vec4 first; vec4 second; vec3 past; float open; float b; float side; };

Hole holeAt(vec3 way, float pixel) {
  float front = dot(way, HOLE), size = pixel * AWAY;
  vec2 q = vec2(dot(way, RIGHT), dot(way, UP)) * (AWAY / max(front, 0.05));
  float b = max(length(q), 1e-3);
  vec2 e = q / b;
  // Where on the disc the ray meets it, and how far round the hole it has come by then.
  float steep = sqrt(SLANT * SLANT + e.y * e.y * FLAT * FLAT);
  vec2 spot = vec2(e.x * SLANT, -e.y) / steep;
  float round_ = acos(clamp(-e.y * FLAT / steep, -1.0, 1.0));
  float column = b < CAUGHT ? 0.5 - 0.5 * sqrt(1.0 - b / CAUGHT) : 0.5 + 0.5 * sqrt((b - CAUGHT) / (FARTHEST - CAUGHT));
  vec4 path = texture2D(paths, vec2(min(column, 0.998), (round_ / 3.14159265 * 63.0 + 0.5) / 64.0));
  vec2 lr = -log(max(path.xy, 0.02));
  // How much of the picture of the gas one pixel sees. Worked out for all, because it needs the pixels beside this one.
  vec2 spotX = dFdx(spot), spotY = dFdy(spot);
  vec2 along = vec2(spot.x * spotX.y - spot.y * spotX.x, spot.x * spotY.y - spot.y * spotY.x) / 6.2831853;
  vec2 deepX = dFdx(lr) / 1.83828, deepY = dFdy(lr) / 1.83828;
  // While the ship turns, all that slides past it runs together, as on film. Sharp threads would flicker.
  float smear = 1.0 + slide / pixel;
  along.x *= smear;
  deepX *= smear;

  Hole seen = Hole(vec4(0.0), vec4(0.0), way, 1.0, b, e.x);
  if (front <= 0.0 || b > FARTHEST) return seen;
  float bend = path.z * (1.0 - smoothstep(6.0, 14.5, b));
  seen.past = normalize(way * cos(bend) - (RIGHT * e.x + UP * e.y) * sin(bend));
  seen.open = smoothstep(CAUGHT, CAUGHT + 1.6, b);
  seen.first = gasAt(path.x, lr.x, spot, vec4(along.x, deepX.x, along.y, deepY.x), e.x, steep, b, 1.0);
  if (b > CAUGHT - 0.1) {
    // From below one sees the shaded side of it.
    float gain = mix(0.5, 0.09, smoothstep(CAUGHT + 0.2, CAUGHT + 0.8, b));
    seen.second = gasAt(path.y, lr.y, -spot, vec4(along.x, deepX.y, along.y, deepY.y), e.x, steep, b, gain);
    seen.second *= smoothstep(CAUGHT - size, CAUGHT + size, b);
  }
  return seen;
}

/** The hole before what is behind it. */
vec3 withHole(vec3 behind, Hole seen, float pixel) {
  float size = pixel * AWAY;
  // The gas lights up the dust around it.
  float round_ = seen.b * sqrt(1.0 - 0.8 * seen.side * seen.side);
  vec3 light = (behind + vec3(1.0, 0.40, 0.11) * 0.13 * exp(-round_ * 0.60)) * seen.open;
  light = light * (1.0 - seen.second.a) + seen.second.rgb;
  // The last light that still gets away goes round and round, and makes a thin ring.
  float ring = exp(-square((seen.b - CAUGHT - 0.05) / max(0.04, size * 0.8)));
  ring *= min(1.0, 0.05 / (size + unrest * AWAY * abs(seen.side)));
  light += vec3(1.0, 0.68, 0.36) * ring * (0.70 - 0.45 * seen.side);
  return light * (1.0 - seen.first.a) + seen.first.rgb;
}
`
