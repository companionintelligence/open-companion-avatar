import { giant } from './giant'
import { hole } from './hole'
import { stars } from './stars'
import { ahead } from './voyage'
import { frameOf, glslWay } from './ways'

const { right, up } = frameOf(ahead, 0)

/**
 * All that is outside the window: 'here' is the sky with the black hole, 'there' the one with the planet, and 'rush'
 * the tunnel between them.
 */
export const space = /* glsl */ `
uniform sampler2D clouds, clouds2, noise;
uniform float time, here, there, rush, gone, slide, unrest;
uniform vec2 turned;
float square(float x) { return x * x; }
// The tone curve of phones and headsets takes away what is dark.
#ifdef TONE_MAPPING
  const float CLOUDS = 1.25;
#else
  const float CLOUDS = 0.75;
#endif
${stars}
${hole}
${giant}

/** Dark parts darker and colours stronger, so that the clouds stay behind what shines before them. */
vec3 deepened(vec3 cloud) {
  float grey = dot(cloud, vec3(0.3, 0.55, 0.15));
  return max(mix(vec3(grey), cloud, 1.45), 0.0) * (0.10 + 1.6 * grey) / (1.0 + 1.3 * grey);
}

/**
 * Clouds between the stars, from a picture that is drawn as if on a globe, with its middle straight ahead. Its finest
 * threads come from the noise, bent along by the clouds themselves.
 */
vec3 cloudsAt(sampler2D picture, vec3 way) {
  vec2 at = way.xy / max(1.0 - way.z, 0.05);
  vec3 cloud = texture2D(picture, (at - vec2(0.0, 0.05)) / vec2(1.8, 0.9) + 0.5).rgb;
  vec2 bent = at * 2.7 + 0.04 * cloud.rb;
  bent += 0.07 * (texture2D(noise, bent * 0.7).rg - 0.5);
  vec3 thread = vec3(texture2D(noise, bent).r, texture2D(noise, bent.yx * 2.3).g, texture2D(noise, bent * 5.3).b) - 0.5;
  // Two folds make threads, where a plain noise would make spots.
  float fold = 1.0 - 2.0 * abs(thread.x + 0.5 * thread.y), fine = 1.0 - 2.0 * abs(thread.y + 0.5 * thread.z);
  return cloud * (0.34 + 0.62 * fold * fold + 0.50 * fine * fine);
}

vec3 starsAt(vec3 way, float pixel) {
  vec3 few = starsIn(way, pixel, 40.0, 0.05, 0.022), more = starsIn(way, pixel, 110.0, 0.10, 0.045);
  return few * 1.5 + more * 0.9 + starsIn(way, pixel, 240.0, 0.16, 0.08) * 0.5;
}

/**
 * The tunnel that the stars run together to: light that comes out of one point and flies apart, drawn on the angle
 * round that point and on how far from it one looks. It stays well below white.
 */
vec3 tunnelAt(vec3 way) {
  vec2 at = vec2(dot(way, ${glslWay(right)}), dot(way, ${glslWay(up)}));
  float off = length(at), front = dot(way, ${glslWay(ahead)});
  float wide = front > 0.0 ? off : 2.0 - off, deep = log(max(wide, 0.004)), round_ = atan(at.y, at.x) / 6.2831853;
  // Slow, because quick changes of so large a light are bad for the eyes. The single stars show how fast it goes.
  float flow = gone * 0.0009;
  float rays = textureLod(noise, vec2(round_ * 7.0, deep * 0.10 - flow), 0.0).r;
  rays *= textureLod(noise, vec2(round_ * 19.0 + 0.3, deep * 0.14 - flow * 1.3), 0.0).g;
  float fine = textureLod(noise, vec2(round_ * 47.0 + 0.7, deep * 0.2 - flow * 1.7), 0.0).b;
  float tone = textureLod(noise, vec2(round_ * 3.0 + 0.5, deep * 0.05), 0.0).a;
  float body = smoothstep(0.14, 0.60, rays) * (0.16 + 1.25 * fine * fine) * smoothstep(0.0, 0.30, wide);
  vec3 deepest = mix(vec3(0.015, 0.06, 0.40), vec3(0.10, 0.03, 0.42), smoothstep(0.35, 0.7, tone));
  vec3 bright = mix(vec3(0.16, 0.62, 1.0), vec3(0.42, 0.52, 1.0), tone);
  vec3 light = mix(deepest, bright, smoothstep(0.08, 0.7, body)) * body * 0.95;
  // The walls of it glow a little, and all comes out of a soft light far ahead.
  light += mix(vec3(0.010, 0.030, 0.12), vec3(0.018, 0.010, 0.07), smoothstep(0.1, 0.9, wide)) * (0.3 + 0.9 * rays);
  vec3 ball = vec3(0.42, 0.72, 1.0) * 0.62 * exp(-off * 34.0) + vec3(0.06, 0.27, 0.95) * 0.40 * exp(-off * 9.0);
  return light + ball * step(0.0, front);
}

vec3 skyAt(vec3 way) {
  vec3 light = vec3(0.0);
  float pixel = 0.5 * (length(dFdx(way)) + length(dFdy(way)));
  if (here > 0.0) {
    vec3 to = vec3(turned.x * way.x - turned.y * way.z, way.y, turned.y * way.x + turned.x * way.z);
    Hole seen = holeAt(to, pixel);
    // Near the hole one pixel sees a wide piece of the sky.
    float wide = max(pixel, 0.7 * max(length(dFdx(seen.past)), length(dFdy(seen.past))));
    vec3 cloud = cloudsAt(clouds, normalize(mix(to, seen.past, 0.6)));
    cloud = CLOUDS * deepened(cloud) * smoothstep(2.6, 10.0, seen.b);
    vec3 behind = cloud + vec3(0.0015, 0.002, 0.004) + starsAt(seen.past, wide) * (1.0 - 0.7 * min(cloud.r * 6.0, 1.0));
    light += withHole(behind, seen, pixel) * here;
  }
  if (there > 0.0) {
    vec3 cloud = CLOUDS * vec3(0.62, 0.48, 0.74) * deepened(cloudsAt(clouds2, way));
    vec3 behind = cloud + vec3(0.0015, 0.003, 0.006) + starsAt(way.zyx, pixel) * (1.0 - 0.7 * min(cloud.b * 4.0, 1.0));
    light += withGiant(behind, way, pixel) * there;
  }
  if (rush > 0.0) light += tunnelAt(way) * smoothstep(0.25, 1.0, rush);
  return light;
}`
