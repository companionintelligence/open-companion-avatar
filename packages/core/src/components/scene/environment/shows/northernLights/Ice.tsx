import { useEffect, useMemo } from 'react'
import { BufferGeometry, Float32BufferAttribute, Vector2, Vector3, Vector4, type IUniform } from 'three'
import { FINISH, NOISE, showMaterial, untouched } from '../shaderKit'
import { useEtching } from './etching'
import type { Lake } from './lake'
import {
  flames,
  frostedPost,
  iceLevel,
  jettyEnd,
  jettySide,
  lake as shape,
  porch,
  stones,
  wayDown,
  windows
} from './place'
import { cracksPlate, frostPlate } from './scratches'

/** The first of all that one can see through: the crystals' mirror images and the mist are drawn over it. */
export const iceOrder = -40

/** How far the land goes round the jetty that lies under the picture of it, metres. */
const around = 62

/** The lake and the land round it, and the boards round the frosted post, which get frost on them too. */
function sheets() {
  const parts = 128
  const corners: number[] = []
  const heart = [shape.x, iceLevel, shape.z]
  const shore = (i: number) => {
    const turn = (i / parts) * Math.PI * 2
    return [shape.x + Math.sin(turn) * shape.wide * 1.1, iceLevel, shape.z + Math.cos(turn) * shape.long * 1.1]
  }
  const land = (i: number) => {
    const turn = (i / parts) * Math.PI * 2
    return [Math.sin(turn) * around, iceLevel, Math.cos(turn) * around]
  }
  for (let i = 0; i < parts; i++) {
    corners.push(...heart, ...shore(i), ...shore(i + 1))
    corners.push(...shore(i), ...land(i), ...land(i + 1), ...shore(i), ...land(i + 1), ...shore(i + 1))
  }
  const [left, right, front, back] = [-jettySide, jettySide, frostedPost.z + 1.3, jettyEnd]
  const [a, b, c, d] = [
    [left, 0.008, back],
    [left, 0.008, front],
    [right, 0.008, front],
    [right, 0.008, back]
  ]
  corners.push(...a, ...b, ...c, ...a, ...c, ...d)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(corners, 3))
  return geometry
}

/** Lamps that the ice mirrors as long warm streaks, with how strongly. The first are those that a phone draws too. */
const lamps = [
  ...windows.map(([x, y, z]) => new Vector4(x, y, z, 0.5)),
  new Vector4(...porch, 0.36),
  ...flames.slice(3, 8).map(([x, y, z]) => new Vector4(x, y, z, 0.2)),
  ...wayDown.map(([x, y, z]) => new Vector4(x, y, z, 0.14))
]

/**
 * The lake: black ice that mirrors the land and the sky, with cracks and bubbles in it, snow that the wind has left,
 * and the frost that runs out from its post before the crystals come.
 *
 * The land in the mirror is the same picture that stands behind everything. A ray that leaves the ice is followed to
 * the shore, which is where the trees and the cabin stand, and the picture is asked for what is there. So the mirror
 * image begins right where the shore ends, wherever one looks from.
 */
export function Ice({ lake, small = false }: { lake: Lake; small?: boolean }) {
  const [cracks, frost] = useMemo(() => [cracksPlate(small), frostPlate(small)] as const, [small])
  const inside = useEtching(cracks)
  const rime = useEtching(frost)
  const [geometry, material] = useMemo(() => {
    const uniforms: Record<string, IUniform> = {
      ...lake.uniforms,
      inside,
      rime,
      rimeFrom: { value: new Vector2(...frost.from) },
      rimeSize: { value: new Vector2(...frost.size) },
      lamps: { value: lamps },
      stones: { value: stones.flatMap(({ at: [x, z], size }) => [new Vector3(x, iceLevel, z), new Vector3(...size)]) }
    }
    const material = showMaterial({
      uniforms,
      defines: { DEPTHS: small ? 3 : 6, LOOKS: small ? 1 : 3, LAMPS: small ? 6 : lamps.length },
      vertexShader: /* glsl */ `
        varying vec3 place;
        void main() {
          place = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D inside, rime;
        uniform vec2 rimeFrom, rimeSize;
        uniform vec4 lamps[${lamps.length}];
        uniform vec3 stones[${stones.length * 2}];
        varying vec3 place;
        ${NOISE}
        ${lake.glsl}

        /** The stones in the mirror. They are nearly round, and have snow on them. */
        vec3 withStones(vec3 mirror, vec3 from, vec3 way, vec3 white) {
          for (int i = 0; i < ${stones.length}; i++) {
            vec3 o = (from - stones[i * 2]) / stones[i * 2 + 1], d = way / stones[i * 2 + 1];
            float a = dot(d, d), b = dot(o, d), under = b * b - a * (dot(o, o) - 1.0);
            if (b > 0.0 || under < 0.0) continue;
            float high = o.y - d.y * (b + sqrt(under)) / a;
            vec3 stone = mix(vec3(0.006, 0.010, 0.018), white * 0.8, smoothstep(0.42, 0.68, high));
            mirror = mix(mirror, stone, smoothstep(0.0, 0.3, under / a));
          }
          return mirror;
        }

        /**
         * The picture of the land was drawn from one place. From higher up it shows things where they are not: its own
         * ice, beyond this one, and the ground of the room itself, which was left out of it. 1 where that is so.
         */
        float amiss(vec3 look) {
          // Where the look meets the sphere that the picture is on.
          vec3 eye = cameraPosition - farFrom;
          float b = dot(eye, look);
          vec3 way = (eye + look * (sqrt(b * b - dot(eye, eye) + 6400.0) - b)) / 80.0;
          vec2 drawn = farFrom.xz + way.xz * (iceLevel - farFrom.y) / min(way.y, -1e-4);
          float ice = 1.0 - smoothstep(1.005, 1.02, length((drawn - middle) / halves));
          return max(ice, 1.0 - smoothstep(19.5, 21.5, length(drawn))) * step(way.y, -0.01);
        }

        void main() {
          vec3 look = place - cameraPosition;
          float away = length(look);
          look /= away;
          vec2 p = place.xz;
          float rim = length((p - middle) / halves);
          vec4 small_ = texture2D(drifts, p / 2.9), broad = texture2D(drifts, p / 21.0 + 0.2);

          // Frost, once it has come this far. Where it is new it still has the light in it that it came with.
          vec2 f = (p - rimeFrom) / rimeSize;
          vec4 fern = texture2D(rime, f) * step(abs(f.x - 0.5), 0.499) * step(abs(f.y - 0.5), 0.499);
          // On the boards it stays round its post.
          const vec2 post = vec2(${frostedPost.x.toFixed(2)}, ${frostedPost.z.toFixed(2)});
          if (place.y > -0.2) fern.rg *= 1.0 - smoothstep(1.1, 1.8, distance(p, post));
          float reach = max(crystalLevel, still) / 0.66, here = 1.0 - fern.a;
          float grown = smoothstep(here, here + 0.03, reach) * step(0.004, fern.a);
          float fresh = grown * (1.0 - smoothstep(here + 0.02, here + 0.34, reach));
          // For a visitor who asked for less motion it does not run out. It is there as far as the crystals are.
          float frosty = min(fern.r * 0.75 + fern.g * 0.62, 1.0) * grown * mix(1.0, crystalLevel, still);

          // The warm light of lamps: on what is white here, and in the mirror.
          float warmth = 0.0, streaks = 0.0;
          vec2 course = normalize(look.xz + 1e-5);
          for (int i = 0; i < LAMPS; i++) {
            vec3 off = lamps[i].xyz - place;
            vec3 to = vec3(lamps[i].x, 2.0 * iceLevel - lamps[i].y, lamps[i].z) - cameraPosition;
            float near = dot(off, off) + 0.06;
            warmth += lamps[i].w * off.y / (near * sqrt(near)) * 1.5;
            float far_ = length(to);
            to /= far_;
            float flat_ = length(to.xz), aside = (course.x * to.z - course.y * to.x) / flat_;
            float wide = 0.11 / far_ + 0.0016, tall = 0.10 / far_ + 0.012 + 0.045 * broad.g * broad.g;
            float along = abs(look.y - to.y) / tall;
            streaks += lamps[i].w * step(0.0, dot(course, to.xz)) * exp(-aside * aside / (wide * wide) - along);
          }
          vec3 warm = vec3(1.0, 0.44, 0.13);
          vec3 white = onWhite(p) + warm * warmth * 0.42;
          // Single flakes that happen to face the visitor.
          vec2 grain = p * 60.0, seat = floor(grain);
          float chance = hash12(seat);
          float spark = pow(max(0.5 + 0.5 * sin(chance * 400.0 + dot(look, vec3(61.0, 47.0, 53.0))), 0.0), 60.0);
          spark *= 1.0 - smoothstep(0.0, 0.24, length(grain - seat - 0.3 - 0.4 * vec2(chance, fract(chance * 57.0))));
          spark *= 1.0 - smoothstep(3.0, 8.0, away);
          white *= 1.0 + 6.0 * spark;
          vec3 rimed = white * (0.9 + 0.5 * fern.r) + vec3(0.10, 0.42, 0.62) * fresh;

          // Snow by the shore has the light that lies on the shore. The picture of the land knows it, but not round the
          // jetty, where the room itself is.
          vec3 landed = white * (0.93 + 0.2 * (small_.b - 0.5) + 0.2 * (broad.r - 0.5));
          if (place.y < -0.2 && rim > 0.86) {
            vec2 edge = middle + (p - middle) / rim * 1.012;
            vec4 snow = farAt(normalize(vec3(edge.x, iceLevel, edge.y) - farFrom));
            landed = mix(landed, snow.rgb, snow.a * smoothstep(19.5, 23.0, length(edge)));
          }

          vec3 light = rimed;
          float there = frosty;
          if (place.y < -0.2 && rim < 1.01) {
            // Not quite level, and dull in places where wind and sun have been at it.
            float dull = smoothstep(0.45, 0.8, broad.g * 0.7 + small_.g * 0.3);
            vec2 waves = (small_.gr - 0.5) * 0.016 + (vec2(small_.b, broad.b) - 0.5) * vec2(0.006, 0.008);
            vec3 up = normalize(vec3(waves.x, 1.0, waves.y));
            vec3 back = reflect(look, up);
            back.y = abs(back.y);
            float shine = shineAt(clamp(-look.y, 0.0, 1.0));

            // Down into the ice, layer by layer.
            // After VFX Forge, "effects/frost.js" (MIT, © 2026 Kevin Ngo).
            vec3 down = refract(look, vec3(0.0, 1.0, 0.0), 0.763);
            vec2 slide = down.xz / max(-down.y, 0.3);
            float lines = 0.0, walls = 0.0, milk = 0.0;
            for (int i = 0; i < DEPTHS; i++) {
              float share = float(i) / float(DEPTHS), under = share * 0.36;
              vec2 q = p + slide * under;
              vec4 c = texture2D(inside, q / ${cracks.size[0].toFixed(1)});
              if (i == 0) lines = c.r;
              if (i == 1 || i == 3) milk = max(milk, c.b * (1.0 - share * 0.8));
              float uneven = 0.65 + 0.35 * sin(dot(q, vec2(9.1, 6.3)) + share * 8.0);
              walls += c.g * (1.0 - smoothstep(c.a * 0.4, max(c.a, 0.001), share)) * (1.0 - share * 0.8) * uneven;
            }
            walls /= float(DEPTHS) * 0.45;
            float close = 1.0 - smoothstep(4.0, 30.0, away);
            vec3 inner = onWhite(p) * vec3(0.55, 0.78, 0.85) + warm * warmth * 0.2;
            light = vec3(0.0010, 0.0040, 0.0080) + vec3(0.0010, 0.0050, 0.0075) * broad.r;
            light += vec3(0.0, 0.006, 0.003) * auroraLevel;
            light += inner * (walls * 0.62 + lines * 1.1 + milk * 0.75) * close;

            vec3 from = vec3(p.x, iceLevel, p.y);
            vec3 mirror = withStones(outThere(from, back, 0.005 + 0.03 * dull), from, back, white);
            mirror += warm * streaks * 1.6;
            light = light * (1.0 - shine) + mirror * shine * (1.0 - 0.28 * dull);

            // Tufts of frost, and the snow that the wind has left.
            float deep, cover = snowAt(p, deep);
            float tufts = small_.a * smoothstep(0.45, 0.62, deep) * close * 0.7;
            float shore = smoothstep(0.84, 1.0, rim);
            float waves_ = 0.28 * (small_.b - 0.5) * (1.0 - 0.8 * shore);
            vec3 lying = mix(white, landed, smoothstep(0.86, 0.96, rim));
            lying *= 0.72 + 0.4 * smoothstep(0.66, 1.0, deep) + waves_;
            light = mix(light, white * 0.9, tufts);
            light = mix(light, lying, cover * 0.94);
            light = mix(light, rimed, frosty);

            // The air over it.
            float air = 1.0 - exp(-away * 0.008);
            light = mix(light, vec3(0.015, 0.036, 0.075) + vec3(0.008, 0.07, 0.04) * auroraLevel, air * 0.5);
          }
          if (place.y < -0.2) {
            // The ice ends under the snow of the shore, which comes to meet it in the colour that it has there. The far
            // shore is seen so flat that it is a third of a metre and more from one dot to the next: the snow is never
            // less than two of those.
            float dot_ = clamp(fwidth(rim), 1e-5, 0.03);
            float bank = smoothstep(0.972 - dot_ * 2.0, 0.992 - dot_, rim + (small_.r - 0.5) * 0.012);
            light = mix(light, landed, bank);
            there = max(1.0 - smoothstep(1.0 - dot_ * 0.5, 1.0 + dot_ * 0.5, rim), rim > 1.0 ? amiss(look) : 0.0);
          }
          gl_FragColor = vec4(light, 1.0);
          ${FINISH}
          // Only now, or a phone would draw every soft edge brighter than both of its sides.
          gl_FragColor *= there;
        }`
    })
    return [sheets(), material] as const
  }, [lake, inside, rime, cracks, frost, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  return (
    <mesh geometry={geometry} material={material} renderOrder={iceOrder} frustumCulled={false} raycast={untouched} />
  )
}
