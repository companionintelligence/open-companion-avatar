import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { DoubleSide, type Mesh } from 'three'
import { levelOf, sceneTime } from '../../levels'
import { behindAvatar, beforeAvatar, FINISH, NOISE, showMaterial, untouched } from '../shaderKit'
import { wayToHole } from './hole'
import { latticeSphere, type Net } from './lattice'
import type { Course } from './voyage'
import { glslWay } from './ways'

const seconds = 4.4

/**
 * The shield: a net of six-sided panes of light. It is built pane by pane from below to above, each with a flash of its
 * own edges, and then it is hardly there. Only where patches drift over it do the edges glow, and where a grain of dust
 * touches it, rings run out through the panes.
 */
export function Shield({
  at,
  radius,
  fine,
  from,
  to,
  bubble = false,
  course
}: Net & { course: Pick<Course, 'still' | 'here'> }) {
  const mesh = useRef<Mesh>(null)
  const level = levelOf('shield')
  const [geometry, material] = useMemo(() => {
    const geometry = latticeSphere(fine, bubble ? undefined : ({ y, z }) => z < 0.1 && y > from - 0.1 && y < to + 0.2)
    const material = showMaterial({
      side: DoubleSide,
      uniforms: { level, time: sceneTime, flare: { value: 1 }, still: course.still, here: course.here },
      defines: bubble ? { BUBBLE: 1 } : {},
      vertexShader: /* glsl */ `
        attribute vec4 pane;
        attribute float inner;
        uniform float level, time, flare, still, here;
        varying float edge;
        varying vec4 shine;
        varying vec3 touch;
        ${NOISE}
        void main() {
          edge = inner;
          vec4 place = modelMatrix * vec4(position, 1.0);
          float other = fract(pane.w * 37.7);
          // How long ago this pane was built, where the whole net takes 1. It flares up and settles.
          float turn = 0.24 * pane.w;
          turn += 0.76 * clamp((pane.y - ${from.toFixed(2)}) / ${(to - from).toFixed(2)}, 0.0, 1.0);
          // It takes a quarter of a second to come up: nothing here may flash.
          float since = level * 1.62 - turn, there = smoothstep(0.0, 0.24, since);
          float fresh = there * exp(-max(since - 0.12, 0.0) * 5.5) * flare;
          // For a visitor who asked for less motion, all of it only fades in.
          if (still > 0.0) { there = level; fresh = 0.0; }
          // Patches that drift over it.
          float patch_ = noise3(pane.xyz * ${bubble ? '1.7' : '3.1'} + vec3(time * 0.11, -time * 0.07, time * 0.05));
          patch_ = smoothstep(0.52, 0.78, patch_ + 0.12 * (other - 0.5));
          float ring = 0.0, struck = 0.0;
          touch = vec3(9.0);
          #ifndef BUBBLE
            for (int i = 0; i < 2; i++) {
              float turn_ = floor(time / ${seconds.toFixed(1)}) - float(i);
              float age = time - turn_ * ${seconds.toFixed(1)}, up_ = smoothstep(0.0, 0.3, age);
              vec3 chance = hash31(turn_ + 3.0);
              // Every other one straight ahead, where a phone sees it too.
              float aside = (chance.x - 0.5) * (mod(turn_, 2.0) < 0.5 ? 0.42 : 1.9), up = mix(0.03, 0.33, chance.y);
              vec3 way = vec3(sin(aside) * cos(up), sin(up), -cos(aside) * cos(up));
              float off = acos(clamp(dot(pane.xyz, way), -1.0, 1.0)) * ${radius.toFixed(1)};
              float run = off - 0.2 - 1.75 * age;
              ring += exp(-run * run * 3.2) * exp(-age * 0.75) * up_ * (0.7 + 0.6 * other);
              struck += exp(-off * off * 2.6) * up_ * exp(-age * 1.5);
              vec3 from_ = place.xyz - modelMatrix[3].xyz - way * ${radius.toFixed(1)};
              if (i == 0) touch = from_ / max(up_ * exp(-age * 1.9), 0.02);
            }
            // All of that makes room for the hole, because its disc has to stay black.
            vec3 seen = normalize(modelMatrix[3].xyz + pane.xyz * ${radius.toFixed(1)} - cameraPosition);
            float room = 1.0 - here * smoothstep(0.985, 0.995, dot(seen, ${glslWay(wayToHole)}));
            patch_ *= room;
            ring *= 0.2 + 0.8 * room;
            struck *= 0.2 + 0.8 * room;
          #endif
          vec3 out_ = normalize(place.xyz - modelMatrix[3].xyz), to = normalize(place.xyz - cameraPosition);
          float rim = 1.0 - abs(dot(out_, to));
          rim *= rim;
          #ifdef BUBBLE
            // The far side of it stands behind the ship, and is fainter.
            float front = dot(out_, to) < 0.0 ? 1.0 : 0.4;
            shine = vec4(0.10, 0.02, 0.004, 0.0) + patch_ * vec4(0.20, 0.07, 0.02 * other, 0.0);
            shine += rim * vec4(0.9, 0.20, 0.10, 0.0) + fresh * vec4(1.6, 0.7, 0.30 * other, 1.0);
            shine *= front;
          #else
            shine = vec4(0.034 + 0.42 * patch_, 0.007 + 0.11 * patch_, 0.002 + 0.022 * patch_ * other, 0.0);
            shine += fresh * vec4(1.5, 0.6, 0.20 * other * other, 0.7);
            shine += ring * vec4(0.95, 0.36, 0.10 * other, 0.6) + struck * vec4(0.7, 0.5, 0.16, 0.6);
          #endif
          shine *= there;
          touch /= max(there, 0.02);
          gl_Position = projectionMatrix * viewMatrix * place;
        }`,
      fragmentShader: /* glsl */ `
        uniform float level;
        varying float edge;
        varying vec4 shine;
        varying vec3 touch;
        void main() {
          // The line at the edge of a pane, never thinner than a pixel but dimmer, and the light it spreads inward.
          float wide = ${bubble ? '0.055' : '0.020'}, pixel = fwidth(edge), seen = max(wide, pixel * 0.9);
          // At the border of a small triangle the number can come out far below 0.
          float off = clamp(edge, 0.0, 1.0);
          float line = (1.0 - smoothstep(seen * 0.45, seen * 1.35, off)) * min(1.0, 1.5 * wide / seen);
          float spread = exp(-off * 9.0) + 0.25 * exp(-off * 3.0);
          vec3 light = vec3(0.13, 0.86, 0.70) * (line * shine.x + spread * shine.y + shine.z * (1.0 - 0.6 * off));
          light += vec3(0.75, 1.0, 0.96) * line * shine.w * 0.7;
          float spark = dot(touch, touch);
          light += vec3(0.70, 1.0, 0.94) * (0.9 * exp(-spark * 90.0) + 0.22 * exp(-spark * 9.0)) * level;
          // The tone curve of phones and headsets lifts what is faint, and a net at rest is faint.
          #ifdef TONE_MAPPING
            light *= 0.45 + 0.55 * smoothstep(0.1, 0.9, light.g);
          #endif
          gl_FragColor = vec4(light, 0.0);
          ${FINISH}
        }`
    })
    return [geometry, material]
  }, [radius, fine, from, to, bubble, level, course])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  const last = useRef(0)
  useFrame((_, dt) => {
    if (mesh.current) mesh.current.visible = level.value > 0
    // The panes flare up as they are built. When they go, they only glow a little.
    const { flare } = material.uniforms
    if (level.value !== last.current) {
      const want = level.value > last.current ? 1 : 0.3
      flare.value += Math.max(-dt * 4, Math.min(dt * 4, want - flare.value))
    }
    last.current = level.value
  })
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={at}
      scale={radius}
      renderOrder={bubble ? beforeAvatar : behindAvatar}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
