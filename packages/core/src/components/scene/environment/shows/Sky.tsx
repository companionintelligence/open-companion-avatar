import { useEffect, useMemo } from 'react'
import { BackSide, ShaderMaterial, type IUniform } from 'three'
import type { SceneSpec } from '../scenes/sceneSpec'
import { useFar } from './farView'
import { FINISH, NOISE, untouched } from './shaderKit'

/** Far enough that nothing in it seems to move as the visitor walks, and well inside what the camera draws. */
const radius = 80

/**
 * The sky of a scene, and the land in front of it where the room was made with one (`far` in `scripts/rooms/kit.py`).
 *
 * `code` is GLSL with a `vec3 skyAt(vec3 way)`: the light from that way, which has a length of 1, with -Z straight
 * ahead and +Y up. It is endlessly far, so it goes along with whoever walks. The code can use the noise of
 * `shaderKit.ts`, `farAt`, `wayStep`, and `uniforms` it declares itself. All of it is one thing to draw, after the
 * room, so only what can be seen of it is worked out.
 */
export function Sky({
  scene,
  code,
  uniforms
}: {
  scene: Pick<SceneSpec, 'baked' | 'effects'>
  code: string
  uniforms?: Record<string, IUniform>
}) {
  const far = useFar(scene)
  const material = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        uniforms: { ...far.uniforms, ...uniforms },
        vertexShader: /* glsl */ `
          varying vec3 place, seen;
          void main() {
            place = position;
            seen = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 place, seen;
          /** From the way of one dot to that of the next. Inside a condition, as in skyAt, it would not be defined. */
          float wayStep;
          ${NOISE}
          ${far.glsl}
          ${code}
          void main() {
            vec4 land = farAt(normalize(place));
            vec3 way = normalize(seen);
            wayStep = length(fwidth(way));
            vec3 light = land.a < 1.0 ? skyAt(way) : vec3(0.0);
            gl_FragColor = vec4(mix(light, land.rgb, land.a), 1.0);
            ${FINISH}
          }`
      }),
    [far, code, uniforms]
  )
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh position={far.from} material={material} renderOrder={10} frustumCulled={false} raycast={untouched}>
      <sphereGeometry args={[radius, 48, 24]} />
    </mesh>
  )
}
