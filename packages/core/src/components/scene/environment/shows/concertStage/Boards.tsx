import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry } from 'three'
import { behindAvatar, noisePicture, showMaterial, untouched } from '../shaderKit'
import { EYE, LIGHT } from './lightKit'
import { PLUME, type Reach } from './plume'
import { firstFountain, lamps, lean, type Rig } from './rig'

/** The boards and the top of the riser, a hair above them: from one corner to the other, and in how many squares. */
const floors = [
  { x: [-4.4, 4.4], z: [-5.5, 4.2], y: 0.006, across: 66, along: 72 },
  { x: [-0.1, 2.5], z: [-4.95, -2.95], y: 0.408, across: 18, along: 12 }
]

/**
 * What the polished boards show of all the light: long streaks of the lamps and the sparks, and the smoke's colours.
 *
 * All of that is soft, so it is worked out at the corners of small squares and not for every point. Only the wear of
 * the wood is seen from close by.
 */
export function Boards({ small, rig, reach }: { small?: boolean; rig: Rig; reach: Reach }) {
  const [geometry, material] = useMemo(() => {
    const geometry = new BufferGeometry()
    const points: number[] = []
    const index: number[] = []
    for (const { x, z, y, ...squares } of floors) {
      const [across, along] = [squares.across, squares.along].map((n) => Math.round(small ? n * 0.75 : n))
      const first = points.length / 3
      for (let k = 0; k <= along; k++)
        for (let i = 0; i <= across; i++) {
          points.push(x[0] + ((x[1] - x[0]) * i) / across, y, z[0] + ((z[1] - z[0]) * k) / along)
          if (i === across || k === along) continue
          const a = first + k * (across + 1) + i
          const b = a + across + 1
          index.push(a, b, b + 1, a, b + 1, a + 1)
        }
    }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
    geometry.setIndex(index)
    const material = showMaterial({
      uniforms: { from: rig.from, aim: rig.aim, tint: rig.tint, reach, noise: noisePicture() },
      vertexShader: /* glsl */ `
        uniform vec3 from[${lamps}], aim[${lamps}], tint[${lamps}];
        varying vec3 sharp, wide;
        varying vec2 at;
        ${EYE}
        ${PLUME}
        vec3 v, back;

        /** How much a polished board throws of a light at \`l\` to the eye: long towards the eye, and narrow across. */
        void shine(vec3 l, vec3 light) {
          vec3 h = normalize(l + v);
          float slope = dot(h.xz, h.xz) / (h.y * h.y);
          float grazing = 1.0 - clamp(dot(v, h), 0.0, 1.0);
          float g2 = grazing * grazing;
          light *= 0.05 + 0.95 * g2 * g2 * grazing;
          sharp += light * exp(-slope * 58.0);
          wide += light * exp(-slope * 17.0);
        }

        void main() {
          at = position.xz;
          sharp = wide = vec3(0.0);
          vec3 eye = eyeInScene();
          v = normalize(eye - position);
          back = vec3(-v.x, v.y, -v.z);
          for (int i = 0; i < ${firstFountain}; i++) {
            vec3 off = position - from[i];
            float far = length(off);
            float facing = max(dot(off / far, aim[i]), 0.0);
            shine(-off / far, tint[i] * (0.55 + 4.0 * pow(facing, 24.0)));
          }
          for (int i = ${firstFountain}; i < ${lamps}; i++) {
            // A fountain is a line of light. What counts is the point of it that the board shows this eye.
            vec3 up = normalize(vec3(${lean.toFixed(3)} * -sign(from[i].x), 1.0, 0.0));
            vec3 off = position - from[i];
            float same = dot(back, up);
            float s = clamp((dot(off, up) - same * dot(off, back)) / max(1.0 - same * same, 0.02), 0.0, 2.4);
            shine(normalize(from[i] + up * s - position), tint[i] * (${small ? '3.0' : '4.6'} * exp(-s * 1.1) + 0.7));
          }
          if (reach.z > 0.01) {
            // The smoke stands on its head in the boards.
            float thick = 0.0, right = 0.0;
            for (int i = 0; i < 9; i++) {
              vec3 p = position + back * (1.2 + 0.55 * float(i));
              float one = smoothstep(-0.25, 0.35, courseAt(p, -1.0).depth);
              float other = smoothstep(-0.25, 0.35, courseAt(p, 1.0).depth);
              thick += one + other;
              right += other;
            }
            float cover = (1.0 - exp(-thick * 0.8)) * reach.z;
            wide += mix(vec3(1.0, 0.13, 0.45), vec3(0.07, 0.7, 0.78), right / max(thick, 1e-3)) * cover * 0.11;
          }
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D noise;
        varying vec3 sharp, wide;
        varying vec2 at;
        ${LIGHT}
        void main() {
          // Boards run to the back, so what they mirror breaks up along them.
          vec4 grain = texture2D(noise, at * vec2(0.9, 0.13));
          ${
            small
              ? 'add(mix(sharp, wide, grain.r) * (0.45 + 0.6 * grain.g));'
              : 'add(mix(sharp, wide, grain.r) * (0.45 + 1.1 * texture2D(noise, at * 0.21).g * grain.g) * 1.7);'
          }
        }`
    })
    return [geometry, material]
  }, [small, rig, reach])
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
      renderOrder={behindAvatar - 1}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
