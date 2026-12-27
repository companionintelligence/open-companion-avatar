import type { IUniform, Object3D, WebGLRenderer } from 'three'
import { FINISH } from '../shaderKit'

/**
 * How much of its own glow a show has to draw. Computers draw the scene into a picture first and put a bloom round all
 * that is bright in it. Phones and headsets draw straight to the screen, and there is no glow but the one that is
 * drawn.
 */
export const ownGlow: IUniform<number> = { value: 1 }

/** 1 while the scene is seen in a headset, and 0 on a flat screen. */
export const inHeadset: IUniform<number> = { value: 0 }

/** For `onBeforeRender`: only then is it known where the picture goes. */
export const readGlow: Object3D['onBeforeRender'] = (renderer) => {
  const { xr } = renderer as WebGLRenderer
  inHeadset.value = xr.isPresenting ? 1 : 0
  ownGlow.value = renderer.getRenderTarget() && !xr.isPresenting ? 0.45 : 1
}

/**
 * `FINISH` for what one can see through. Straight on the screen, light is mixed with what is behind it after both have
 * been encoded, and there a faint glow counts for much more than it should: fire turns yellow and mist turns to milk.
 * So what is behind it gives way a little, which comes close to the sum of the two lights.
 *
 * On its way through the bloom the light stays as it is, and needs no end at all.
 */
export const MIX = /* glsl */ `
  if (linearToOutputTexel(vec4(0.5)).r > 0.6) {
    float keeps = 1.0 - clamp(gl_FragColor.a, 0.0, 1.0);
    ${FINISH}
    float most = max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b);
    gl_FragColor.a = 1.0 - pow(keeps, 0.4545) * (1.0 - clamp(most, 0.0, 1.0));
  }
`
