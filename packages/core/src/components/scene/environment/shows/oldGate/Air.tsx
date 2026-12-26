import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, type Mesh, Vector2 } from 'three'
import { director } from '../../../../../services/stage'
import { levelOf, sceneTime } from '../../levels'
import { behindAvatar, beforeAvatar, noisePicture, showMaterial, untouched } from '../shaderKit'
import { flames } from './flames'
import { MIX } from './glow'
import { bowls, gate, moon, standing, step, yard } from './measures'
import { TIMELINE } from './timeline'

/** Rings of mist round the courtyard, metres from its middle, and the sheets that lie low over the flagstones. */
const rings = { near: [6.4, 8.4, 11], tall: 1.25 }
const sheets = { heights: [0.09, 0.2], radius: 6 }

const vec = (v: readonly number[]) => `vec${v.length}(${v.map((n) => n.toFixed(3)).join(', ')})`

/**
 * Mist close to the ground. Out on the meadow it stands in upright rings, one behind the other, so it has depth and
 * looks right to whoever stands in the middle. Between the stones it lies in two thin sheets. Moon, fires and gate
 * colour it.
 */
export function Mist({ small = false }: { small?: boolean }) {
  const [geometry, material] = useMemo(() => {
    const [places, kinds, index] = [[], [], []] as number[][]
    const around = 48
    const strip = (at: (turn: number) => readonly number[][], kind: number) => {
      const first = places.length / 3
      for (let i = 0; i <= around; i++) {
        const [a, b] = at((i / around) * Math.PI * 2)
        places.push(...a, ...b)
        kinds.push(kind, 0, kind, 1)
        if (i < around) index.push(...[0, 2, 1, 1, 2, 3].map((n) => first + i * 2 + n))
      }
    }
    // The farthest first, so that they lie over each other as they stand.
    for (const r of [...rings.near].reverse().slice(small ? 1 : 0))
      strip((t) => [0, rings.tall].map((y) => [Math.sin(t) * r, y - 0.05, -Math.cos(t) * r]), 0)
    for (const y of sheets.heights.slice(small ? 1 : 0))
      strip((t) => [0.02, sheets.radius].map((r) => [Math.sin(t) * r, y, -1 - Math.cos(t) * r]), 1)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(places), 3))
    geometry.setAttribute('kind', new BufferAttribute(new Float32Array(kinds), 2))
    geometry.setIndex(index)
    geometry.computeBoundingSphere()
    const right = (moon.right * Math.PI) / 180
    const material = showMaterial({
      side: DoubleSide,
      uniforms: {
        time: sceneTime,
        flames,
        level: levelOf('gate'),
        noise: noisePicture(),
        host: { value: new Vector2() }
      },
      vertexShader: /* glsl */ `
        attribute vec2 kind;
        uniform float level;
        varying vec3 spot, eye;
        varying vec2 which;
        flat varying float open;
        ${TIMELINE}
        void main() {
          spot = position;
          which = kind;
          open = openAt(awakeAt(level));
          eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D noise;
        uniform float time, flames;
        uniform vec2 host;
        varying vec3 spot, eye;
        varying vec2 which;
        flat varying float open;
        const vec2 GATE = ${vec([0, gate.z])}, STEP = ${vec([step.wide, step.deep])};
        const vec2 FROM = ${vec(yard.from)}, TO = ${vec(yard.to)};
        const int STONES = ${standing.length};
        const vec3 STANDING[STONES] = vec3[](${standing.map(vec).join(', ')});
        void main() {
          float cover;
          if (which.x < 0.5) {
            // The noise goes a whole number of times round each ring, or it would not meet itself behind the visitor.
            float r = length(spot.xz), turn = atan(spot.x, -spot.z) / 6.2831853 * floor(r * 0.3456 + 0.5);
            vec2 at = vec2(turn + time * 0.0045 + r * 0.31, spot.y * 0.21 + r * 0.17);
            float a = texture2D(noise, at).r, b = texture2D(noise, at * vec2(3.0, 2.1) - vec2(time * 0.006, 0.0)).g;
            // It ends on the ground, which rises outside the paving. Ending on a flat floor, it would be cut off there
            // in a straight line.
            vec2 outside = max(max(FROM - spot.xz, spot.xz - TO), 0.0);
            float off = max(outside.x, outside.y), ground = 0.05 * smoothstep(0.0, 0.8, off) + 0.022 * off;
            float top = 0.30 + 0.85 * a;
            cover = (1.0 - smoothstep(top * 0.15, top, spot.y)) * smoothstep(-0.02, 0.22, spot.y - ground);
            cover *= (0.35 + 0.75 * b) * 0.36;
          } else {
            vec2 at = spot.xz * 0.085 + vec2(time * 0.0065, time * 0.002) + spot.y * 2.1;
            float a = texture2D(noise, at).b, b = texture2D(noise, at * 2.6 - vec2(time * 0.008, 0.0)).a;
            cover = smoothstep(0.46, 0.94, a * 0.68 + b * 0.36) * 0.30;
            // None in the middle of the yard, and it ends softly between the stones outside.
            cover *= smoothstep(0.4, 1.9, length(spot.xz)) * (1.0 - smoothstep(0.72, 1.0, which.y));
            // A sheet has no thickness, so where it meets a stone or a leg it would end in a straight line. It thins
            // out before each of them, and makes way for the companion.
            cover *= smoothstep(0.3, 0.9, distance(spot.xz, host));
            float room = length(max(abs(spot.xz - GATE) - STEP, 0.0));
            for (int i = 0; i < STONES; i++) room = min(room, length(spot.xz - STANDING[i].xy) - STANDING[i].z);
            cover *= smoothstep(0.0, 0.36, room);
            // Seen from above a thin sheet is thinner still.
            cover *= 1.0 - smoothstep(0.12, 0.75, abs(normalize(spot - eye).y));
          }
          if (cover < 0.0005) discard;
          // The Moon stands behind it, and mist is brightest toward a light.
          const vec2 MOON = vec2(${Math.sin(right).toFixed(4)}, ${(-Math.cos(right)).toFixed(4)});
          float toMoon = max(dot(normalize(spot.xz - eye.xz), MOON), 0.0);
          vec3 light = vec3(0.050, 0.086, 0.175) * (0.75 + 1.1 * toMoon * toMoon * toMoon);
          for (int i = 0; i < 2; i++) {
            float x = i == 0 ? ${bowls[0][0].toFixed(2)} : ${bowls[1][0].toFixed(2)};
            vec2 off = spot.xz - vec2(x, ${bowls[0][1].toFixed(2)});
            light += vec3(1.0, 0.48, 0.10) * flames * 0.62 / (0.9 + dot(off, off) * 2.0);
          }
          // Out of the gate comes a lane of afternoon, a little to the right.
          float out_ = spot.z - (${gate.z.toFixed(2)});
          float beside = (spot.x - out_ * 0.30) / (1.15 + 0.12 * out_);
          float lane = out_ > 0.0 ? exp(-beside * beside - out_ * 0.26) : 0.0;
          light += vec3(1.0, 0.66, 0.36) * open * lane * 0.75;
          gl_FragColor = vec4(light * cover, cover);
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
  useFrame(() => {
    material.uniforms.host.value.set(director.position.x, director.position.z)
  })
  // Before the opening, or the mist of the meadow would lie over the other world. And before the flames: they have no
  // depth of their own, and most of the mist lies behind them.
  return <mesh geometry={geometry} material={material} renderOrder={behindAvatar - 1.5} raycast={untouched} />
}

/** The way the light of the other world comes: from its sun, behind the gate on the left, down to the right. */
const beam = [0.366, -0.438, 0.821] as const
/** From the front of the stones, this many metres along the beam. */
const [start, long] = [-3.84, 5]

/**
 * Light that stands in the air before the open gate. It has the outline of the opening, drawn out along the beam. How
 * much of it a ray goes through can be worked out without steps: seen along the beam, the ray is a line across that
 * outline.
 */
export function Beam() {
  const mesh = useRef<Mesh>(null)
  const level = levelOf('gate')
  const [geometry, material] = useMemo(() => {
    const { half, sides, foot } = gate
    const outline = [
      [-half, foot],
      [half, foot],
      ...Array.from({ length: 13 }, (_, i) => {
        const a = (i / 12) * Math.PI
        return [half * Math.cos(a), foot + sides + half * Math.sin(a)]
      })
    ]
    const n = outline.length
    const places = [0, long].flatMap((s) =>
      outline.flatMap(([x, y]) => [x + beam[0] * s, y + beam[1] * s, start + beam[2] * s])
    )
    const index = outline.flatMap((_, i) => {
      const next = (i + 1) % n
      return [i, next, n + next, i, n + next, n + i]
    })
    for (let i = 1; i < n - 1; i++) index.push(0, i + 1, i, n, n + i, n + i + 1)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(places), 3))
    geometry.setIndex(index)
    geometry.computeBoundingSphere()
    const shape = /* glsl */ `
      const vec3 BEAM = vec3(${beam.map((v) => v.toFixed(4)).join(', ')});
      const float HALF = ${half.toFixed(3)}, SIDES = ${sides.toFixed(3)}, FOOT = ${foot.toFixed(3)};
      const float START = ${start.toFixed(3)}, LONG = ${long.toFixed(2)};
    `
    const material = showMaterial({
      side: FrontSide,
      uniforms: { time: sceneTime, level, noise: noisePicture() },
      vertexShader: /* glsl */ `
        uniform float level;
        varying vec3 spot, eye;
        flat varying float strong;
        ${TIMELINE}
        ${shape}
        void main() {
          spot = position;
          eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
          // Only the front of the beam is drawn, and an eye in it sees none. So it fades before the eye is there: by
          // how far that is from the outline, and from the two ends.
          float s = clamp((eye.z - START) / BEAM.z, 0.0, LONG);
          vec2 q = eye.xy - BEAM.xy * s - vec2(0.0, FOOT);
          float beside = q.y > SIDES ? length(q - vec2(0.0, SIDES)) - HALF : max(abs(q.x) - HALF, -q.y);
          float away = length(vec2(max(beside, 0.0), eye.z - START - BEAM.z * s));
          float open = openAt(awakeAt(level));
          strong = open * open * 0.36 * smoothstep(0.2, 0.6, away);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D noise;
        uniform float time;
        varying vec3 spot, eye;
        flat varying float strong;
        ${shape}
        void main() {
          vec3 way = normalize(spot - eye);
          // Seen along the beam: where this place would be in the opening, and which way the ray goes there.
          vec2 slope = BEAM.xy / BEAM.z;
          vec2 q = spot.xy - slope * (spot.z - START) - vec2(0.0, FOOT), dq = way.xy - slope * way.z;
          // It leaves by a side, by the threshold, by the round top, by the ground or by the stones.
          float out_ = 1e3;
          if (abs(dq.x) > 1e-5) out_ = min(out_, (sign(dq.x) * HALF - q.x) / dq.x);
          if (dq.y < -1e-5) out_ = min(out_, -q.y / dq.y);
          vec2 up = q - vec2(0.0, SIDES);
          float a = dot(dq, dq), b = dot(up, dq), c = dot(up, up) - HALF * HALF;
          float d = b * b - a * c;
          if (d > 0.0) {
            float top = (-b + sqrt(d)) / max(a, 1e-6);
            if (up.y + dq.y * top > 0.0) out_ = min(out_, top);
          }
          if (way.y < 0.0) out_ = min(out_, max(spot.y, 0.0) / -way.y);
          float stones = way.z < 0.0 ? (START - spot.z) / way.z : 1e3;
          // Or it ends at a fire bowl. What shines behind that is not to be seen, and would lie over it like a veil.
          for (int i = 0; i < 2; i++) {
            vec3 bowl = vec3(i == 0 ? ${bowls[0][0].toFixed(2)} : ${bowls[1][0].toFixed(2)}, 0.93, ${bowls[0][1].toFixed(2)}) - spot;
            float near = dot(bowl, way);
            float beside = length(bowl - way * near);
            if (near > 0.0) out_ = min(out_, max(near - 0.2, 0.0) + 9.0 * smoothstep(0.29, 0.40, beside));
          }
          // Whoever looks through the gate wants to see what is behind it, and not the air before it.
          float into = smoothstep(-0.12, 0.10, out_ - stones);
          if (into >= 1.0) discard;
          out_ = max(min(out_, stones), 0.0);
          vec3 middle = spot + way * out_ * 0.5;
          float along = (middle.z - START) / (BEAM.z * LONG);
          // A beam has no edge: toward the outline of the opening it thins out.
          vec2 m = q + dq * out_ * 0.5;
          float inside = HALF - (m.y > SIDES ? length(m - vec2(0.0, SIDES)) : abs(m.x));
          float light = (1.0 - exp(-out_ * 0.55)) * pow(clamp(1.0 - along, 0.0, 1.0), 1.5);
          light *= smoothstep(0.0, 0.75, inside);
          light *= (1.0 - into) * smoothstep(-0.02, 0.10, along);
          light *= strong;
          if (light < 0.0001) discard;
          // Shafts: they stay where they are in the opening, all along the beam.
          float shafts = textureLod(noise, m * vec2(0.30, 0.17) + vec2(time * 0.006, 0.2), 0.0).r * 0.7
            + textureLod(noise, m * vec2(0.85, 0.40) - vec2(time * 0.011, 0.0), 0.0).g * 0.5;
          gl_FragColor = vec4(vec3(1.0, 0.70, 0.40) * light * smoothstep(0.34, 0.86, shafts), 0.0);
          ${MIX}
        }`
    })
    return [geometry, material]
  }, [level])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  useFrame(() => {
    if (mesh.current) mesh.current.visible = level.value > 0.5
  })
  return <mesh ref={mesh} geometry={geometry} material={material} renderOrder={beforeAvatar} raycast={untouched} />
}
