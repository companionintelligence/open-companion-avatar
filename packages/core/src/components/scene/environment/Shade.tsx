import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  CustomBlending,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  SrcColorFactor,
  Vector3,
  Vector4,
  ZeroFactor,
  type Mesh
} from 'three'
import { director, sight } from '../../../services/stage'
import { lightOf } from './levels'
import type { Effect } from './scenes/sceneSpec'

/** As far from the feet as a shadow is drawn, metres. */
const reach = 3.4

/**
 * The shadow that the host throws on the floor, away from what lights it: the fires behind them, a gate as it opens. The
 * light of a baked room lies where it lay when the room was built, with nobody in it.
 *
 * Each spot of the floor works out how much of the lamp the body hides from it. So the shadow is sharp at the feet and
 * softer the farther off it falls, and a low lamp throws a long one. What it takes away is that lamp's light alone: by
 * moonlight, the shadow of a fire is blue, and where two fires throw one each, neither is black.
 */
export function Shade({ effects }: { effects: Readonly<Record<string, Effect>> }) {
  const floor = useRef<Mesh>(null)
  const [lamps, geometry, material] = useMemo(() => {
    const lamps = Object.entries(effects).flatMap(([id, { shade }]) => {
      if (!shade) return []
      const level = lightOf(id)
      const { wide, bright } = shade
      if ('at' in shade) return shade.at.map((place) => ({ level, wide, bright, place, far: false }))
      const [x, y, z] = shade.from
      const flat = Math.hypot(x, z)
      return [{ level, wide, bright, place: [x / flat, y / flat, z / flat] as const, far: true }]
    })
    const material = new ShaderMaterial({
      defines: { LAMPS: lamps.length },
      uniforms: {
        from: { value: lamps.map(({ place, far }) => new Vector4(...place, far ? 0 : 1)) },
        bright: { value: lamps.map(() => new Vector3()) },
        wide: { value: lamps.map(({ wide }) => wide) }
      },
      // It lets through a share of what is there already.
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
      vertexShader: /* glsl */ `
        varying vec2 spot;
        void main() {
          spot = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 from[LAMPS];
        uniform vec3 bright[LAMPS];
        uniform float wide[LAMPS];
        varying vec2 spot;

        /** How much of a lamp is hidden by something this wide, seen from beside its middle. */
        float hides(float beside, float half_, float soft) {
          vec2 v = clamp((vec2(half_, -half_) - abs(beside)) / (2.0 * soft) + 0.5, 0.0, 1.0);
          v = v * v * (3.0 - 2.0 * v);
          return v.x - v.y;
        }

        void main() {
          vec3 all = vec3(1.0), left = vec3(1.0);
          for (int i = 0; i < LAMPS; i++) {
            all += bright[i];
            left += bright[i];
            // From the lamp past the body to this spot, as seen from above. A sun is as far from the one as the other.
            bool near = from[i].w > 0.5;
            vec2 way = near ? spot - from[i].xz : -from[i].xz;
            float far = length(way), past = dot(spot, way) / far;
            if (past <= 0.0 || (near && past >= far)) continue;
            float beside = (spot.x * way.y - spot.y * way.x) / far;
            // How high the light went by the body, and how far its edges have drifted apart since.
            float share = near ? past / far : past;
            float high = from[i].y * share, soft = wide[i] * share + 0.012;
            float body = hides(beside - 0.11, 0.075, soft) + hides(beside + 0.11, 0.075, soft);
            body = mix(body, hides(beside, 0.22, soft), smoothstep(0.70 - soft, 0.92 + soft, high));
            body = mix(body, hides(beside, 0.09, soft), smoothstep(1.40 - soft, 1.52 + soft, high));
            body *= 1.0 - smoothstep(1.72 - soft, 1.80 + soft, high);
            // Farther off, other light fills it.
            left -= bright[i] * min(body, 1.0) * exp(-0.3 * past) * smoothstep(0.0, 0.12, past);
          }
          left = mix(left / all, vec3(1.0), smoothstep(0.7, 1.0, length(spot) / ${reach.toFixed(1)}));
          if (min(left.r, min(left.g, left.b)) > 0.997) discard;
          gl_FragColor = vec4(left, 1.0);
          #include <colorspace_fragment>
        }`
    })
    return [lamps, new PlaneGeometry(reach * 2, reach * 2).rotateX(-Math.PI / 2), material]
  }, [effects])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  // After the avatar has moved, and once the levels are those of this frame.
  useFrame(() => {
    const mesh = floor.current
    if (!mesh) return
    const { x, z } = director.position
    const { from, bright } = material.uniforms as { from: { value: Vector4[] }; bright: { value: Vector3[] } }
    // Nobody on a seat has a shadow like somebody who stands.
    const standing = 1 - director.seating
    lamps.forEach(({ level, place, far, ...lamp }, i) => {
      if (!far) from.value[i].set((place[0] - x) / sight.size, place[1] / sight.size, (place[2] - z) / sight.size, 1)
      bright.value[i].set(...lamp.bright).multiplyScalar(level.value * standing)
    })
    mesh.position.set(x, 0.01, z)
    mesh.scale.setScalar(sight.size)
    mesh.visible = lamps.some(({ level }) => level.value * standing > 0.01)
  })
  return <mesh ref={floor} geometry={geometry} material={material} renderOrder={1} raycast={() => null} />
}
