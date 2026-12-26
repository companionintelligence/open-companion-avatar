import * as T from 'three'
import { type Kit, type V } from '../dioramas/kit'
import type { EnvironmentPreset } from '../environmentTypes'
import type { Perch } from './botany'
import { AnimalMesh } from './animalMesh'
import { bedsFor, habitats } from './planting'
import { wildlife } from './wildlife'

function insect(id: EnvironmentPreset) {
  const { color, kind } = wildlife[id]
  const body = new AnimalMesh()
  const dart = kind === 'dragonfly'
  const moth = kind === 'moth'
  const ink = moth ? 0x674534 : 0x251f26
  const w = dart ? 0.021 : moth ? 0.058 : 0.034
  const abdomen = dart ? color : ink
  body.profile(
    [0, 0, 0],
    [
      [-(dart ? 0.55 : 0.28), 0.003, 0.004, ink],
      [-0.17, w * 0.7, w * 0.68, abdomen],
      [-0.055, w, w, ink],
      [0.035, w * 1.19, w * 1.19, abdomen],
      [0.123, w, w, ink],
      [0.15, 0.004, 0.005, ink]
    ],
    8
  )
  const wings = [-1, 1].map((s) => {
    const wing = new AnimalMesh()
    body.profile(
      [0.025 * s, 0.01, 0.126],
      [
        [-0.03, 0, 0, ink],
        [0, 0.021, 0.028, dart ? 0x40a280 : ink],
        [0.025, 0, 0, ink]
      ],
      7
    )
    if (!dart)
      body.fan(
        [0.01 * s, 0, 0.13],
        [
          [s * 0.074, 0.053, 0.27],
          [s * 0.084, 0.053, 0.27]
        ],
        ink,
        ink,
        ink
      )
    const point = (x: number, z: number): V => [s * x, 0, z]
    if (dart) {
      for (const d of [0, -0.11]) {
        const a = 0.046 + d
        wing.fan(
          point(0.01, a),
          [
            point(0.38, a + 0.081),
            point(0.55, a + 0.081),
            point(0.58, a + 0.047),
            point(0.57, a),
            point(0.48, a - 0.029),
            point(0.22, a - 0.044),
            point(0.08, a - 0.02)
          ],
          0x384856,
          id === 'gaussian-workshop' ? 0x467182 : 0xacc8cb,
          0x354750
        )
      }
    } else {
      const tail = id === 'storm-orchard' || id === 'observatory'
      wing.fan(
        point(0.013, -0.034),
        [
          point(0.37, 0.026),
          point(0.39, -0.069),
          point(0.345, -0.155),
          point(0.29, -0.21),
          point(0.256, tail ? -0.395 : -0.232),
          point(0.215, -0.244),
          point(0.136, -0.236),
          point(0.08, -0.19),
          point(0.027, -0.096)
        ],
        ink,
        color,
        ink
      )
      const edge = moth ? 0.235 : 0.32
      wing.fan(
        point(0.013, 0.054),
        [
          point(0.19, 0.175),
          point(0.34, 0.253),
          point(0.456, edge),
          point(0.52, edge - 0.033),
          point(0.53, 0.139),
          point(0.5, 0.071),
          point(0.46, 0.009),
          point(0.376, -0.022),
          point(0.244, -0.04),
          point(0.103, -0.07)
        ],
        ink,
        color,
        ink
      )
      // Tiny marginal spots and the hindwing eyespot are visible from either side.
      for (const y of [-0.002, 0.002]) {
        const dot = (x: number, z: number, r: number, c: number, dy = 1) => {
          wing.spot([x * s, y * dy, z], r, c)
        }
        for (let j = 0; j < 3; j++) dot(0.477 - 0.026 * j, 0.185 - 0.057 * j, 0.012, 0xfff2da)
        dot(0.238, -0.146, 0.045, ink)
        dot(0.238, -0.146, 0.023, id === 'cinder-gate' ? 0x58b6ff : 0xf6e096, 2)
      }
    }
    return wing
  })
  return [body, ...wings]
}

// Four to eight visitors share three draws. Different wingbeat frequencies,
// short glides and long hovering pauses keep the paths out of phase.
export function pollinators(k: Kit, id: EnvironmentPreset, perches: Perch[]) {
  const { kind, label } = wildlife[id]
  if (kind === 'fish') return
  const dart = kind === 'dragonfly',
    moth = kind === 'moth'
  const group = k.add(new T.Group(), [0, 0, 0])
  group.name = 'wildlife-' + id
  group.userData.species = label
  const beds = bedsFor(id)
    .filter((b) => b.z > 2)
    .slice(0, 3)
  const n = beds.length * 2 + 2
  const parts = insect(id).map((p, i) => p.instances(group, [label, 'Left wings', 'Right wings'][i], n, 0.09))
  const base = new T.Object3D(),
    joint = new T.Matrix4()
  const speed = dart ? 53 : moth ? 42 : 28
  const ceramic = habitats[id].vessel === 'clay'
  const landing = new T.Vector3()
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  function flutter(t: number) {
    for (let i = 0; i < n; i++) {
      const bed = beds[Math.max(0, i - 2) % beds.length]
      const a = t * (0.69 + 0.059 * i) + i * 2.4
      const u = a + 0.55 * Math.sin(2 * a + i)
      const r = bed.radius * (0.89 + 0.43 * Math.cos(3 * a))
      const drift = 0.5 + 0.5 * Math.cos(a * 2.6 + i)
      const perch = perches[i === 0 ? 0 : i - 2]
      const rest = perch && (i === 0 || i > 2) ? T.MathUtils.smoothstep(Math.cos(a), 0.48, 0.92) : 0
      const y = ceramic ? 1.25 : 1.07
      base.position.set(
        bed.x + r * Math.sin(u),
        y + 0.25 * Math.sin(1.26 * a + i) + drift * 0.25 + 0.037 * Math.cos(9 * a),
        bed.z + r * 0.79 * Math.cos(u)
      )
      if (rest) {
        const [x, y, z] = perch.tip
        const swell = Math.sin(1.02 * t + x * 0.76 + z * 0.32),
          ripple = Math.sin(t * 2.8 + z * 3.6 + x)
        landing.set(
          x + perch.flex * (0.83 * swell + 0.2 * ripple),
          y + 0.008,
          z + perch.flex * (0.39 * swell - 0.13 * ripple)
        )
        base.position.lerp(landing, rest)
      }
      base.rotation.set(-0.23 + 0.14 * Math.cos(4 * a), u + Math.PI / 2, 0.35 * Math.sin(3 * a), 'YXZ')
      base.rotation.z *= 1 - rest
      base.scale.setScalar((moth ? 0.143 : dart ? 0.112 : 0.127) * (1 - 0.051 * (i % 4)))
      base.updateMatrix()
      parts[0].setMatrixAt(i, base.matrix)
      const beat =
        (dart ? 0.18 : 0.37) + (dart ? 0.4 : 0.79) * Math.sin(t * (speed + 0.53 * i) + i) * (0.39 + 0.61 * drift)
      const fold = T.MathUtils.lerp(beat, dart ? 0.045 : 0.38 + 0.34 * Math.cos(t * 2.6), rest)
      for (let j = 1; j <= 2; j++) {
        joint.makeRotationZ(j === 1 ? -fold : fold).premultiply(base.matrix)
        parts[j].setMatrixAt(i, joint)
      }
    }
    for (const part of parts) part.instanceMatrix.needsUpdate = true
  }
  flutter(0)
  if (!reduced) k.ticks.push(flutter)
}
