/**
 * Half a step of grain, without which a night has rings. On its way through the bloom the picture is still in even steps
 * of light, where one such step is ten of the screen's in the dark: a grain there would be a pattern of dots, and one
 * more with each layer. So only what goes to the screen as it is gets one.
 */
export const GRAIN = /* glsl */ `
  if (linearToOutputTexel(vec4(0.5)).r > 0.6)
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
`
