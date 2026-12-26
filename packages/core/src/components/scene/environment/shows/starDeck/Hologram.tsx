import { useEffect, useMemo } from 'react'
import { DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry } from 'three'
import { levelOf, sceneTime } from '../../levels'
import { beforeAvatar, FINISH, pointSize, showMaterial, untouched } from '../shaderKit'
import type { Net } from './lattice'
import { linesOfShip } from './model'
import type { Course } from './voyage'

/**
 * The ship, in lines of light over the table. All its lines are one thing to draw. It turns slowly, a bright band runs
 * up through it now and then as if it were drawn anew, and in a jump small stars run past it.
 */
export function Hologram({ at, course }: { at: Net['at']; course: Pick<Course, 'rush' | 'gone'> }) {
  const [geometry, material, measure] = useMemo(() => {
    const lines = linesOfShip()
    const plane = new PlaneGeometry(1, 2)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.instanceCount = lines.length
    const parts = {
      from: lines.flatMap(({ from, light }) => [...from, light]),
      to: lines.flatMap(({ to, thick }) => [...to, thick / 1000]),
      out_: lines.flatMap(({ out, kind }) => [...out, kind])
    }
    for (const [name, numbers] of Object.entries(parts))
      geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(numbers), 4))
    const { tall, measure } = pointSize()
    const material = showMaterial({
      side: DoubleSide,
      uniforms: {
        time: sceneTime,
        shield: levelOf('shield'),
        rush: course.rush,
        gone: course.gone,
        tall
      },
      vertexShader: /* glsl */ `
        attribute vec4 from, to, out_;
        uniform float time, shield, rush, gone, tall;
        varying vec3 at;
        varying vec3 light;
        varying vec2 beam;
        void main() {
          vec3 a = from.xyz, b = to.xyz, n = out_.xyz;
          float glow = from.w, kind = out_.w;
          if (kind == 1.0) {
            float turn = time * 0.5, c = cos(turn), s = sin(turn);
            mat2 round_ = mat2(c, s, -s, c);
            a.yz = round_ * a.yz; b.yz = round_ * b.yz; n.yz = round_ * n.yz;
          }
          if (kind == 2.0) {
            a.x = 0.34 - 0.68 * fract(a.x + gone * 0.012 * (0.6 + 0.6 * a.x));
            b = a + vec3(0.09 * rush, 0.0, 0.0);
            glow *= rush * (1.0 - smoothstep(0.2, 0.34, abs(a.x)));
          }
          float yaw = time * 0.16 - 1.63, c = cos(yaw), s = sin(yaw);
          // The ship climbs a little.
          mat3 climb = mat3(0.978, 0.208, 0.0, -0.208, 0.978, 0.0, 0.0, 0.0, 1.0);
          mat3 stand = kind == 4.0 ? mat3(1.0) : mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c) * climb;
          a = stand * a; b = stand * b; n = stand * n;
          float middle = 0.5 * (a.y + b.y);
          vec4 head = modelViewMatrix * vec4(b, 1.0), tail = modelViewMatrix * vec4(a, 1.0);
          at = vec3(position.x + 0.5, position.y, 0.0);
          vec4 here = mix(tail, head, at.x);
          float away = -here.z, pixel = 2.0 * away / (projectionMatrix[1][1] * tall);
          float thin = to.w * 0.8, wide = max(thin, pixel * 0.62) * 1.9;
          vec2 run = head.xy / head.z - tail.xy / tail.z;
          float reach = length(run) * away;
          vec2 along = reach > 1e-5 ? -run / length(run) : vec2(1.0, 0.0);
          // The ends are round, so that a line without length is a point.
          here.xy += (vec2(-along.y, along.x) * at.y + along * (at.x - 0.5) * 2.0) * wide;
          at = vec3((at.x - 0.5) * (reach + 2.0 * wide), at.y * wide, 0.5 * reach);
          at /= wide;
          // Lines on the far side of the ship are fainter.
          float near = dot(n, n) > 0.0 ? dot(normalize(normalMatrix * n), normalize(-here.xyz)) : 1.0;
          glow *= mix(0.16, 1.0, smoothstep(-0.35, 0.45, near)) * min(1.0, 1.35 * thin / (wide / 1.9) + 0.25);
          // It is drawn anew from below to above.
          float scan = (middle + 0.4 - fract(time / 7.0) * 1.5) * 26.0;
          glow *= 1.5 + 0.9 * exp(-scan * scan);
          vec3 tint = mix(vec3(0.12, 0.80, 0.72), vec3(0.45, 1.0, 0.92), clamp(glow - 0.4, 0.0, 1.0));
          if (kind == 3.0) { tint = vec3(1.0, 0.62, 0.22); glow *= 0.75 + 0.25 * sin(time * 1.6); }
          float swell = 0.85 + 0.15 * sin(time * 0.7 + a.x * 17.0 + a.z * 23.0);
          if (kind == 4.0) glow = from.w * (0.8 + 0.4 * shield) * swell;
          light = tint * glow;
          beam = vec2(kind == 4.0 ? 1.0 : 0.0, position.x + 0.5);
          gl_Position = projectionMatrix * here;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 at, light;
        varying vec2 beam;
        void main() {
          float off = length(vec2(max(abs(at.x) - at.z, 0.0), at.y));
          vec3 glow = light * exp(-off * off * 3.6) * (1.0 - smoothstep(0.8, 1.0, off));
          // A beam grows faint on its way up.
          glow *= mix(1.0, exp(-beam.y * 3.0) * (1.0 - beam.y), beam.x);
          // Phones and headsets lay the lines over each other after the tone curve, where many of them make white.
          #ifdef TONE_MAPPING
            glow *= mix(0.48, 0.28, beam.x);
          #endif
          // Many lines lie over each other here. Where one has nothing to add, it must not add its grain either. A beam is
          // wide and faint, and would end in an edge there.
          if (glow.g < mix(0.004, 0.0004, beam.x)) discard;
          gl_FragColor = vec4(glow, 0.0);
          ${FINISH}
        }`
    })
    return [geometry, material, measure]
  }, [course])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  return (
    <mesh
      geometry={geometry}
      material={material}
      position={at}
      renderOrder={beforeAvatar}
      frustumCulled={false}
      raycast={untouched}
      onBeforeRender={measure}
    />
  )
}
