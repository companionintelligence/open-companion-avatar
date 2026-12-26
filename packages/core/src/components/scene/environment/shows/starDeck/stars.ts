/**
 * Stars, for a sky. They are worked out from the way one looks, so they are as sharp as the screen, and where a black
 * hole bends that way they are drawn out into arcs.
 */
export const stars = /* glsl */ `
// From "Hash without Sine" (shadertoy.com/view/4djSRW, MIT, (c) 2014 David Hoskins).
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
/** One star in each of some cells of a grid: 'cells' from its middle to the sky, and stars in this 'share' of them. */
vec3 starsIn(vec3 way, float pixel, float cells, float share, float size) {
  vec3 p = way * cells, cell = floor(p), h = hash33(cell);
  if (h.x > share) return vec3(0.0);
  vec3 off = p - cell - 0.5 - (vec3(h.yz, fract(h.y * 37.0)) - 0.5) * 0.5;
  off -= way * dot(off, way);
  // Never smaller than a pixel, but dimmer.
  float seen = max(pixel * cells * 0.72, size), kind = fract(h.z * 91.7), rank = h.x / share;
  const vec3 white = vec3(0.96, 0.97, 1.0);
  vec3 tint = mix(vec3(0.52, 0.68, 1.0), white, min(kind / 0.55, 1.0));
  tint = mix(tint, vec3(1.0, 0.66, 0.38), max(kind - 0.55, 0.0) / 0.45);
  float r = dot(off, off) / (seen * seen);
  float light = (0.05 + pow(rank, 9.0) * 1.6) * min(1.0, 2.2 * size * size / (seen * seen));
  return tint * (exp(-r) + 0.05 * exp(-r * 0.06)) * light;
}
`
