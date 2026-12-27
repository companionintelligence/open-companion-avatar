/**
 * When what happens as the gate opens. Everything goes by one number, `awake`, from 0 to 1: how far the gate has got,
 * which is worked out from its level. So all of it runs backward as the gate shuts, and turns round in the middle if
 * the visitor changes their mind.
 *
 * Over five seconds: the signs wake from the feet up until 2.4, light climbs the inner edge from 2.1 to 3.4, a skin of
 * water grows inward from it, and from 3.2 on it opens from the middle. Meanwhile the companion walks back from the
 * marker stone and the view with him, so that on a phone too all of the arch is in sight when it opens.
 */
export const TIMELINE = /* glsl */ `
  /** The level has been eased already. This is the even pace behind it. */
  float awakeAt(float level) { return 0.5 - sin(asin(clamp(1.0 - 2.0 * level, -1.0, 1.0)) / 3.0); }
  float between(float from, float to, float x) { return clamp((x - from) / (to - from), 0.0, 1.0); }
  /** How far a sign has woken: 0 for the first of them, 1 for the keystone. */
  float signAt(float awake, float rank) { float at = 0.06 + rank * 0.35; return smoothstep(at, at + 0.07, awake); }
  float climbAt(float awake) { return between(0.42, 0.68, awake); }
  float skinAt(float awake) { return between(0.46, 0.66, awake); }
  float openAt(float awake) { return between(0.64, 1.0, awake); }
  const vec3 COLD = vec3(0.347, 0.807, 0.745);
  const vec3 WARM = vec3(1.0, 0.759, 0.434);
`
