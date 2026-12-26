import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry, type Mesh } from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { behindAvatar, FINISH, pointSize, showMaterial, untouched } from '../shaderKit'
import type { Course } from './voyage'
import { degree } from './ways'

/** How far ahead the first of them are seen, and how far behind the visitor the last. */
const [before, after] = [210, 14]

/**
 * The stars that the ship passes while it jumps. They stand at real places round it, so that near ones rush by and far
 * ones hardly move, for both eyes. The faster the ship, the longer they are drawn.
 */
export function Streaks({ course, small }: { course: Pick<Course, 'rush' | 'gone'>; small?: boolean }) {
  const mesh = useRef<Mesh>(null)
  const [geometry, material, measure] = useMemo(() => {
    const count = small ? 700 : 2000
    const random = seededRandom(1969)
    const stars = new Float32Array(count * 4)
    const kinds = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      const around = random() * Math.PI * 2
      // All stand clear of the room, which is round and 9 metres wide.
      const out = 6.5 + 62 * random() ** 0.95
      stars.set([Math.cos(around) * out, Math.sin(around) * out, random() * (before + after), random() ** 5], i * 4)
      kinds.set([random(), random()], i * 2)
    }
    const plane = new PlaneGeometry(1, 2)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.setAttribute('star', new InstancedBufferAttribute(stars, 4))
    geometry.setAttribute('kind', new InstancedBufferAttribute(kinds, 2))
    geometry.instanceCount = count
    const { tall, measure } = pointSize()
    const material = showMaterial({
      side: DoubleSide,
      uniforms: { ...course, tall },
      vertexShader: /* glsl */ `
        attribute vec4 star;
        attribute vec2 kind;
        uniform float rush, gone, tall;
        varying vec2 at;
        varying vec3 light;
        void main() {
          float pace = rush * rush, drawn = 0.02 + 22.0 * pace * mix(0.5, 1.4, kind.y);
          float z = mod(star.z + gone, ${before + after}.0) - ${before}.0;
          vec4 head = modelViewMatrix * vec4(star.xy, z, 1.0), tail = modelViewMatrix * vec4(star.xy, z - drawn, 1.0);
          // What has passed the eye is cut off just before it.
          float cut = -0.3;
          if (head.z > cut) head = mix(tail, head, clamp((cut - tail.z) / max(head.z - tail.z, 1e-4), 0.0, 1.0));
          at = vec2(position.x + 0.5, position.y);
          vec4 middle = mix(tail, head, at.x);
          float away = max(-middle.z, 0.3);
          // Never thinner than a pixel, but dimmer.
          float pixel = 2.0 * away / (projectionMatrix[1][1] * tall);
          float thin = 0.016 + 0.034 * star.w, wide = max(thin, pixel * 1.15);
          vec2 run = head.xy / head.z - tail.xy / tail.z;
          float length_ = length(run) * away;
          vec2 along = length_ > 1e-5 ? -run / length(run) : vec2(1.0, 0.0);
          // A short one is a round point.
          float round_ = 1.0 - smoothstep(0.0, 6.0 * wide, length_);
          middle.xy += (vec2(-along.y, along.x) * at.y + along * (at.x - 0.5) * 2.0 * round_) * wide;
          float fade = smoothstep(-${after}.0, 2.0, -z);
          fade *= 1.0 - smoothstep(${Math.round(before * 0.55)}.0, ${before}.0, -z);
          vec3 cool = mix(vec3(0.20, 0.46, 1.0), vec3(0.86, 0.94, 1.0), kind.x * kind.x);
          light = cool * fade * smoothstep(0.0, 0.06, pace) * (0.38 + 3.2 * star.w);
          light *= min(1.0, 2.0 * thin / wide + 0.12);
          gl_Position = tail.z > cut ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * middle;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 at;
        varying vec3 light;
        void main() {
          float body = exp(-at.y * at.y * 3.4) * smoothstep(0.0, 0.75, at.x) * (1.0 - smoothstep(0.93, 1.0, at.x));
          gl_FragColor = vec4(light * body, 0.0);
          ${FINISH}
        }`
    })
    return [geometry, material, measure]
  }, [course, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  useFrame(() => {
    if (mesh.current) mesh.current.visible = course.rush.value > 0
  })
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={[0, 1.6, 0]}
      rotation-x={7 * degree}
      renderOrder={behindAvatar}
      frustumCulled={false}
      raycast={untouched}
      onBeforeRender={measure}
    />
  )
}
