import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Vector3, type IUniform } from 'three'
import { director } from '../../../../../services/stage'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { sceneTime } from '../../levels'
import { behindAvatar, noisePicture, noiseVolume, showMaterial, untouched } from '../shaderKit'
import { EYE, LIGHT } from './lightKit'
import { PLUME, type Reach } from './plume'
import { firstFountain, firstStill, hanging, lamps, turning, type Rig } from './rig'

/** How wide a beam is where it leaves its lamp, metres, and how much wider it gets with each metre. */
const shapes = {
  narrow: [0.062, 0.034],
  /** One of the many rays of a lamp with a pattern before its glass. */
  ray: [0.03, 0.013],
  still: [0.085, 0.13],
  fountain: [0.05, 0.13]
} as const

/** The two hanging lamps whose light is cut into rays, and how far those spread, as a share of the way. */
const patterned = [1, 4]
const spread = 0.13

interface Ray {
  lamp: number
  /** Of a pattern: which one of its rays, as the turn round the middle one. */
  turn: number
  spread: number
  shape: readonly [number, number]
  /** How bright it is, against the others. */
  share: number
  /** How far it goes, metres. */
  reach: number
}

/** All beams. A phone has fewer rays, and what is faint anyway ends earlier: each point it draws costs it more. */
function beamsFor(small?: boolean): Ray[] {
  const all: Ray[] = []
  const rays = small ? 5 : 7
  for (let lamp = 0; lamp < lamps; lamp++) {
    const one = { lamp, turn: 0, spread: 0 }
    if (patterned.includes(lamp))
      for (let k = 0; k < rays; k++)
        all.push({
          lamp,
          turn: k ? ((k - 1) * Math.PI * 2) / (rays - 1) : 0,
          spread: k ? spread : 0,
          shape: shapes.ray,
          share: 0.62,
          reach: small ? 4.6 : 9
        })
    else if (lamp < hanging.length) all.push({ ...one, shape: shapes.narrow, share: 1, reach: small ? 4.6 : 9 })
    else if (lamp < turning.length) all.push({ ...one, shape: shapes.narrow, share: 0.75, reach: 7.5 })
    else if (lamp < firstFountain) all.push({ ...one, shape: shapes.still, share: 1.3, reach: small ? 3.2 : 5 })
    else all.push({ ...one, shape: shapes.fountain, share: 0.5, reach: small ? 1.9 : 2.9 })
  }
  return all
}

/**
 * How bright a beam is at a place `s` metres down its way, `t` metres from the eye and `y` metres above the boards.
 * `same` is how much one looks along it.
 */
const BEAM = /* glsl */ `
float beamAt(float s, float t, float same, float y) {
  float wide = form.x + form.y * max(s, 0.0);
  // As much light passes everywhere along a beam, so a wider place is less bright.
  float bright = form.x / wide / sqrt(max(1.0 - same * same, 0.02)) * 0.55;
  bright *= smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(form.z * 0.3, form.z, s));
  // It ends in its pool on the boards. And right before the eye it is thin, or the strip would show its edge.
  bright *= smoothstep(0.0, 1.5 * wide, y) * smoothstep(0.2, 1.4, t);
  // Haze throws most of the light on in the way it goes.
  float ahead = max(-same, 0.0);
  return bright * (0.8 + 1.4 * ahead * ahead * ahead);
}
`

/** What an instance is: a beam, the glow round a glass, the pool where a beam lands, or a speck of the mirror ball. */
const [beam, glow, pool, speck] = [0, 1, 2, 3]

function rowsFor(small?: boolean): number[][] {
  const random = seededRandom(77)
  const all = beamsFor(small)
  return [
    ...all.map(({ lamp, turn, spread, shape, share, reach }) => [lamp, turn, spread, reach, ...shape, share, beam]),
    ...Array.from({ length: lamps }, (_, lamp) => {
      const size = lamp >= firstFountain ? 0.95 : lamp >= firstStill ? 0.42 : 0.62
      const share = lamp >= firstFountain ? 0.8 : lamp >= firstStill ? 0.55 : 1
      return [lamp, 0, 0, 0, small ? size * 0.45 : size, 0, share, glow]
    }),
    ...all
      .filter(({ lamp }) => lamp < hanging.length)
      .map(({ lamp, turn, spread, shape, share }) => [lamp, turn, spread, 9, ...shape, share, pool]),
    // Rows of facets round the ball. Those that look up into the hall are left out.
    ...Array.from({ length: small ? 130 : 240 }, (_, k) => {
      const [up, round] = [1 - 1.75 * ((k + random()) / (small ? 130 : 240)), k * 2.39996 + random() * 0.5]
      return [k % 2 ? 2 : 3, up, round, random(), 0.02 + 0.017 * random(), 0, 0.3 + 0.7 * random(), speck]
    })
  ]
}

/**
 * The light one sees in the air and where it lands: every beam of every lamp, the glow round its glass, its pool on the
 * boards, and the specks of the mirror ball. All of it is one thing to draw.
 *
 * A beam is a flat strip along its middle line that faces the eye. How much lit air there is behind a point of it is
 * worked out from the ray that looks through it, so it is a cone from everywhere, for each eye of a headset too, and
 * needs no steps. On a phone that is done for the corners of the strip, and in between it is taken as even.
 */
export function Air({
  small,
  rig,
  reach,
  show,
  smoke
}: {
  small?: boolean
  rig: Rig
  reach: Reach
  show: IUniform<number>
  smoke: IUniform<number>
}) {
  const host = useMemo<IUniform<Vector3>>(() => ({ value: new Vector3() }), [])
  const [geometry, material] = useMemo(() => {
    const geometry = new InstancedBufferGeometry()
    const points: number[] = []
    const index: number[] = []
    // A beam is a strip of some pieces, because the smoke covers a part of it and not the rest.
    const pieces = small ? 9 : 14
    for (let k = 0; k <= pieces; k++) {
      points.push(-1, k / pieces, 0, 1, k / pieces, 0)
      if (k < pieces) index.push(...[0, 3, 1, 0, 2, 3].map((i) => i + k * 2))
    }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
    geometry.setIndex(index)
    const rows = rowsFor(small)
    geometry.setAttribute(
      'way',
      new InstancedBufferAttribute(new Float32Array(rows.flatMap((row) => row.slice(0, 4))), 4)
    )
    geometry.setAttribute(
      'shape',
      new InstancedBufferAttribute(new Float32Array(rows.flatMap((row) => row.slice(4))), 4)
    )
    geometry.instanceCount = rows.length
    // What the corners hand on. On a phone nearly all is worked out there, so it is less, and nothing in it is the same
    // for a whole piece: chips treat such a value differently, and would have to change over for this layer and back.
    const handed = small
      ? 'varying vec3 light; varying vec2 disc, cloud;'
      : 'varying vec3 place, eye, start, along, light; varying vec4 form; varying vec2 disc; varying float open;'
    const material = showMaterial({
      uniforms: {
        from: rig.from,
        aim: rig.aim,
        tint: rig.tint,
        time: sceneTime,
        reach,
        show,
        smoke,
        host,
        haze: small ? noisePicture() : noiseVolume()
      },
      vertexShader: /* glsl */ `
        attribute vec4 way, shape;
        uniform vec3 from[${lamps}], aim[${lamps}], tint[${lamps}];
        uniform vec3 host;
        uniform float time, show;
        ${handed}
        ${small ? 'vec3 place, eye, start, along; vec4 form; float open;' : ''}
        ${EYE}
        ${PLUME}
        ${BEAM}

        const vec4 nowhere = vec4(2.0, 2.0, 2.0, 1.0);
        vec4 seen(vec3 p) { return projectionMatrix * modelViewMatrix * vec4(p, 1.0); }

        /** What is left of a beam that has gone through the smoke to a place. */
        float left(vec3 p) {
          if (reach.z < 0.01) return 1.0;
          float deep = 0.0;
          for (int i = 0; i < 6; i++) deep += max(smokeAt(mix(start, p, (float(i) + 0.5) / 6.0)), 0.0);
          return mix(1.0, exp(-deep * length(p - start) * 0.42), min(reach.z, 1.0));
        }

        /** A lit spot on a flat thing, twice as wide as it is bright: \`across\` and \`onward\` are its half sides. */
        void lie(vec3 middle, vec3 across, vec3 onward) {
          disc = vec2(position.x, position.y * 2.0 - 1.0);
          place = middle + across * disc.x + onward * disc.y;
          gl_Position = seen(place);
        }

        void put() {
          int lamp = int(way.x + 0.5), kind = int(shape.w + 0.5);
          eye = eyeInScene();
          start = from[lamp];
          along = aim[lamp];
          light = tint[lamp] * shape.z * ${small ? '0.62' : '1.3'};
          form = vec4(shape.xy, way.w, shape.w);
          disc = position.xy;
          place = start;
          open = 1.0;
          if (kind == ${speck}) {
            light = mix(tint[lamp], vec3(show * 0.9), 0.2) * shape.z;
            float round = way.z + time * 0.1;
            vec3 d = vec3(sqrt(1.0 - way.y * way.y) * vec2(sin(round), cos(round)), way.y).xzy;
            vec3 ball = vec3(0.0, 3.05, -3.6);
            // On the curtain, or on the boards.
            float back = d.z < -0.05 ? 1.98 / -d.z : 99.0, down = d.y < -0.05 ? 3.043 / -d.y : 99.0;
            float far = min(back, down);
            vec3 hit = ball + d * far;
            if (far > 6.5 || hit.y > 5.3 || hit.z > 4.0 || abs(hit.x) > 6.2 || show < 0.01) {
              gl_Position = nowhere;
              return;
            }
            float wide = shape.x + 0.007 * far;
            vec3 face = back < down ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
            vec3 onward = normalize(d - face * dot(d, face) + 1e-4);
            // They thin out toward the visitor, where they would only be spots.
            light *= (back < down ? 1.0 : 0.5 * (1.0 - smoothstep(-1.5, 1.2, hit.z))) * clearTo(hit, eye);
            lie(hit, cross(face, onward) * wide, onward * wide / max(abs(dot(d, face)), 0.4));
            return;
          }
          if (max(light.r, max(light.g, light.b)) < 0.002) { gl_Position = nowhere; return; }
          if (kind == ${glow}) {
            // It is brightest for whoever the lamp looks at.
            vec3 toEye = normalize(eye - start);
            light *= (0.3 + 1.1 * pow(max(dot(toEye, along), 0.0), 5.0)) * mix(clearTo(start, eye), 1.0, 0.25);
            disc.y = disc.y * 2.0 - 1.0;
            vec4 middle = modelViewMatrix * vec4(start + toEye * 0.05, 1.0);
            // Mirrored, so that it shows its front as the others do.
            middle.xy += vec2(-disc.x, disc.y) * shape.x;
            gl_Position = projectionMatrix * middle;
            return;
          }
          if (way.z > 0.0) {
            vec3 across = normalize(cross(along, vec3(0.0, 0.0, 1.0)));
            float turn = way.y + time * 0.35 * (lamp < 3 ? 1.0 : -1.0);
            along = normalize(along + way.z * (cos(turn) * across + sin(turn) * cross(along, across)));
          }
          if (kind == ${pool}) {
            // On the boards or on the riser.
            if (along.y > -0.12) { gl_Position = nowhere; return; }
            float s = (0.41 - start.y) / along.y;
            vec3 hit = start + along * s;
            if (hit.x < -0.1 || hit.x > 2.5 || hit.z < -4.95 || hit.z > -2.95) {
              s = (0.008 - start.y) / along.y;
              hit = start + along * s;
            }
            float wide = shape.x + shape.y * s;
            vec3 onward = normalize(vec3(along.x, 0.0, along.z) + vec3(0.0, 0.0, 1e-4));
            light *= left(hit) * -along.y * 0.013 / (wide * wide);
            lie(hit, cross(vec3(0.0, 1.0, 0.0), onward) * wide * 1.45, onward * wide * 1.45 / -along.y);
            return;
          }
          // To the boards, or as far as it reaches.
          float far = along.y < 0.0 ? min(way.w, -start.y / along.y + 0.4) : way.w;
          float s = position.y * far;
          float wide = shape.x + shape.y * s;
          place = start + along * s;
          // The smoke swallows some of it, and hides what is behind.
          open = left(place) * mix(clearTo(place, eye), 1.0, 0.08);
          // Nothing shall veil the one who lives here.
          vec2 beside = place.xz - host.xz;
          float before = smoothstep(-0.2, 0.2, dot(beside, normalize(eye.xz - host.xz + 1e-4)));
          float near = 1.0 - smoothstep(0.25, 0.75, length(beside));
          open *= 1.0 - 0.8 * before * near * (1.0 - smoothstep(1.9, 2.3, place.y));
          ${small ? 'open *= beamAt(s, length(place - eye), dot(normalize(place - eye), along), place.y);' : ''}
          // The same side for the whole line, since the eye and the line lie in one plane.
          place += normalize(cross(along, place - eye)) * position.x * wide;
          gl_Position = seen(place);
        }

        void main() {
          put();
          ${
            small
              ? `light *= open;
          // The wear of the boards for a pool, else the haze that drifts by.
          cloud = shape.w > 1.5
            ? place.xz * vec2(0.9, 0.3)
            : vec2(place.x + place.z * 0.6, place.y) * 0.3 + vec2(0.02, -0.035) * time;
          // What it is goes along in the same number.
          disc.x += 4.0 * shape.w;`
              : ''
          }
        }`,
      fragmentShader: small
        ? /* glsl */ `
        uniform sampler2D haze;
        uniform float smoke;
        ${handed}
        ${LIGHT}
        void main() {
          float kind = floor((disc.x + 2.0) / 4.0);
          vec2 at = vec2(disc.x - 4.0 * kind, disc.y);
          float r = dot(at, at), bright;
          vec4 thick = texture2D(haze, cloud);
          if (kind < 0.5) {
            float body = max(1.0 - at.x * at.x, 0.0);
            bright = body * sqrt(body) * mix(0.5, 1.75, thick.r) * (1.0 + 0.9 * smoke * thick.r);
          } else if (kind < 1.5) {
            bright = 1.6 * (1.0 - smoothstep(0.5, 1.0, r)) * dot(vec3(0.7, 0.24, 0.1), exp(-r * vec3(40.0, 7.0, 5.0)));
          } else if (kind < 2.5) {
            bright = (1.0 - smoothstep(0.38, 0.93, sqrt(r))) * (0.6 + 0.8 * thick.b);
          } else {
            bright = 1.0 - smoothstep(0.3, 1.0, r);
          }
          add(light * bright);
        }`
        : /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D haze;
        uniform float time, smoke;
        ${handed}
        ${LIGHT}
        ${BEAM}
        void main() {
          float r = dot(disc, disc);
          if (form.w > 2.5) {
            add(light * (1.0 - smoothstep(0.3, 1.0, r)));
            return;
          }
          if (form.w > 1.5) {
            // A round beam on a flat floor, sharp as a lamp with a lens throws it.
            vec3 off = place - start;
            float s = dot(off, along);
            float edge = length(off - along * s) / (form.x + form.y * s);
            float wood = texture(haze, vec3(place.xz * vec2(2.1, 0.7), 0.3)).b;
            add(light * (1.0 - smoothstep(0.55, 1.35, edge)) * (0.6 + 0.8 * wood));
            return;
          }
          if (form.w > 0.5) {
            float shine = dot(vec3(0.7, 0.24, 0.1), exp(-r * vec3(190.0, 26.0, 5.0)));
            add(light * shine * (1.0 - smoothstep(0.5, 1.0, r)) * 1.6);
            return;
          }
          vec3 look = normalize(place - eye);
          vec3 off = eye - start;
          float same = dot(look, along), e = dot(off, along), f = dot(off, look);
          float sine2 = max(1.0 - same * same, 0.02);
          // The points where the look and the middle of the beam are nearest to each other.
          float s = (e - same * f) / sine2;
          float t = (same * e - f) / sine2;
          vec3 at = eye + look * t;
          float wide = form.x + form.y * max(s, 0.0);
          float body = max(1.0 - dot(at - start - along * s, at - start - along * s) / (wide * wide), 0.0);
          vec3 drift = vec3(0.02, -0.035, 0.03) * time;
          float thick = texture(haze, at * 0.32 + drift).r * 0.65 + texture(haze, at * 1.1 + drift * 2.3).g * 0.35;
          float air = mix(0.5, 1.75, thick) * (1.0 + 0.9 * smoke * thick);
          add(light * open * body * sqrt(body) * air * beamAt(s, t, same, at.y));
        }`
    })
    return [geometry, material]
  }, [small, rig, reach, show, smoke, host])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  useFrame(() => {
    host.value.set(director.position.x, 0, director.position.z)
  })
  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={behindAvatar + 1}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
