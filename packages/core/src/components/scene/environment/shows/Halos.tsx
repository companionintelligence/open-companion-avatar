import { useEffect, useMemo } from 'react'
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry, type IUniform } from 'three'
import { FINISH, showMaterial, untouched, beforeAvatar } from './shaderKit'

export interface Halo {
  at: readonly [number, number, number]
  color: string
  /** Metres across, at its faintest. */
  size: number
  /** How bright its middle is: 1 is white where the colour is white. */
  strength: number
}

const always: IUniform<number> = { value: 1 }

/**
 * The soft light round lamps, coals and lit windows, which is what makes them look bright. Only computers have bloom, so
 * phones and headsets need it drawn. All of them are one thing to draw, as bright as `level`, from `levelOf`.
 *
 * Each is a flat disc that faces the eye, `near` metres before its lamp so that it does not cut into the wall behind.
 */
export function Halos({
  halos,
  level = always,
  near = 0.12,
  order = beforeAvatar
}: {
  halos: readonly Halo[]
  level?: IUniform<number>
  near?: number
  order?: number
}) {
  const [geometry, material] = useMemo(() => {
    const plane = new PlaneGeometry(1, 1)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.instanceCount = halos.length
    const colors = halos.flatMap(({ color, strength }) => new Color(color).multiplyScalar(strength).toArray())
    geometry.setAttribute('lamp', new InstancedBufferAttribute(new Float32Array(halos.flatMap(({ at, size }) => [...at, size])), 4))
    geometry.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(colors), 3))
    const material = showMaterial({
      uniforms: { level, near: { value: near } },
      vertexShader: /* glsl */ `
        attribute vec4 lamp;
        attribute vec3 tint;
        uniform float near;
        varying vec2 at;
        varying vec3 light;
        void main() {
          at = position.xy * 2.0;
          light = tint;
          vec4 middle = modelViewMatrix * vec4(lamp.xyz, 1.0);
          middle.xyz *= 1.0 - near / max(length(middle.xyz), near * 2.0);
          gl_Position = projectionMatrix * (middle + vec4(position.xy * lamp.w, 0.0, 0.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform float level;
        varying vec2 at;
        varying vec3 light;
        void main() {
          float r = dot(at, at);
          // A small bright heart, a glow, and a wide veil that ends softly at the rim.
          float glow = 0.62 * exp(-r * 160.0) + 0.26 * exp(-r * 22.0) + 0.12 * exp(-r * 4.5);
          gl_FragColor = vec4(light * glow * (1.0 - smoothstep(0.55, 1.0, r)) * level, 0.0);
          ${FINISH}
        }`
    })
    return [geometry, material]
  }, [halos, level, near])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  return <mesh geometry={geometry} material={material} renderOrder={order} frustumCulled={false} raycast={untouched} />
}
