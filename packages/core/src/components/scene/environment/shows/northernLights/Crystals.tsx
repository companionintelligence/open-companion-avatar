import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, type IUniform, type Mesh } from 'three'
import { levelOf } from '../../levels'
import { FINISH, showMaterial, untouched } from '../shaderKit'
import { crystals, most, rooted, shapes, sidesOf } from './crystalShapes'
import { iceOrder } from './Ice'
import type { Lake } from './lake'
import { iceLevel } from './place'

/**
 * All the crystals in one piece, each corner with what its crystal needs to know. Their images in the ice come first,
 * and are read backwards: in a mirror every triangle goes round the other way, and the card draws only one of the two.
 */
function solid(small: boolean) {
  const [corner, side, seat, turn, kind]: number[][] = [[], [], [], [], []]
  const all = crystals(small).map((one) => ({ ...one, ...sidesOf(one) }))
  for (const image of [1, 0])
    for (const { corners, normals, at, wide, high, shape, birth, seed, ...one } of all)
      for (let i = 0; i < corners.length; i++) {
        const k = image ? corners.length - 1 - i : i
        corner.push(...corners[k])
        side.push(...normals[k])
        seat.push(at.x, at.z, wide, high / shapes[shape].height)
        turn.push(...one.turn)
        kind.push(birth, shape, seed, image)
      }
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [
    ['position', corner, 3],
    ['side', side, 3],
    ['seat', seat, 4],
    ['turn', turn, 4],
    ['kind', kind, 4]
  ] as const)
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  return geometry
}

/**
 * Crystals of clear ice. For each dot the light is followed as it is in a real one: bent at the side where it comes in,
 * through the ice to the side where it goes out, thrown back there if it meets it at too flat an angle, and out to
 * the sky or the land. So the northern lights stand in them upside down, and every side has a brightness of its own.
 */
export function Crystals({ lake, small = false }: { lake: Lake; small?: boolean }) {
  const mesh = useRef<Mesh>(null)
  const level = levelOf('crystals')
  const [geometry, material] = useMemo(() => {
    const uniforms: Record<string, IUniform> = {
      ...lake.uniforms,
      planes: { value: shapes.flatMap(({ planes }) => planes) }
    }
    const material = showMaterial({
      uniforms,
      depthWrite: true,
      defines: { LOOKS: 1, BOUNCES: small ? 2 : 3, CRACKS: small ? 1 : 2, MOST: most },
      vertexShader: /* glsl */ `
        attribute vec3 side;
        attribute vec4 seat, turn, kind;
        uniform float still, crystalLevel;
        varying vec3 spot, look, within;
        varying vec4 round;
        varying vec4 measure;
        flat varying vec3 normal_;
        flat varying float seed;
        const float ice = ${iceLevel.toFixed(3)};
        vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
        void main() {
          // It comes up first, and fills out after. For a visitor who asked for less motion it has its size at once.
          float grown = clamp((max(crystalLevel, still) * 1.02 - kind.x) / 0.34, 0.0, 1.0);
          float up = mix(grown * grown * (3.0 - 2.0 * grown), 1.0 - pow(1.0 - grown, 2.6), 0.4);
          float wide = seat.z * (0.25 + 0.75 * smoothstep(0.0, 1.0, grown));
          vec3 fit = grown > 0.0 ? vec3(wide, seat.w * up, wide) : vec3(0.0);
          within = position * fit;
          vec3 place = turned(turn, within) + vec3(seat.x, ice - ${rooted}, seat.y);
          spot = place;
          // The mirror image is what an eye as far under the ice would see.
          bool image = kind.w > 0.5;
          vec3 eye = cameraPosition;
          if (image) eye.y = 2.0 * ice - eye.y;
          look = place - eye;
          round = turn;
          measure = vec4(fit.xy, kind.yw);
          normal_ = side;
          seed = kind.z;
          vec3 shown = image ? vec3(place.x, 2.0 * ice - place.y, place.z) : place;
          gl_Position = projectionMatrix * viewMatrix * vec4(shown, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 planes[${shapes.length * most}];
        varying vec3 spot, look, within;
        varying vec4 round;
        varying vec4 measure;
        flat varying vec3 normal_;
        flat varying float seed;
        ${lake.glsl}
        vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

        /** The light that comes from a way: the sky, the land, the lanterns on the jetty, or the frost on the ice. */
        vec3 around(vec3 from, vec3 way, float glint) {
          vec3 light = vec3(0.0);
          if (way.y > -0.06) light = outThere(from, normalize(vec3(way.x, max(way.y, 0.004), way.z)), 0.0);
          if (way.y < 0.02) {
            // White round the foot, where they have their light from, and black ice with the sky in it farther off.
            float far_ = (from.y - iceLevel) * length(way.xz) / max(-way.y, 0.02);
            vec3 frost = vec3(0.09, 0.19, 0.29) + vec3(0.03, 0.20, 0.11) * auroraLevel;
            frost += vec3(0.46, 0.90, 1.20) * crystalLevel * exp(-far_ * far_ * 9.0);
            vec3 black = vec3(0.004, 0.012, 0.022);
            black += auroraAt(normalize(vec3(way.x, abs(way.y) + 0.05, way.z)), 3.0) * 0.30;
            light = mix(mix(black, frost, exp(-far_ * 1.6)), light, smoothstep(-0.05, 0.01, way.y));
          }
          vec3 lamp = normalize(vec3(-2.1, 0.62, 0.4) - from);
          return light + vec3(1.0, 0.45, 0.13) * glint * pow(max(dot(way, lamp), 0.0), 260.0);
        }

        void main() {
          vec3 gaze = normalize(look);
          vec4 back = vec4(-round.xyz, round.w);
          vec3 fit = vec3(measure.x, measure.y, measure.x);
          vec3 way = turned(back, gaze), here = within;
          vec3 face = normalize(normal_ / fit);
          int first = int(measure.z + 0.5) * MOST;

          // The nearest edge, and the side beyond it. This, and the way out of the ice below:
          // After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
          float rim = 1.0;
          vec3 beside = face;
          for (int i = 0; i < MOST; i++) {
            vec4 one = planes[first + i];
            if (dot(one.xyz, normal_) > 0.9999) continue;
            vec3 n = one.xyz / fit;
            float off = abs(one.w - dot(n, here)) / length(n);
            if (off < rim) {
              rim = off;
              beside = n;
            }
          }
          // No side is quite flat, and every edge is a little round, so somewhere on it the sky is always mirrored.
          vec4 grain = texture2D(noises, vec2(within.x + within.z * 0.7, within.y) * 1.7 + seed);
          float near = length(fwidth(within));
          float edge = 1.0 - smoothstep(0.0, max(0.0045, near * 1.1), rim);
          vec3 bumped = normalize(face + (grain.rgb - 0.5) * 0.06 + normalize(beside) * edge * 0.8);
          if (dot(bumped, way) > -0.02) bumped = face;

          vec3 mirror = reflect(gaze, turned(round, bumped));
          float facing = clamp(-dot(bumped, way), 0.0, 1.0);
          float glance = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
          // A lamp seen through an edge would be a row of dots.
          float glint = 9.0 * smoothstep(near * 2.5, near * 6.0, rim);
          vec3 light = around(spot, mirror, glint) * glance * smoothstep(0.0, 0.12, facing);

          // Through the ice.
          vec3 inside = refract(way, bumped, 0.763);
          float gone = 0.0, seam = 1.0, reachOne = 0.0;
          vec3 out_ = inside;
          vec3 start = here;
          int bounces = measure.w > 0.5 ? 1 : BOUNCES;
          for (int b = 0; b < bounces; b++) {
            float reach = 1e3, second = 1e3;
            vec3 wall = face;
            for (int i = 0; i < MOST; i++) {
              vec4 one = planes[first + i];
              vec3 n = one.xyz / fit;
              float toward = dot(n, inside);
              if (toward < 1e-4) continue;
              float t = max((one.w - dot(n, here)) / toward, 0.0);
              if (t < reach) { second = reach; reach = t; wall = n; } else second = min(second, t);
            }
            here += inside * reach;
            gone += reach;
            if (b == 0) { seam = second - reach; reachOne = reach; }
            wall = normalize(wall);
            out_ = refract(inside, -wall, 1.31);
            if (dot(out_, out_) > 0.01) break;
            inside = reflect(inside, wall);
            out_ = inside;
          }
          vec3 through = around(spot, normalize(turned(round, out_)), glint * 0.4);
          vec3 clear = exp(-gone * vec3(1.9, 0.55, 0.30));
          light += through * clear * (1.0 - glance);

          // The light within: a core that is strongest at the foot, and old cracks that catch it.
          vec3 course = normalize(refract(way, bumped, 0.763));
          vec3 mid = start + course * min(gone, measure.x * 2.0) * 0.5;
          float core = exp(-dot(mid.xz, mid.xz) / (measure.x * measure.x * 0.16));
          float foot = exp(-within.y * 2.3);
          vec3 glow = vec3(0.30, 0.72, 1.0) * (0.06 + 0.40 * foot) * (0.25 + 0.75 * core);
          for (int i = 0; i < CRACKS; i++) {
            float k = float(i), turn = seed * 41.0 + k * 2.0;
            vec3 n = normalize(vec3(sin(turn), 0.62 - k * 0.85, cos(turn)));
            float t = (measure.y * (2.0 + 2.6 * k + measure.z) * n.y - dot(n, start)) / (dot(n, course) + 1e-4);
            vec3 at = start + course * t;
            float torn = texture2D(noises, at.xz * 1.3 + at.y * 0.9 + seed + k * 0.4).g;
            glow += vec3(0.50, 0.80, 1.0) * 0.15 * step(0.0, t) * step(t, reachOne) * smoothstep(0.30, 0.95, torn);
          }
          light += glow * (0.35 + 0.65 * crystalLevel) * (1.0 - glance);
          // Along an edge the ice is a little rough, here more and there less, and scatters what comes from above.
          vec3 ridge = turned(round, normalize(face + normalize(beside)));
          float lit = clamp(0.45 + 0.75 * dot(ridge, vec3(-0.40, 0.72, -0.57)), 0.0, 1.2);
          lit *= 0.25 + 1.5 * grain.g * grain.g;
          light += (vec3(0.50, 0.80, 1.0) * (0.12 + 0.42 * foot) + vec3(0.07, 0.46, 0.26) * auroraLevel) * edge * lit;
          light += vec3(0.5, 0.8, 1.0) * 0.10 * exp(-max(seam, 0.0) / 0.005);

          // Its foot is white with frost.
          float white = 1.0 - smoothstep(0.02, 0.20, spot.y - iceLevel + (grain.a - 0.5) * 0.22);
          vec3 frosty = vec3(0.42, 0.62, 0.80) * (0.6 + 0.5 * grain.r) + vec3(0.02, 0.2, 0.1) * auroraLevel;
          light = mix(light, frosty, white * 0.75);

          float cover = 1.0;
          if (measure.w > 0.5) {
            float deep;
            vec2 at = spot.xz - look.xz * ((spot.y - iceLevel) / look.y);
            float shine = shineAt(clamp(abs(gaze.y), 0.0, 1.0)) * 1.5 * (1.0 - snowAt(at, deep));
            light *= min(shine, 1.0);
            cover = min(shine * 2.4, 0.9);
          }
          gl_FragColor = vec4(light, cover);
          ${FINISH}
          // What does not grow comes out of the air instead.
          gl_FragColor *= mix(1.0, crystalLevel, still);
        }`
    })
    return [solid(small), material] as const
  }, [lake, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  useFrame(() => {
    if (mesh.current) mesh.current.visible = level.value > 0
  })
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      renderOrder={iceOrder + 1}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
