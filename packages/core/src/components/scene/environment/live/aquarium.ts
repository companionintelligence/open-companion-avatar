import * as T from 'three'
import { tau, type Kit, type V } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { AnimalMesh } from './animalMesh'
import { wildlife } from './wildlife'

// A recirculating fish tank under the two sealed grow beds. The gravel,
// intake and bubbles are in the centre, leaving an open swimming annulus.
export function aquarium(k: Kit, id: JourneyId, at: V, r: number, h: number) {
  const { label, color } = wildlife[id]
  const cold = id === 'aurora-post' || id === 'northern-lights'
  const tank = k.add(new T.Group(), at)
  tank.name = 'wildlife-' + id
  tank.userData.species = label
  k.drum([0, h * 0.11, 0], r, r * 0.96, h * 0.18, '#233746', 32, tank)
  k.drum([0, h * 0.93, 0], r, r, h * 0.13, '#364856', 32, tank)
  k.drum([0, h * 0.87, 0], r * 0.96, r * 0.96, 0.012, cold ? '#98edfe' : '#a5ffcc', 32, tank, true)
  k.drum([0, h * 0.53, 0], r * 0.074, r * 0.074, h * 0.68, '#326171', 12, tank)
  for (let i = 0; i < 54; i++) {
    const a = i * 2.4,
      d = Math.sqrt((i + 0.5) / 54) * r * 0.87
    k.rock(
      [Math.cos(a) * d, h * 0.2, Math.sin(a) * d],
      [r * 0.14, r * (0.025 + 0.054 * (1 - d / r)), r * 0.12],
      ['#9bad9f', '#b6a887', '#707d7c', '#926549'][i % 4],
      [0, a, 0.13],
      tank
    )
  }
  const water = k.add(
    new T.Mesh(
      new T.CylinderGeometry(r * 0.963, r * 0.963, h * 0.69, 40, 1, true),
      new T.MeshStandardMaterial({
        transparent: true,
        opacity: 0.23,
        color: cold ? '#48c0e6' : '#3ba5a6',
        roughness: 0.15,
        metalness: 0.28,
        depthWrite: false
      })
    ),
    [0, h * 0.535, 0],
    tank
  )
  water.raycast = () => {}
  // White-edged lower fins on the char and orange fins on the barbs.
  const fins = cold ? 0xfa7941 : 0xef5426
  const back = cold ? 0x344952 : 0xc36816
  const flank = new AnimalMesh(),
    tail = new AnimalMesh()
  flank.profile(
    [0, 0, 0],
    [
      [-0.32, 0.025, 0.045, back],
      [-0.19, 0.067, 0.102, color],
      [0.06, 0.096, cold ? 0.123 : 0.157, color],
      [0.22, 0.078, 0.112, color],
      [0.3, 0.061, 0.084, back],
      [0.395, 0.009, 0.015, color]
    ]
  )
  flank.fan(
    [-0.001, 0.085, 0.1],
    [
      [0, 0.12, 0.05],
      [0, 0.22, -0.04],
      [0, 0.185, -0.13],
      [0, 0.09, -0.17]
    ],
    back,
    color,
    back
  )
  for (const side of [-1, 1]) {
    flank.fan(
      [side * 0.063, -0.03, 0.17],
      [
        [side * 0.092, -0.022, 0.12],
        [side * 0.17, -0.08, 0.04],
        [side * 0.135, -0.12, -0.03],
        [side * 0.084, -0.094, 0.09]
      ],
      back,
      fins,
      0xffefc7
    )
    flank.profile(
      [side * 0.064, 0.026, 0.278],
      [
        [-0.028, 0, 0, color],
        [0, 0.022, 0.029, 0x101c23],
        [0.028, 0, 0, 0xfff4cc]
      ],
      8
    )
    for (let j = 0; j < 5; j++) {
      const z = 0.11 - 0.061 * j
      flank.profile(
        [side * (0.096 - 0.005 * j), 0.014 * Math.cos(j * 3), z],
        [
          [-0.013, 0, 0, back],
          [0, 0.006, 0.016, cold ? 0xffc6ac : back],
          [0.015, 0, 0, color]
        ],
        5
      )
    }
  }
  tail.fan(
    [0, 0, 0],
    [
      [0, 0.044, -0.01],
      [0, 0.13, -0.2],
      [0, 0.078, -0.186],
      [0, 0, -0.13],
      [0, -0.08, -0.19],
      [0, -0.13, -0.2],
      [0, -0.045, -0.01]
    ],
    back,
    fins,
    back
  )
  const n = cold ? 6 : 8
  const fish = flank.instances(tank, label, n, 0.19)
  const caudal = tail.instances(tank, 'Tail fins', n, 0.11)
  const motion = !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const bubbles = k.add(
    new T.InstancedMesh(
      new T.SphereGeometry(0.0045, 6, 4),
      new T.MeshBasicMaterial({
        color: 0xc4f8ff,
        transparent: true,
        opacity: 0.61,
        depthWrite: false
      }),
      22
    ),
    [0, 0, 0],
    tank
  )
  bubbles.raycast = () => {}
  const o = new T.Object3D(),
    joint = new T.Matrix4(),
    turn = new T.Matrix4()
  function swim(t: number) {
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n + t * 0.54 + 0.24 * Math.sin(i + t)
      const swim = r * (0.58 + 0.121 * Math.sin(i * 3.03 + t * 0.9))
      o.position.set(Math.sin(a) * swim, h * (0.55 + 0.155 * Math.cos(i * 2.65 + t * 0.78)), Math.cos(a) * swim)
      o.rotation.set(0.107 * Math.sin(i + t), a + Math.PI / 2 + 0.16 * Math.cos(i + t * 1.25), 0.09 * Math.sin(i + t))
      o.scale.setScalar(r * (0.225 + 0.053 * Math.cos(i * 4.3)))
      o.updateMatrix()
      fish.setMatrixAt(i, o.matrix)
      joint.makeTranslation(0, 0, -0.292).multiply(turn.makeRotationY(0.47 * Math.sin(12 * t + i * 2)))
      caudal.setMatrixAt(i, joint.premultiply(o.matrix))
    }
    for (let i = 0; i < bubbles.count; i++) {
      const f = (i * 0.619 + t * 0.55) % 1
      bubbles.setMatrixAt(
        i,
        joint.makeTranslation(
          r * (0.13 + 0.04 * Math.sin(i + f * 7)),
          h * (0.28 + 0.57 * f),
          r * (0.16 + 0.05 * Math.cos(f * 8 + i * 5))
        )
      )
    }
    fish.instanceMatrix.needsUpdate = caudal.instanceMatrix.needsUpdate = bubbles.instanceMatrix.needsUpdate = true
  }
  swim(0)
  if (motion) k.ticks.push(swim)
}
