import { GRAIN } from '../shaderKit'

/**
 * The end of a shader that only adds light, in place of a bare `FINISH`.
 *
 * On a phone the picture is already through the tone curve when a layer is added to it, and the curve is steepest near
 * black: the faint rim of every beam would come out as a grey edge. So what is added here is the step from a dark wall
 * to the same wall with this light on it. The curve is a short one that comes close to the app's, since many layers use
 * it. In linear light, on a computer, that step is the light itself.
 *
 * And what is bright already gets less of it: else three beams that cross are white, and so is teal before pink smoke.
 */
export const LIGHT = /* glsl */ `
void grain() {
  ${GRAIN}
}
/** From light to what a phone shows, by the short curve. */
vec3 curve(vec3 x) {
  return sqrt(min(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 1.0));
}
void add(vec3 light) {
  #ifdef TONE_MAPPING
    const vec3 wall = vec3(0.018, 0.018, 0.026), wallShown = vec3(0.0945, 0.0945, 0.1256);
    gl_FragColor.rgb = curve(light + wall) - wallShown;
    gl_FragColor.a = dot(gl_FragColor.rgb, vec3(0.45));
  #else
    gl_FragColor = vec4(linearToOutputTexel(vec4(light, 1.0)).rgb, min(dot(light, vec3(0.32)), 0.65));
  #endif
  grain();
}
/** For what is small and glows by itself. It hides what is behind it, else gold before pink would be white. */
void burn(vec3 light) {
  add(light);
  gl_FragColor.a = min(max(gl_FragColor.r, gl_FragColor.g) * 0.8, 0.9);
}
/** For what also covers. \`light\` is not yet multiplied by \`cover\`. */
void lay(vec3 light, float cover) {
  #ifdef TONE_MAPPING
    light = toneMapping(light);
  #endif
  gl_FragColor = vec4(linearToOutputTexel(vec4(light, 1.0)).rgb * cover, cover);
  grain();
}
`

/** For vertex shaders: where the eye is, in the metres of the scene. In a headset each eye has its own. */
export const EYE = /* glsl */ `
vec3 eyeInScene() { return (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; }
`
