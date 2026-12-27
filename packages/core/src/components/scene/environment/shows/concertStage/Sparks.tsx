import { useEffect, useMemo } from 'react'
import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, type IUniform } from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { sceneTime } from '../../levels'
import { behindAvatar, showMaterial, untouched } from '../shaderKit'
import { EYE, LIGHT } from './lightKit'
import { fountains, lean } from './rig'
import type { Switch } from './switches'

type Triple = [number, number, number]

// After VFX Forge, "effects/blades.js" (MIT, © 2026 Kevin Ngo).
/** Where a grain is that falls through air, and how fast it goes. */
const flyAt = (p: Triple, v: Triple, u: number, k: number): Triple => {
  const e = (1 - Math.exp(-k * u)) / k
  const down = -9.81 / k
  return [p[0] + v[0] * e, p[1] + (v[1] - down) * e + down * u, p[2] + v[2] * e]
}
const flyVel = (v: Triple, u: number, k: number): Triple => {
  const d = Math.exp(-k * u)
  const down = -9.81 / k
  return [v[0] * d, (v[1] - down) * d + down, v[2] * d]
}

/** What the grains fall on besides the boards: the riser and the amplifiers. */
const blocks = [
  { x: [-0.1, 2.5], z: [-4.95, -2.95], y: 0.4 },
  { x: [-1.73, -0.97], z: [-3.68, -3.32], y: 1.06 }
]
const groundAt = (x: number, z: number) =>
  blocks.reduce((y, b) => (x > b.x[0] && x < b.x[1] && z > b.z[0] && z < b.z[1] ? Math.max(y, b.y) : y), 0)

/** One grain: how it is thrown, and what the floor does to it. All of it is known beforehand. */
interface Grain {
  origin: Triple
  /** Seconds after its cycle begins, and how long the cycle is. */
  start: number
  cycle: number
  phase: number
  speed: Triple
  drag: number
  life: number
  size: number
  light: number
  /** When it lands, and how it goes on: twice at most. */
  hits: { at: number; speed: Triple }[]
}

// After VFX Forge, "effects/blades.js" (MIT, © 2026 Kevin Ngo).
function throwGrains(count: number): Grain[] {
  const random = seededRandom(4107)
  const bell = () => Math.sqrt(-2 * Math.log(1 - random() * 0.999999)) * Math.cos(Math.PI * 2 * random())
  const grains: Grain[] = []
  const fly = (grain: Omit<Grain, 'hits'>, bounces: number) => {
    const hits: Grain['hits'] = []
    let [p, v, since] = [grain.origin, grain.speed, 0]
    let { life } = grain
    for (let u = 1 / 120; u < life; u += 1 / 120) {
      const at = flyAt(p, v, u - since, grain.drag)
      const ground = groundAt(at[0], at[2])
      if (at[1] > ground + 0.004) continue
      const falling = flyVel(v, u - since, grain.drag)
      // Into the side of something, or down for the last time.
      if (at[1] < ground - 0.12 || falling[1] > 0 || hits.length >= bounces) {
        life = u
        break
      }
      const spin = random() * Math.PI * 2
      const kick = 0.35 * random()
      p = [at[0], ground + 0.005, at[2]]
      const up = -falling[1] * (0.22 + 0.2 * random())
      v = [falling[0] * 0.6 + kick * Math.cos(spin), up, falling[2] * 0.6 + kick * Math.sin(spin)]
      since = u
      hits.push({ at: u, speed: v })
      life = Math.min(life, u + 0.3)
    }
    grains.push({ ...grain, life, hits })
  }
  fountains.forEach((mouth) => {
    const tilt = -Math.sign(mouth[0]) * lean
    for (let i = 0; i < count; i++) {
      // Most go up in a tight stream. Some spray wide.
      const wide = random() < 0.2
      const throwing = Math.min(10.2, Math.max(4.6, (wide ? 7 : 8.5) + bell() * (wide ? 1.2 : 0.75)))
      const out = Math.abs(bell()) * (wide ? 0.15 : 0.05)
      const round = random() * Math.PI * 2
      const speed: Triple = [(tilt + out * Math.cos(round)) * throwing, throwing, out * Math.sin(round) * throwing]
      const life = 0.55 + 0.95 * Math.pow(random(), 0.8)
      const cycle = life + 0.05 + 0.1 * random()
      const [phase, drag] = [random() * cycle, 0.75 + 0.7 * random()]
      const size = 0.0016 + 0.0022 * Math.pow(random(), 3)
      const light = Math.min(2.2, Math.max(0.4, Math.exp(bell() * 0.45)))
      const origin: Triple = [mouth[0] + bell() * 0.008, mouth[1], mouth[2] + bell() * 0.008]
      fly({ origin, start: 0, cycle, phase, speed, drag, life, size, light }, 2)
      // A few burst into smaller ones at their end.
      const parent = grains[grains.length - 1]
      if (parent.hits.length || random() > 0.1) continue
      const at = flyAt(origin, speed, parent.life, drag)
      const going = flyVel(speed, parent.life, drag)
      for (let k = 0; k < 4; k++) {
        const burst = going.map((v) => v * 0.5 + bell() * 0.9) as Triple
        const [start, short] = [parent.life, 0.09 + 0.12 * random()]
        const piece = { phase, speed: burst, drag: 2.4, life: short, size: 0.0012, light: 1.3 }
        fly({ ...piece, origin: at, start, cycle: cycle + 0.2 }, 0)
      }
      parent.cycle = cycle + 0.2
    }
  })
  return grains
}

/** Two fountains of glowing grains. Where each one is comes from a formula in the shader: nothing is kept for it. */
export function Sparks({ small, spray, level }: { small?: boolean; spray: Switch; level: IUniform<number> }) {
  const [geometry, material] = useMemo(() => {
    const grains = throwGrains(small ? 250 : 700)
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3))
    geometry.setIndex([0, 2, 1, 0, 3, 2])
    const never = { at: 1e3, speed: [0, 0, 0] as Triple }
    const rows: Record<string, (grain: Grain) => number[]> = {
      origin: ({ origin, start }) => [...origin, start],
      speed: ({ speed, drag }) => [...speed, drag],
      timing: ({ phase, cycle, life }) => [phase, cycle, life],
      look: ({ size, light }) => [size, light],
      first: ({ hits: [hit = never] }) => [...hit.speed, hit.at],
      second: ({ hits: [, hit = never] }) => [...hit.speed, hit.at]
    }
    for (const [name, row] of Object.entries(rows)) {
      const values = grains.map(row)
      geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values.flat()), values[0].length))
    }
    geometry.instanceCount = grains.length
    const material = showMaterial({
      uniforms: { time: sceneTime, level, on: spray.on, since: spray.since, calm: spray.calm },
      vertexShader: /* glsl */ `
        attribute vec4 origin, speed, first, second;
        attribute vec3 timing;
        attribute vec2 look;
        uniform float time, level, on, since, calm;
        varying vec3 light;
        varying vec2 at;
        ${EYE}
        vec3 flyAt(vec3 p, vec3 v, float u) {
          float e = (1.0 - exp(-speed.w * u)) / speed.w, down = -9.81 / speed.w;
          return p + vec3(v.x * e, (v.y - down) * e + down * u, v.z * e);
        }
        vec3 grainAt(float u, float push) {
          if (u < first.w) return flyAt(origin.xyz, speed.xyz * push, u);
          vec3 p = flyAt(origin.xyz, speed.xyz, first.w);
          if (u < second.w) return flyAt(p, first.xyz, u - first.w);
          p = flyAt(p, first.xyz, second.w - first.w);
          return flyAt(p, second.xyz, u - second.w);
        }
        void main() {
          float whole = mod(time + timing.x, timing.y);
          float age = whole - origin.w;
          // Switched on, only what has been thrown since then is there. Switched off, only what still flies.
          float thrown = since - whole;
          bool there = age > 0.0 && age < timing.z && (calm > 0.5 || (on > 0.5 ? thrown > 0.0 : thrown < 0.0));
          float push = calm > 0.5 || on < 0.5 ? 1.0 : mix(0.55, 1.0, smoothstep(0.0, 1.1, thrown));
          float life = timing.z * (push < 1.0 ? push * push : 1.0);
          float u = age / life;
          at = position.xy;
          light = vec3(0.0);
          if (!there || u > 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec3 head = grainAt(age, push), tail = grainAt(max(age - ${small ? '0.04' : '0.032'}, 0.0), push);
          vec3 eye = eyeInScene();
          vec3 way = head - tail;
          float run = length(way);
          way = run > 1e-4 ? way / run : vec3(0.0, 1.0, 0.0);
          vec3 p = mix(tail, head, position.y);
          float far = length(p - eye);
          float wide = max(look.x, far * ${small ? '0.0007' : '0.00085'});
          vec3 side = normalize(cross(way, p - eye));
          p += side * position.x * wide * 2.0 + way * (position.y * 2.0 - 1.0) * wide;
          // White gold at the mouth, orange in the fall, and a last dark red.
          vec3 color = vec3(${small ? '1.0, 0.74, 0.32' : '1.0, 0.86, 0.52'});
          color = mix(color, vec3(1.0, 0.55, 0.14), smoothstep(0.0, 0.35, u));
          color = mix(color, vec3(1.0, 0.24, 0.035), smoothstep(0.45, 1.0, u));
          float glow = mix(3.4, 1.1, smoothstep(0.0, 0.5, u)) * (1.0 - smoothstep(0.75, 1.0, u));
          // Thinner than a pixel, it is as wide as one and less bright. Right before the eye it would be a plank.
          light = color * glow * look.y * mix(1.0, level, calm) * min(1.0, look.x / wide * 1.6);
          light *= smoothstep(0.3, 1.5, far);
          ${small ? 'light *= 0.85;' : ''}
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 light;
        varying vec2 at;
        ${LIGHT}
        void main() {
          float across = max(exp(-at.x * at.x * 4.5) - 0.011, 0.0);
          burn(light * across * (0.2 + 1.3 * at.y * at.y));
        }`
    })
    return [geometry, material]
  }, [small, spray, level])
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
      renderOrder={behindAvatar + 2}
      frustumCulled={false}
      raycast={untouched}
    />
  )
}
