import * as T from 'three'
import { fade, fract, Kit, pulse, tau, type V } from './kit'
import { stories } from './stories'
import { pathThrough, trail } from './trail'

/** Folds share an edge but keep separate face colours, like two-sided paper. */
function fold(k: Kit, parent: T.Group, color: string, a: V, b: V, c: V) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([...a, ...b, ...c], 3))
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide, color, toneMapped: false })
  k.add(new T.Mesh(geometry, material), [0, 0, 0], parent)
}

export function paperCrane(k: Kit) {
  const gate: V = [0.48, 2.04, -3.62]
  const path = pathThrough(gate, [1.33, 2.58, 0.24], [1.13, 2.44, 1.6],
    [0.16, 1.94, 1.94], [-0.97, 1.89, 1.25], [-1.17, 1.64, 0.12], stories['cinder-gate'].start)
  const crane = k.add(new T.Group(), gate)
  crane.name = 'Return flight'
  const head: V = [0, 0.32, 0.29]
  const front: V = [0, -0.034, 0.19]
  const back: V = [0, -0.06, -0.16]
  const top: V = [0, 0.154, -0.022]
  const wings = [-1, 1].map(side => {
    const hip: V = [side * 0.095, 0.013, -0.029]
    fold(k, crane, '#ffa252', hip, front, top)
    fold(k, crane, '#fff3cf', hip, top, back)
    fold(k, crane, '#fff9e6', hip, front, head)
    fold(k, crane, '#ffd393', hip, back, [0, 0.22, -0.45])
    const wing = k.add(new T.Group(), [0, 0, 0], crane)
    const tip: V = [side * 0.62, 0.14, -0.207]
    fold(k, wing, '#fffcee', hip, front, tip)
    fold(k, wing, '#ffc888', hip, back, tip)
    fold(k, wing, '#e45738', [side * 0.39, 0.082, -0.063], [side * 0.39, 0.086, -0.162], tip)
    return wing
  })
  fold(k, crane, '#ff5031', head, [0, 0.238, 0.27], [0, 0.21, 0.42])
  const tail = trail(k, path, '#ff9231', 0.04, 0.26)
  const glow = k.halo([0, 0.04, 0], 1.31, '#ffb22b', 0.65, crane)
  const scan = k.add(new T.Group(), gate)
  for (const dy of [-0.073, 0, 0.046]) k.ring([0, dy, 0], 0.65, 0.009, '#fff6ab', undefined, scan, true)
  const tangent = new T.Vector3()
  const flight = (p: number) => fade(p, 3.43, 7.92)
  k.ticks.push((_, p) => {
    const u = flight(p)
    const flying = pulse(p, 3.22, 3.85, 7.24, 7.96)
    scan.scale.setScalar(pulse(p, 2.79, 3.19, 3.74, 4.24))
    scan.position.y = 1.53 + 0.96 * fade(p, 2.86, 4.12)
    crane.scale.setScalar(pulse(p, 3.14, 3.62, 9.1, 9.92) * (0.68 + 0.38 * flying))
    crane.visible = crane.scale.x > 0.001
    path.getPointAt(u, crane.position)
    path.getTangentAt(u, tangent)
    const bank = 0.39 * Math.sin(u * tau)
    crane.rotation.set(-0.29 * tangent.y * flying,
      Math.atan2(tangent.x, tangent.z), bank, 'YXZ')
    wings[0].rotation.z = -0.51 - 0.44 * Math.sin(p * 9.13) * flying
    wings[1].rotation.z = -wings[0].rotation.z
    glow.material.opacity = 0.35 + flying * 0.52
    tail(u, flying)
  })
  k.particles(84, ['#fffbc1', '#ff7547', '#ffbe49'], (m, i, _, p) => {
    const age = fract(p * 1.25 + i * 0.618)
    path.getPointAt(flight(p - age * 0.74), m.position)
    m.position.x += age * Math.sin(i * 17) * 0.39
    m.position.y += age * 0.24 * Math.sin(i) - age * age * 0.34
    m.rotation.z = i + p * 2
    m.scale.set(0.018, 0.051, 0.018).multiplyScalar((1 - age) * pulse(p, 3.21, 3.6, 7.96, 8.71))
  })
  return crane
}
