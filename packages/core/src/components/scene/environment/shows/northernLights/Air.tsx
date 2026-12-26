import { useEffect, useMemo } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  PlaneGeometry,
  Vector3
} from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { beforeAvatar, FINISH, pointSize, showMaterial, untouched } from '../shaderKit'
import { iceOrder } from './Ice'
import type { Lake } from './lake'
import { chimney, flames, hut, iceLevel, porch, wayDown, windows } from './place'

/** A card in the air: where, what it is, how wide and tall, how strong. */
type Card = readonly [at: readonly [number, number, number], kind: number, wide: number, tall: number, strength: number]

/** What a card can be. All of them are one thing to draw. */
const [smoke, mist, halo] = [0, 1, 2]

/**
 * Mist on the ice, the smoke of two chimneys, and the glow round everything that burns. A computer has some of that
 * glow from its brightest dots already, so it gets less here.
 */
const cards = (small: boolean): Card[] => {
  const some = small ? 1 : 0.62
  return [
    [[0, iceLevel, -43], mist, 56, 2.6, 1],
    ...(small ? [] : ([[[0, iceLevel, -31], mist, 62, 1.7, 0.9]] as Card[])),
    [[0, iceLevel, -20], mist, 60, 1.05, 0.8],
    [chimney, smoke, 34, 5.6, 1],
    [hut.pipe, smoke, 15, 2.5, 0.45],
    ...flames.map((at): Card => [at, halo, 0.95, 0.95, 0.42 * some]),
    ...windows.map((at): Card => [at, halo, 5.6, 5.6, 0.36 * some]),
    [porch, halo, 4.2, 4.2, 0.62 * some],
    ...wayDown.map((at): Card => [at, halo, 1.9, 1.9, 0.4 * some]),
    [hut.window, halo, 2.4, 2.4, 0.4 * some],
    [hut.lamp, halo, 2.1, 2.1, 0.6 * some]
  ]
}

function Cards({ lake, small }: { lake: Lake; small: boolean }) {
  const [geometry, material] = useMemo(() => {
    const all = cards(small)
    const plane = new PlaneGeometry(1, 1)
    const geometry = new InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.instanceCount = all.length
    const numbers = (pick: (card: Card) => number[], size: number) =>
      new InstancedBufferAttribute(new Float32Array(all.flatMap(pick)), size)
    geometry.setAttribute(
      'card',
      numbers(([at, kind]) => [...at, kind], 4)
    )
    geometry.setAttribute(
      'measure',
      numbers(([, , wide, tall, strength]) => [wide, tall, strength], 3)
    )
    const material = showMaterial({
      uniforms: { ...lake.uniforms },
      defines: { LOOKS: 1 },
      vertexShader: /* glsl */ `
        attribute vec4 card;
        attribute vec3 measure;
        varying vec4 at;
        flat varying vec2 what;
        void main() {
          vec2 corner = position.xy + vec2(0.0, 0.5);
          what = vec2(card.w, measure.z);
          if (card.w > 1.5) {
            // It faces the eye, a little before its lamp, and is gone for whoever stands in it.
            vec4 seen = viewMatrix * vec4(card.xyz, 1.0);
            float away = length(seen.xyz), there = smoothstep(0.6, 1.5, away);
            what.y *= there;
            at = vec4(position.xy * 2.0, 0.0, 0.0);
            seen.xyz *= 1.0 - 0.12 / max(away, 0.3);
            gl_Position = projectionMatrix * (seen + vec4(position.xy * measure.x * step(0.01, there), 0.0, 0.0));
            return;
          }
          // These stand upright. Smoke turns to the eye.
          vec2 to = card.xz - cameraPosition.xz;
          vec2 side = card.w > 0.5 ? vec2(1.0, 0.0) : normalize(vec2(-to.y, to.x) + 1e-5);
          vec3 off = vec3(side.x * position.x * measure.x, corner.y * measure.y, side.y * position.x * measure.x);
          at = vec4(position.x, corner.y, position.x * measure.x, corner.y * measure.y);
          if (card.w > 0.5) at.z += card.z * 1.7;
          gl_Position = projectionMatrix * viewMatrix * vec4(card.xyz + off, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 at;
        flat varying vec2 what;
        ${lake.glsl}
        void main() {
          vec4 light;
          if (what.x > 1.5) {
            // A small bright heart, a glow, and a wide veil that ends softly at the rim.
            float r = dot(at.xy, at.xy);
            float glow = 0.60 * exp(-r * 130.0) + 0.27 * exp(-r * 20.0) + 0.13 * exp(-r * 4.5);
            light = vec4(vec3(1.0, 0.40, 0.095) * glow * (1.0 - smoothstep(0.55, 1.0, r)) * what.y, 0.0);
          } else {
            vec3 air = vec3(0.020, 0.044, 0.086) + vec3(0.012, 0.115, 0.062) * auroraLevel;
            float thick, up = clamp(at.y, 0.0, 1.0);
            if (what.x > 0.5) {
              float slow = time * 0.012 * (1.0 + 0.6 * what.y);
              float a = texture2D(noises, vec2(at.z * 0.021 + slow, at.w * 0.10 - slow * 0.3)).r;
              float b = texture2D(noises, vec2(at.z * 0.075 - slow * 0.8, at.w * 0.31 + slow * 0.5)).g;
              float high = up / (0.25 + 0.95 * a);
              thick = exp(-high * high * 2.6) * (0.30 + 0.70 * b) * 0.42;
              thick *= (1.0 - smoothstep(0.34, 0.5, abs(at.x))) * (1.0 - smoothstep(0.7, 1.0, up));
            } else {
              // On a still and very cold night it rises only a little, and then lies flat and drifts away to the left.
              vec2 q = vec2(-at.z, at.w) / what.y;
              float lies = 3.0 + 0.45 * sin(q.x * 0.30 - time * 0.05) + 0.03 * q.x, bend = exp(-max(q.x, -1.0) / 1.25);
              float off = (q.y - lies * (1.0 - bend)) / length(vec2(lies / 1.25 * bend, 1.0));
              float gone = max(q.x + min(q.y, lies), 0.0);
              vec2 flow = vec2(gone * 0.055 - time * 0.011, off * 0.16);
              float a = texture2D(noises, flow + what.y).b;
              float b = texture2D(noises, flow * vec2(3.1, 2.6) - vec2(time * 0.006, 0.0)).r;
              float wide = (0.15 + 0.062 * gone) * (0.6 + 0.8 * a), puff = a * 0.55 + b * 0.45;
              off += (b - 0.5) * wide * 0.8;
              thick = 0.5 * exp(-off * off / (wide * wide)) * smoothstep(0.12, 0.72, puff + 0.4 * exp(-gone * 0.5));
              thick *= smoothstep(0.0, 0.12, q.y) * (1.0 - smoothstep(2.0, 17.0, gone)) * smoothstep(-1.0, -0.5, q.x);
              // Greyer than the night, and warm where it leaves the chimney.
              air = mix(air, vec3(dot(air, vec3(0.3, 0.55, 0.15))), 0.45) * (1.35 + 0.8 * puff);
              air += vec3(0.085, 0.040, 0.014) * exp(-gone * 1.1);
            }
            light = vec4(air * thick, thick);
          }
          gl_FragColor = light;
          ${FINISH}
        }`
    })
    return [geometry, material] as const
  }, [lake, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  // After the ice and what is mirrored in it.
  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={iceOrder + 6}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}

/** The air that snow falls through: its first corner and its size. What leaves it comes in at the other side. */
const box = { from: new Vector3(-7, iceLevel - 0.1, -10), size: new Vector3(14, 5, 14.5) }

/** Single crystals of snow, that take forever to come down. They are there where a lantern shines on them. */
function Snow({ lake, small }: { lake: Lake; small: boolean }) {
  const [geometry, material, measure] = useMemo(() => {
    const { tall, measure } = pointSize()
    const random = seededRandom(31)
    const count = small ? 520 : 1700
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from({ length: count * 3 }, random), 3))
    geometry.setAttribute('own', new BufferAttribute(Float32Array.from({ length: count * 4 }, random), 4))
    const material = showMaterial({
      uniforms: {
        ...lake.uniforms,
        tall,
        boxFrom: { value: box.from },
        boxSize: { value: box.size },
        flames: { value: flames.slice(0, 8).map((at) => new Vector3(...at)) }
      },
      defines: { LOOKS: 1 },
      vertexShader: /* glsl */ `
        attribute vec4 own;
        uniform float tall;
        uniform vec3 boxFrom, boxSize, flames[8];
        varying vec3 glow;
        varying float soft;
        ${lake.glsl}
        void main() {
          vec3 fall = vec3(0.035, -0.055 - 0.07 * own.x, 0.02) * time;
          vec3 sway = vec3(sin(time * 0.31 + own.y * 40.0), 0.0, cos(time * 0.27 + own.z * 40.0)) * 0.16 * own.w;
          vec3 share = fract(position + (fall + sway) / boxSize);
          vec3 place = boxFrom + share * boxSize;
          vec3 light = vec3(0.10, 0.15, 0.25) + vec3(0.03, 0.34, 0.17) * auroraLevel;
          vec3 near = place - vec3(1.9, 0.4, -3.7);
          light += vec3(0.20, 0.50, 0.66) * crystalLevel * exp(-dot(near, near) * 0.5);
          for (int i = 0; i < 8; i++) {
            vec3 off = place - flames[i] - vec3(0.0, 0.1, 0.0);
            light += vec3(1.0, 0.50, 0.17) * 0.34 / (dot(off, off) + 0.05);
          }
          // It turns as it falls, and flashes when one of its faces is right. That takes it a second or two.
          float turn = max(0.5 + 0.5 * sin(time * (0.7 + 0.9 * own.z) + own.y * 90.0), 0.0);
          light *= 0.35 + 1.9 * pow(turn, 7.0);
          vec4 seen = viewMatrix * vec4(place, 1.0);
          float away = -seen.z, size = 0.0055 + 0.0075 * own.w * own.w;
          // How much of the picture's height it takes, and how many dots that is.
          float part = size * projectionMatrix[1][1] * 0.5 / max(away, 0.1), dots = part * tall;
          vec3 inside = smoothstep(vec3(0.0), vec3(0.06), share) * (1.0 - smoothstep(vec3(0.94), vec3(1.0), share));
          light *= inside.x * inside.y * inside.z * smoothstep(0.35, 1.1, away) * min(1.0, dots * dots / 3.2);
          // One close to the eye is out of focus: its light is spread out, and it is hardly there.
          glow = min(light, vec3(1.6)) * min(1.0, 4.0e-5 / (part * part));
          soft = smoothstep(0.004, 0.009, part);
          gl_PointSize = max(dots, 1.8) * 1.25;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 glow;
        varying float soft;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = dot(p, p);
          float flake = mix(max(exp(-r * 3.0) - 0.05, 0.0), (1.0 - smoothstep(0.0, 1.0, r)) * 0.24, soft);
          gl_FragColor = vec4(glow * flake, 0.0);
          ${FINISH}
        }`
    })
    return [geometry, material, measure] as const
  }, [lake, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  return (
    <points
      geometry={geometry}
      material={material}
      renderOrder={beforeAvatar}
      frustumCulled={false}
      raycast={untouched}
      onBeforeRender={measure}
    />
  )
}

/** What is between the visitor and the mountains. */
export function Air({ lake, small = false }: { lake: Lake; small?: boolean }) {
  return (
    <>
      <Cards lake={lake} small={small} />
      <Snow lake={lake} small={small} />
    </>
  )
}
