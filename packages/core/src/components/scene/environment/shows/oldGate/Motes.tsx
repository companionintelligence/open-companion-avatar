import { useEffect, useMemo } from 'react'
import { InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry } from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { levelOf, sceneTime, still } from '../../levels'
import { beforeAvatar, NOISE, noisePicture, showMaterial, untouched } from '../shaderKit'
import { flames } from './flames'
import { MIX, ownGlow } from './glow'
import { bowl, bowls, gate } from './measures'
import { TIMELINE } from './timeline'

/** What one of the small things is. The shader goes by the number. */
const kinds = { ember: 0, dust: 1, spark: 2, firefly: 3, smoke: 4, halo: 5 } as const

/** How many there are of each: on a computer, and on a phone. */
const counts = { ember: [96, 44], dust: [120, 54], spark: [90, 40], firefly: [9, 6] } as const

/** Where fireflies have their place: in the ivy on the right of the arch, and over the grass on both sides. */
const roosts = [
  [1.85, 1.3, -3.5],
  [1.75, 2.5, -3.45],
  [1.95, 0.7, -3.2],
  [2.6, 0.9, -3.9],
  [-1.95, 0.8, -3.7],
  [1.5, 3.3, -3.5],
  [-2.9, 1.2, -3.6],
  [3.0, 0.6, -2.0],
  [-3.3, 0.7, -2.4]
]

/** Soft light round what burns, for screens that have no bloom: place, metres across, strength. */
const halos = [
  ...bowls.map(([x, z]) => [x, bowl.coals + 0.42, z, 1.9, 0]),
  // The lantern on the table burns always.
  [-2.62, 0.93, -0.42, 0.8, 1]
]

/**
 * Everything small that flies, in one piece: embers over the bowls and a ribbon of smoke, dust and sparks out of the
 * gate, fireflies. Where each is follows from the time alone, so nothing has to be worked out from one picture to the
 * next.
 */
export function Motes({ small = false }: { small?: boolean }) {
  const [geometry, material] = useMemo(() => {
    const random = seededRandom(1911)
    const dice: number[] = []
    const what: number[] = []
    const add = (kind: number, x = 0, y = 0, z = 0) => {
      dice.push(random(), random(), random(), random())
      what.push(kind, x, y, z)
    }
    const many = (kind: 'ember' | 'dust' | 'spark' | 'firefly') => counts[kind][small ? 1 : 0]
    bowls.forEach(([x, z]) => add(kinds.smoke, x, bowl.coals + 0.75, z))
    halos.forEach(([x, y, z, size, always]) => {
      add(kinds.halo, x, y, z)
      dice.splice(-4, 2, size, always)
    })
    for (let i = 0; i < many('ember'); i++) add(kinds.ember, bowls[i % 2][0], bowl.coals + 0.1, bowls[i % 2][1])
    for (let i = 0; i < many('dust'); i++) add(kinds.dust)
    for (let i = 0; i < many('spark'); i++) add(kinds.spark)
    for (let i = 0; i < many('firefly'); i++) add(kinds.firefly, ...roosts[i])

    const plane = new PlaneGeometry(2, 2)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.instanceCount = what.length / 4
    geometry.setAttribute('dice', new InstancedBufferAttribute(new Float32Array(dice), 4))
    geometry.setAttribute('what', new InstancedBufferAttribute(new Float32Array(what), 4))
    const { half, sides, foot, z } = gate
    const material = showMaterial({
      toneMapped: false,
      uniforms: {
        time: sceneTime,
        still,
        flames,
        fire: levelOf('fire'),
        level: levelOf('gate'),
        ownGlow,
        noise: noisePicture()
      },
      vertexShader: /* glsl */ `
        attribute vec4 dice, what;
        uniform float time, still, flames, fire, level, ownGlow;
        varying vec2 at;
        varying vec3 light;
        flat varying float kind, seed, hides;
        ${NOISE}
        ${TIMELINE}
        const float HALF = ${half.toFixed(3)}, SIDES = ${sides.toFixed(3)};
        const float FOOT = ${foot.toFixed(3)}, PLANE = ${z.toFixed(3)};

        /** The top of the steps, or the ground. */
        float groundAt(vec3 p) {
          float wide = abs(p.x);
          return wide < 1.9 && p.z < -3.55 ? 0.30 : wide < 2.2 && p.z < -3.35 ? 0.15 : 0.0;
        }

        vec3 emberAt(float s, vec3 r) {
          float turn = r.x * 6.2832, fast = mix(0.75, 1.75, r.z);
          vec3 p = what.yzw + vec3(cos(turn), 0.0, sin(turn)) * 0.19 * sqrt(r.y);
          p.y += fast * (1.0 - exp(-s * 0.62)) / 0.62;
          p.xz += vec2(sin(s * 3.3 + r.y * 40.0), cos(s * 2.6 + r.z * 40.0)) * 0.055 * s;
          return p + vec3(0.055, 0.0, 0.03) * s * s;
        }

        /** Out of the opening into the still air of the courtyard, and slowly down. */
        vec3 dustAt(float s, vec3 r) {
          vec3 p = vec3((r.x * 2.0 - 1.0) * 0.98, FOOT + 0.15 + r.y * 2.85, PLANE + 0.08);
          p.x *= p.y > FOOT + SIDES ? sqrt(max(1.0 - pow((p.y - FOOT - SIDES) / HALF, 2.0), 0.1)) : 1.0;
          p.z += mix(0.45, 1.65, r.z * r.z) * (1.0 - exp(-s * 0.42)) / 0.42;
          p.x += (0.10 + 0.22 * r.y) * s * 0.35 + 0.09 * sin(s * 0.9 + r.x * 30.0);
          p.y += 0.05 * sin(s * 1.3 + r.z * 30.0) - 0.055 * s - 0.024 * s * s;
          p.y = max(p.y, groundAt(p) + 0.012);
          return p;
        }

        /** Thrown off the rim as it tears open, and drawn back as it closes. */
        vec3 sparkAt(float s, vec3 r) {
          float along = r.x * (2.0 * SIDES + 3.1416 * HALF);
          vec3 p = along < SIDES ? vec3(-HALF, along, 0.0)
            : along > SIDES + 3.1416 * HALF ? vec3(HALF, along - SIDES - 3.1416 * HALF, 0.0)
            : vec3(-cos((along - SIDES) / HALF) * HALF, SIDES + sin((along - SIDES) / HALF) * HALF, 0.0);
          vec3 inward = normalize(vec3(0.0, 1.5, 0.0) - p);
          p = p * 0.96 + vec3(0.0, FOOT, PLANE + 0.1);
          float slow = (1.0 - exp(-s * 1.5)) / 1.5;
          p += (inward * mix(-0.25, 0.9, r.y) + vec3((dice.w - 0.5) * 0.9, 0.55 * dice.z, mix(0.7, 2.6, r.z))) * slow;
          p.y -= 0.85 * s * s * (0.6 + 0.4 * dice.x);
          p.y = max(p.y, groundAt(p) + 0.012);
          return p;
        }

        void main() {
          kind = what.x;
          seed = dice.w;
          at = position.xy;
          light = vec3(0.0);
          hides = 0.0;
          vec3 spot = what.yzw, before = spot;
          vec2 size = vec2(0.0);
          float awake = awakeAt(level), open = openAt(awake);
          const float SHUTTER = 0.022;

          if (kind < 0.5) {
            float life = mix(1.3, 3.3, dice.x), turns = time / life + dice.y, k = fract(turns), s = k * life;
            vec3 r = hash31(floor(turns) * 7.31 + dice.z * 911.0);
            spot = emberAt(s, r);
            before = emberAt(s - SHUTTER, r);
            float hot = (1.0 - k) * (1.0 - 0.4 * r.y);
            // More of them fly up as the wood catches.
            float there = smoothstep(dice.w * 1.25, dice.w * 1.25 + 0.12, flames);
            light = mix(vec3(0.80, 0.085, 0.004), vec3(1.0, 0.50, 0.12), smoothstep(0.1, 0.75, hot));
            light *= 0.35 + 1.5 * hot;
            light *= smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.8, 1.0, k)) * there;
            // Once it is out of the flames it hides what is behind it. With the blue of the night added to it, the last
            // red would turn pink.
            hides = min(light.r * 2.0, 1.0) * smoothstep(0.7, 1.2, spot.y - what.z);
            size = vec2(mix(0.0032, 0.0072, dice.z * dice.z));
          } else if (kind < 1.5) {
            float life = mix(6.0, 11.0, dice.x), turns = time / life + dice.y, k = fract(turns), s = k * life;
            vec3 r = hash31(floor(turns) * 5.17 + dice.z * 733.0);
            spot = dustAt(s, r);
            before = dustAt(s - SHUTTER, r);
            // Each grain turns as it falls, and catches the light now and then.
            float glint = pow(max(0.5 + 0.5 * sin(time * mix(1.0, 2.6, dice.w) + dice.x * 50.0), 0.0), 3.0);
            float bright = dice.w > 0.72 ? 1.25 : 0.55;
            light = mix(vec3(1.0, 0.74, 0.42), vec3(1.0, 0.45, 0.12), step(0.72, dice.w));
            light *= bright * (0.35 + 0.65 * glint);
            light *= smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(0.72, 1.0, k)) * smoothstep(0.25, 0.9, open);
            size = vec2(mix(0.0022, 0.0056, dice.z * dice.z * dice.z));
          } else if (kind < 2.5) {
            // Its seconds are those of the opening, so it flies back as the gate shuts. They stop once the gate is
            // open, and by then it has to be gone. For a visitor who asked for less motion they never begin, and until
            // they do a spark has no light.
            float begin = 0.64 + 0.22 * dice.y, s = max(awake - begin, 0.0) * 5.0 * (1.0 - still);
            float life = min(mix(0.5, 1.45, dice.x), (1.0 - begin) * 5.0);
            vec3 r = hash31(dice.z * 517.0 + dice.w * 91.0);
            spot = sparkAt(s, r);
            before = sparkAt(max(s - SHUTTER, 0.0), r);
            float k = s / life;
            light = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.78, 0.46), 1.0 - smoothstep(0.0, 0.8, k)) * 1.7;
            light *= smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.55, 1.0, k));
            size = vec2(mix(0.0040, 0.0085, dice.z));
          } else if (kind < 3.5) {
            float t = time * 0.33 + dice.x * 40.0;
            spot += vec3(sin(t * 1.3) + 0.5 * sin(t * 2.9 + 1.0), 0.6 * sin(t * 1.7 + 2.0), cos(t * 1.1) * 0.7) * 0.24;
            before = spot;
            float pulse = 0.5 + 0.5 * sin(time * mix(1.1, 1.7, dice.y) + dice.z * 6.28);
            light = vec3(0.62, 1.0, 0.16) * smoothstep(0.35, 1.0, pulse) * 1.1 * (1.0 - smoothstep(0.08, 0.5, awake));
            size = vec2(0.0085);
          } else if (kind < 4.5) {
            size = vec2(0.34, 1.0);
            spot.y += 1.0;
            before = spot;
            // Lit by its own fire from below, by the Moon, and by the gate.
            light = vec3(0.115, 0.150, 0.235) * (0.35 + 0.65 * min(fire * 1.4, 1.0)) + vec3(0.30, 0.19, 0.10) * open;
          } else {
            size = vec2(dice.x * 0.5);
            light = vec3(1.0, 0.40, 0.085) * mix(min(flames, 1.15) * 0.30 + 0.05 * fire, 0.5, dice.y) * ownGlow;
            before = spot;
          }

          vec4 seen = modelViewMatrix * vec4(spot, 1.0);
          float far = max(-seen.z, 0.05);
          vec2 side = vec2(1.0, 0.0);
          if (kind < 2.5) {
            // Never thinner than a pixel, or it would blink as it moves. What moves fast is drawn out, as on a
            // photograph.
            float wide = max(size.x, far * 0.00125 / projectionMatrix[1][1] * 2.1);
            light *= mix(size.x / wide, 1.0, 0.45);
            vec2 moved = seen.xy - (modelViewMatrix * vec4(before, 1.0)).xy;
            float long_ = length(moved);
            side = long_ > 1e-5 ? moved / long_ : side;
            size = vec2(wide * 2.0 + long_ * 0.5, wide * 2.0);
          } else if (kind < 3.5) {
            size *= 7.0;
          } else if (kind > 4.5) {
            seen.xyz *= 1.0 - 0.35 / max(length(seen.xyz), 0.7);
          }
          bool none = dot(light, vec3(1.0)) < 0.003;
          vec2 off = position.xy * size;
          if (kind > 3.5 && kind < 4.5) {
            // The smoke stands upright and only turns toward the eye.
            vec3 up = (viewMatrix * modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
            vec3 across = normalize(cross(up, -seen.xyz));
            seen.xyz += across * off.x + up * off.y;
          } else seen.xy += side * off.x + vec2(-side.y, side.x) * off.y;
          gl_Position = none ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D noise;
        uniform float time, ownGlow;
        varying vec2 at;
        varying vec3 light;
        flat varying float kind, seed, hides;
        void main() {
          float r = dot(at, at), cover = 0.0;
          bool smoke = kind > 3.5 && kind < 4.5;
          if (r > 1.0 && !smoke) discard;
          vec3 sum;
          // What glows by itself has a hot middle. Dust has none: before the bright gate it would look like a ring.
          bool dust = kind > 0.5 && kind < 1.5;
          if (kind < 2.5) {
            float body = 1.0 - smoothstep(0.0, 1.0, r);
            sum = light * body * (dust ? 1.1 : 1.0 + exp(-r * 9.0));
            cover = body * hides;
          } else if (kind < 3.5) {
            float glow = 1.3 * exp(-r * 70.0) + 0.16 * exp(-r * 7.0) * (0.4 + 0.6 * ownGlow);
            sum = light * glow * (1.0 - smoothstep(0.6, 1.0, r));
          } else if (smoke) {
            // A thin sheet of smoke, straight at first. Waves climb with it and grow, and it turns as it goes: one sees
            // most of it along its two edges, and where they cross one looks along the sheet.
            float h = at.y * 0.5 + 0.5, s = h * 6.0 - time * 1.5 + seed * 9.0;
            float one = 0.44 * sin(s) + 0.17 * sin(s * 2.3 + 1.0);
            float two = 0.36 * sin(s + 1.0) + 0.20 * sin(s * 2.3 + 2.6);
            float low = min(one, two) * h, high = max(one, two) * h, w = mix(0.035, 0.17, h);
            vec2 off = (at.xx - vec2(low, high)) / w;
            float body = 0.62 * (exp(-off.x * off.x) + exp(-off.y * off.y))
              + 0.38 * smoothstep(low - w, low + w, at.x) * (1.0 - smoothstep(high - w, high + w, at.x));
            float cloudy = texture2D(noise, vec2(seed + at.x * 0.10, h * 0.7 - time * 0.175)).g;
            body *= 0.35 + 1.1 * smoothstep(0.25, 0.75, cloudy);
            cover = body * smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.35, 1.0, h));
            cover *= (1.0 - smoothstep(0.75, 1.0, abs(at.x))) * 0.30;
            sum = light * cover;
          } else {
            sum = light * (0.16 * exp(-r * 18.0) + 0.26 * exp(-r * 4.2)) * (1.0 - smoothstep(0.5, 1.0, r));
          }
          gl_FragColor = vec4(sum, cover);
          ${MIX}
        }`
    })
    return [geometry, material]
  }, [small])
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
      renderOrder={beforeAvatar}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
