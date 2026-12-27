import { useEffect, useMemo } from 'react'
import { RingGeometry, type IUniform } from 'three'
import { levelOf } from '../../levels'
import { behindAvatar, FINISH, showMaterial, untouched } from '../shaderKit'
import type { Course } from './voyage'

/** Where the polished stone begins and ends: at the rug, and under the window seat. */
const [rug, seat] = [1.31, 4.2]

/**
 * The shine on the polished floor. For each spot of it the way that a look is thrown back is followed to the window:
 * over the seat, under the upper edge and between the posts, it finds the glow of what is outside. The stone is not a
 * perfect mirror, so all of it is soft and drawn out toward the visitor, and a few sums are enough for it.
 */
export function Polish({ course }: { course: Course & { noise: IUniform } }) {
  const [geometry, material] = useMemo(() => {
    const geometry = new RingGeometry(rug, seat, 64, 1).rotateX(-Math.PI / 2)
    const material = showMaterial({
      uniforms: { ...course, shield: levelOf('shield') },
      vertexShader: /* glsl */ `
        varying vec3 place;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          place = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D noise;
        uniform float here, there, rush, gone, shield;
        uniform vec2 turned;
        uniform vec4 bodies[3];
        varying vec3 place;
        // The tone curve of phones and headsets makes pale things white, and the veins of the stone must stay.
        #ifdef TONE_MAPPING
          const float SHINE = 0.24;
        #else
          const float SHINE = 1.0;
        #endif
        /** How far a look goes from here, level, until it is this far from the middle of the room. */
        float reach(vec2 way, float r) {
          float b = dot(place.xz, way);
          return -b + sqrt(max(b * b - dot(place.xz, place.xz) + r * r, 0.0));
        }
        /** A soft glow in the sky at so many degrees aside and up. */
        float glow(vec2 at, vec2 from, vec2 size) { vec2 d = (at - from) / size; return exp(-dot(d, d)); }
        void main() {
          vec3 look = normalize(place - cameraPosition), back = vec3(look.x, -look.y, look.z);
          float level_ = max(length(back.xz), 1e-3), climb = back.y / level_;
          vec2 way = back.xz / level_;
          vec4 grain = texture2D(noise, place.xz * 0.37), fine = texture2D(noise, place.xz * 2.1);
          climb *= 1.0 + 0.10 * (fine.r - 0.5);
          // Where it goes over the seat, and where it goes through the window.
          float near = reach(way, 4.07), far = reach(way, 4.80);
          vec2 out_ = place.xz + way * far;
          float aside = degrees(atan(out_.x, -out_.y)), soft = 0.05 + 0.10 * far;
          float open = smoothstep(0.5 - soft, 0.5 + soft, near * climb);
          open *= 1.0 - smoothstep(4.1 - soft, 4.1 + soft, far * climb);
          float pane = fract((aside + 78.0) / 22.2857), post = min(pane, 1.0 - pane) * 22.2857 * 0.0838;
          open *= smoothstep(0.02, 0.10 + soft, post) * (1.0 - smoothstep(76.0, 78.0, abs(aside)));
          float mirror = 0.045 + 0.955 * pow(1.0 - clamp(back.y, 0.0, 1.0), 5.0);

          vec2 at = degrees(vec2(atan(way.x, -way.y), atan(climb)));
          // The lit side of the planet is its right one.
          float turn = degrees(atan(turned.y, turned.x)), lit = degrees(atan(bodies[0].x, -bodies[0].z)) + 3.0;
          vec3 light = vec3(1.0, 0.50, 0.16) * 2.3 * here * glow(at, vec2(-turn, 9.0), vec2(10.0, 17.0));
          vec3 clouds = mix(vec3(0.30, 0.09, 0.07), vec3(0.05, 0.12, 0.26), smoothstep(-20.0, 20.0, at.x + turn));
          light += clouds * 0.35 * here;
          light += vec3(0.62, 0.80, 1.0) * 1.7 * there * glow(at, vec2(lit, 9.0), vec2(8.0, 17.0));
          light += vec3(0.05, 0.13, 0.22) * 0.8 * there;
          // It wanders slowly here too: so large a light must not flicker.
          float run = texture2D(noise, vec2(at.x / 24.0, length(place.xz) * 0.10 + gone * 0.0011)).r;
          light += vec3(0.16, 0.36, 1.0) * (0.45 + 1.0 * run * run) * rush;
          light += vec3(0.10, 0.62, 0.52) * (0.22 * shield + 1.6 * shield * (1.0 - shield)) * (0.5 + grain.g);
          gl_FragColor = vec4(light * open * mirror * SHINE * (1.35 + 0.9 * grain.r), 0.0);
          ${FINISH}
        }`
    })
    return [geometry, material]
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
      position-y={0.004}
      renderOrder={behindAvatar}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
