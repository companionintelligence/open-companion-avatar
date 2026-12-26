import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  ShaderMaterial,
  Vector2,
  type BufferGeometry,
  type IUniform
} from 'three'
import { FINISH, untouched } from '../shaderKit'
import { EYE } from './lightKit'
import { hanging, lamps, turning, type Rig } from './rig'

/** What a part of a lamp follows: nothing, its lamp as it turns, or its lamp as it nods too. */
const foot = 0
const yoke = 1
const head = 2

/** One lamp, about the point it turns on. Its foot is at the top, as it hangs, and it looks along +Z. */
function lampGeometry(sides: number): InstancedBufferGeometry {
  const parts: { shape: BufferGeometry; part: number; glass?: boolean }[] = []
  const lathe = (...outline: [number, number][]) =>
    new LatheGeometry(
      outline.map(([r, y]) => new Vector2(r, y)),
      sides
    )
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, part: number) =>
    parts.push({ shape: new BoxGeometry(w, h, d).translate(x, y, z), part })
  box(0.3, 0.055, 0.2, 0, 0.2125, 0, foot)
  box(0.24, 0.025, 0.16, 0, 0.1725, 0, foot)
  // A bright strip of keys, and a clamp's plate.
  box(0.1, 0.02, 0.008, 0, 0.212, 0.103, foot)
  box(0.31, 0.028, 0.1, 0, 0.145, 0, yoke)
  for (const x of [-0.137, 0.137]) {
    box(0.032, 0.17, 0.085, x, 0.065, 0, yoke)
    const knob = lathe([0, -0.018], [0.05, -0.018], [0.056, 0], [0.05, 0.018], [0, 0.018])
    parts.push({ shape: knob.rotateZ(Math.PI / 2).translate(x, 0, 0), part: yoke })
  }
  // The head: ribs for cooling at its back, a waist, and a barrel with a rim before the glass.
  const ribs = [0, 1, 2, 3].flatMap((k): [number, number][] => {
    const y = -0.13 + k * 0.022
    return [
      [0.094, y],
      [0.094, y + 0.01],
      [0.08, y + 0.013],
      [0.08, y + 0.021]
    ]
  })
  const barrel = lathe(
    [0, -0.15],
    [0.05, -0.15],
    [0.066, -0.138],
    ...ribs,
    [0.104, -0.036],
    [0.108, 0],
    [0.1, 0.05],
    [0.088, 0.075],
    [0.086, 0.15],
    [0.094, 0.152],
    [0.096, 0.172],
    [0.088, 0.176],
    [0.076, 0.17]
  )
  const lens = lathe([0.077, 0.166], [0.05, 0.174], [0.025, 0.178], [0, 0.179])
  parts.push({ shape: barrel.rotateX(Math.PI / 2), part: head })
  parts.push({ shape: lens.rotateX(Math.PI / 2), part: head, glass: true })
  const [position, normal, kind, index]: number[][] = [[], [], [], []]
  for (const { shape, part, glass } of parts) {
    const first = position.length / 3
    position.push(...shape.getAttribute('position').array)
    normal.push(...shape.getAttribute('normal').array)
    for (let k = 0; k < shape.getAttribute('position').count; k++) kind.push(part, glass ? 1 : 0)
    index.push(...Array.from(shape.index!.array, (k) => k + first))
    shape.dispose()
  }
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setAttribute('kind', new Float32BufferAttribute(kind, 2))
  geometry.setIndex(index)
  // Those on the boards stand on their feet: the same lamp upside down.
  geometry.setAttribute(
    'seat',
    new InstancedBufferAttribute(new Float32Array(turning.flatMap((at, i) => [...at, i < hanging.length ? 1 : -1])), 4)
  )
  geometry.instanceCount = turning.length
  return geometry
}

/** The ten lamps that turn, each with its beam. The room only has what they hang on. */
export function Heads({
  small,
  rig,
  work,
  sparks
}: {
  small?: boolean
  rig: Rig
  work: IUniform<number>
  sparks: IUniform<number>
}) {
  const [geometry, material] = useMemo(() => {
    const material = new ShaderMaterial({
      uniforms: { aim: rig.aim, tint: rig.tint, axis: rig.axis, work, sparks },
      vertexShader: /* glsl */ `
        attribute vec4 seat;
        attribute vec2 kind;
        uniform vec3 aim[${lamps}], tint[${lamps}], axis[${turning.length}];
        varying vec3 facing, place, glow;
        varying vec2 glass;
        varying vec3 eye;
        ${EYE}
        void main() {
          int lamp = gl_InstanceID;
          vec3 p = position, n = normal;
          vec3 up = vec3(0.0, seat.w, 0.0);
          vec3 side = kind.x < 0.5 ? vec3(1.0, 0.0, 0.0) : axis[lamp];
          vec3 ahead = cross(side, vec3(0.0, 1.0, 0.0));
          if (kind.x > 1.5) {
            ahead = aim[lamp];
            side = normalize(side - ahead * dot(side, ahead));
            up = cross(ahead, side);
          }
          mat3 turned = mat3(side, up, ahead);
          place = seat.xyz + turned * p;
          facing = turned * n;
          glow = tint[lamp];
          glass = vec2(kind.y, length(position.xy) / 0.077);
          eye = eyeInScene();
          gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float work, sparks;
        varying vec3 facing, place, glow;
        varying vec2 glass;
        varying vec3 eye;
        vec3 lit;
        void shine(vec3 n, vec3 v, vec3 way, vec3 color) {
          vec3 l = normalize(way);
          lit += color * (0.05 * max(dot(n, l), 0.0) + 0.5 * pow(max(dot(n, normalize(l + v)), 0.0), 38.0));
        }
        void main() {
          vec3 n = normalize(facing), v = normalize(eye - place);
          if (!gl_FrontFacing) n = -n;
          lit = vec3(0.004, 0.004, 0.007) + 0.012 * vec3(0.35, 0.3, 0.6) * (0.5 - 0.5 * n.y);
          // Pink from the left and teal from the right, as on all of the stage.
          shine(n, v, vec3(-1.0, -0.15, 0.35), vec3(1.0, 0.16, 0.45));
          shine(n, v, vec3(1.0, -0.15, 0.35), vec3(0.1, 0.72, 0.8));
          shine(n, v, vec3(-0.5, -0.1, 1.0), vec3(1.0, 0.72, 0.42) * work * 1.3);
          shine(n, v, vec3(0.0, -1.0, 0.5), vec3(1.0, 0.6, 0.2) * sparks * 1.6);
          if (glass.x > 0.5) {
            float rings = 0.82 + 0.18 * cos(glass.y * 24.0);
            float open = max(dot(n, v), 0.0);
            vec3 bulb = glow * 2.2 + dot(glow, vec3(0.5));
            lit = lit * 1.5 + bulb * rings * (0.35 + 0.9 * open) * (1.15 - 0.5 * glass.y);
          }
          gl_FragColor = vec4(lit, 1.0);
          ${FINISH}
        }`
    })
    return [lampGeometry(small ? 14 : 24), material]
  }, [small, rig, work, sparks])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  return <mesh geometry={geometry} material={material} frustumCulled={false} raycast={untouched} />
}
