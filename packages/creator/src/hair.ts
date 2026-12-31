import { Bone, Matrix4, Vector3, Quaternion, type Object3D, type Skeleton } from 'three'
import type { Recipe } from './types'
import type { XYZ } from './headGeometry'
import { strandFlex } from './strandFlex'

type Chain = { name: string; path: XYZ[]; tip: boolean }
function locks(r: Recipe) {
  const result: Chain[] = []
  if (r.hairMotion === 0) return result
  if (r.hair === 'braids') {
    const x = r.family === 'robot' || r.family === 'bear' ? 1.173 : 1.087
    for (const s of [-1, 1]) {
      const path: XYZ[] = [0.12, 0.4, 0.7, 1, 1.24].map((t) => [
        s * (x + 0.111 * Math.sin(Math.PI * t) - 0.061 * t),
        0.073 - 1.422 * t,
        -0.46 - 0.565 * Math.sin(t * 1.57)
      ])
      result.push({ name: s > 0 ? 'HairLeft' : 'HairRight', path, tip: false })
    }
  }
  if (r.hair === 'bob' || r.hair === 'waves' || r.hair === 'locs') {
    for (let i = 0; i < 5; i++) {
      const angle = 1.154 + ((i + 0.5) * (2 * Math.PI - 2.308)) / 5
      const x = Math.sin(angle),
        z = Math.cos(angle)
      result.push({
        name: 'HairBob' + i,
        path: [
          [x, 0.045, z * 0.968],
          [1.027 * x, -0.45, z * 0.96],
          [x * 1.13, -1.105, z * 0.874]
        ],
        tip: false
      })
    }
  }
  if (r.hair === 'quiff' || r.hair === 'short' || r.hair === 'curls') {
    result.push({
      name: 'HairFringe',
      path: [
        [0, 0.92, 0.39],
        [0, 0.566, 0.905]
      ],
      tip: true
    })
  }
  if (r.hair === 'crest' || r.hair === 'puffs')
    result.push({
      name: 'HairCrest',
      path: [
        [0, 0.91, 0],
        [0, 1.38, -0.245]
      ],
      tip: true
    })
  return result
}
type HairNode = {
  name?: string
  extras?: { loose?: boolean; scalp?: number[]; skullRadius?: number; shoulderRadius?: number }
}
function guides(nodes: HairNode[], r: Recipe) {
  if (!r.portrait) return locks(r).map(({ name, path, tip }) => ({ name, count: path.length, tip }))
  if (r.hairMotion === 0) return []
  return nodes.flatMap((n) =>
    n.name && /^HairGuide\d+_0$/.test(n.name)
      ? [{ name: n.name.slice(0, -2), count: 3, tip: n.extras?.loose !== true }]
      : []
  )
}
export function hairSprings(nodes: HairNode[], r: Recipe) {
  const motion = (r.hairMotion ?? 65) / 100
  const springs = guides(nodes, r).map(({ name, count, tip }) => ({
    name,
    colliderGroups: [0],
    joints: Array.from({ length: count }, (_, i) => ({
      node: nodes.findIndex((n) => n.name === name + '_' + i),
      hitRadius: r.portrait ? (tip ? 0.002 : 0.007) : tip ? 0.009 : 0.022,
      stiffness: (tip ? 2.7 : 1.4) * (1.7 - motion),
      gravityPower: motion * (tip ? 0.054 : 0.19),
      gravityDir: [0, -1, 0],
      dragForce: 0.71 - 0.39 * motion
    }))
  }))
  if (!springs.length) return
  const node = nodes.findIndex((n) => n.name === 'Head')
  const chest = nodes.findIndex((n) => n.name === 'Spine2')
  if (node < 0 || chest < 0 || springs.some((s) => s.joints.some((j) => j.node < 0))) return
  const fitted = nodes.find((n) => n.name === 'HairFibres')?.extras
  const y = r.portrait ? 0.049 : 0.067
  return {
    specVersion: '1.0',
    springs,
    colliderGroups: [{ name: 'Head and shoulders', colliders: [0, 1] }],
    colliders: [
      {
        node,
        shape: {
          sphere: r.portrait
            ? { offset: fitted?.scalp ?? [0, 0.078, 0], radius: fitted?.skullRadius ?? 0.055 }
            : { offset: [0, 0.15, 0], radius: 0.157 * (1 + r.headSize * 0.0014) }
        }
      },
      {
        node: chest,
        shape: {
          capsule: {
            offset: [-0.207, y, 0],
            tail: [0.207, y, 0],
            radius: r.portrait ? (fitted?.shoulderRadius ?? 0.04) : 0.081
          }
        }
      }
    ]
  }
}
// Bind points interpolate between adjacent joints. The crown stays on Head.
// Rebuild the palette once, before a renderer has allocated its bone texture.
export type HairWeights = Map<string, (x: number, y: number, z: number) => [number, number, number]>
export function rigHair(skeleton: Skeleton, r: Recipe, scale: number, width: number): HairWeights {
  const result: HairWeights = new Map()
  const head = skeleton.getBoneByName('Head')!
  const base = skeleton.bones.indexOf(head)
  for (const { name, path, tip } of locks(r)) {
    let owner = head
    const first = skeleton.bones.length
    for (const [i, [x, y, z]] of path.entries()) {
      const bone = new Bone()
      bone.name = name + '_' + i
      bone.position.set(x * scale * width, 1.59 + y * scale, z * scale)
      owner.attach(bone)
      skeleton.bones.push(bone)
      owner = bone
    }
    result.set(name, (_x, y, z) => {
      const ease = (t: number) => {
        const v = Math.max(0, Math.min(1, t))
        return v * v * (3 - 2 * v)
      }
      if (tip) {
        const amount = name === 'HairCrest' ? (Math.hypot(y, z) - 0.96) / 0.39 : (z - 0.46) / 0.48
        return [base, first, ease(amount)]
      }
      const fraction = (i: number) => (path[i][1] - y) / (path[i][1] - path[i + 1][1])
      if (fraction(0) < 0.35) return [base, first, ease(fraction(0) / 0.35)]
      for (let i = 1; i < path.length - 1; i++) {
        if (fraction(i) < 0.5) return [first + i - 1, first + i, ease(fraction(i) + 0.5)]
      }
      return [first + path.length - 2, base, 0]
    })
  }
  if (result.size) {
    head.updateWorldMatrix(true, true)
    skeleton.calculateInverses()
    skeleton.init()
  }
  return result
}

function dynamics(scene: Object3D) {
  const recipe = scene.userData.avatarWorkshop as Recipe | undefined
  if (!recipe) return null
  const amount = (recipe.hairMotion ?? 65) / 100
  const head = scene.getObjectByName('Head')
  const chest = scene.getObjectByName('Spine2')
  if (!head || !chest) return null
  const portrait = !!recipe.portrait
  const roots = head.children.map((o) => ({ name: o.name, extras: o.userData }))
  const springs = guides(roots, recipe).flatMap(({ name, count, tip }, group) =>
    Array.from({ length: count - 1 }).flatMap((_, i) => {
      const joint = scene.getObjectByName(name + '_' + i)
      const end = scene.getObjectByName(name + '_' + (i + 1))
      if (!(joint instanceof Bone) || !(end instanceof Bone) || end.parent !== joint) return []
      const phase = group * 2.39996 + i * 0.58
      const stiffness = portrait ? (tip ? 39 : 18) * (1.08 - 0.12 * i + 0.09 * Math.cos(phase)) : tip ? 32 : 21
      return [
        { joint, end, tip, phase, stiffness, velocity: new Vector3(), position: new Vector3(), goal: new Vector3() }
      ]
    })
  )
  if (!springs.length) return null
  const scalp = scene.getObjectByName('HairFibres')?.userData.scalp
  const local =
    portrait && Array.isArray(scalp) && scalp.length === 3 && scalp.every(Number.isFinite)
      ? new Vector3().fromArray(scalp)
      : new Vector3(0, 0.15, 0)
  const center = new Vector3(),
    a = new Vector3(),
    b = new Vector3(),
    ab = new Vector3()
  const origin = new Vector3(),
    rest = new Vector3(),
    error = new Vector3()
  const inverse = new Matrix4()
  const angle = new Quaternion(),
    unit = new Vector3(),
    displaced = new Vector3()
  const d = new Vector3(),
    closest = new Vector3(),
    offset = new Vector3()
  const prevent = (p: Vector3, c: Vector3, r: number) => {
    offset.subVectors(p, c)
    if (offset.lengthSq() < r * r) p.copy(c).add(offset.setLength(r))
  }
  let previous: number | undefined
  let lastWind = 0
  let flex: ReturnType<typeof strandFlex>[] | undefined
  return (seconds: number, reset: boolean, wind: number, individual: boolean) => {
    let dt = previous === undefined ? 0 : seconds - previous
    if (!reset && dt === 0 && previous !== undefined) {
      if (lastWind === wind) return
      // The user moved the wind control on a paused frame. Apply a short
      // gust without advancing the animation, audio or cloth clocks.
      dt = 0.12
    }
    lastWind = wind
    previous = seconds
    head.updateWorldMatrix(true, false)
    const scale = head.getWorldScale(d).y
    center.copy(local).applyMatrix4(head.matrixWorld)
    a.set(-0.207, portrait ? 0.049 : 0.067, 0).applyMatrix4(chest.matrixWorld)
    b.set(0.207, portrait ? 0.049 : 0.067, 0).applyMatrix4(chest.matrixWorld)
    ab.subVectors(b, a)
    const force = Number.isFinite(wind) ? Math.min(20, Math.max(-20, wind)) * scale : 0
    let rebase = reset || dt <= 0 || dt > 0.2
    for (const { joint, end, tip, position, goal, velocity, stiffness, phase } of springs) {
      // Tail goal in world space ignores this joint's prior swing. Its parent
      // already has the new pose, including the previous segment in a plait.
      joint.quaternion.identity()
      joint.updateMatrixWorld(false)
      rest.copy(end.position).applyMatrix4(joint.matrixWorld)
      origin.setFromMatrixPosition(joint.matrixWorld)
      if (reset || dt <= 0 || dt > 0.2 || rest.distanceToSquared(goal) > 0.25 * scale * scale) {
        rebase = true
        velocity.set(0, 0, 0)
        position.copy(rest)
        goal.copy(rest)
        continue
      }
      const steps = Math.ceil(dt * 120),
        h = dt / steps
      const rate = stiffness * (1.6 - 0.72 * amount)
      const gust = force * (0.81 + 0.19 * Math.sin(phase + seconds * 4.8))
      // Integrate a damped spring in small steps even at export frame rates.
      for (let j = 1; j <= steps; j++) {
        error.lerpVectors(goal, rest, j / steps).sub(position)
        velocity.addScaledVector(error, rate * rate * h)
        // Detailed grooms are built in their relaxed, gravity-loaded pose.
        if (!portrait) velocity.y -= (tip ? 1.2 : 3.5) * scale * h
        velocity.x += gust * (0.26 + 0.23 * Math.cos(phase + seconds * 3)) * h
        velocity.y += Math.abs(gust) * 0.12 * h
        velocity.z -= gust * h
        velocity.multiplyScalar(Math.exp(-1.34 * rate * h))
        position.addScaledVector(velocity, h)
      }
      goal.copy(rest)
      if (portrait) {
        // Constrain inward travel against the fitted scalp and shoulders.
        // The bind pose is the floor when a guide is already inside a proxy.
        prevent(position, center, Math.min(0.102 * scale, rest.distanceTo(center)))
        if (!tip) {
          const t = d.subVectors(rest, a).dot(ab) / ab.lengthSq()
          closest.copy(a).addScaledVector(ab, Math.min(1, Math.max(0, t)))
          prevent(position, closest, Math.min(0.084 * scale, rest.distanceTo(closest)))
        }
      } else if (!tip) {
        prevent(position, center, 0.176 * scale * (1 + recipe.headSize * 0.0014))
        const t = d.subVectors(position, a).dot(ab) / ab.lengthSq()
        closest.copy(a).addScaledVector(ab, Math.min(1, Math.max(0, t)))
        prevent(position, closest, 0.115 * scale)
      }
      // A rigid length and a local cone limit prevent folding through the root.
      unit.copy(end.position).normalize()
      displaced.copy(position).applyMatrix4(inverse.copy(joint.matrixWorld).invert()).normalize()
      angle.setFromUnitVectors(unit, displaced)
      const max = portrait ? (tip ? 0.104 : 0.215) : tip ? 0.165 : 0.32
      const weight = Math.min(1, max / Math.max(1e-6, 2 * Math.acos(Math.min(1, angle.w))))
      // Preserve the full spring state between frames. Scaling the simulation
      // itself each frame would suppress motion on high refresh-rate screens.
      joint.quaternion.slerp(angle, weight)
      position
        .copy(end.position)
        .applyQuaternion(joint.quaternion)
        .add(joint.position)
        .applyMatrix4(joint.parent!.matrixWorld)
      joint.quaternion.identity().slerp(angle, weight * amount)
      joint.updateMatrixWorld(false)
      d.subVectors(position, origin).normalize()
      velocity.addScaledVector(d, -velocity.dot(d))
    }
    if (portrait && individual && !flex) {
      flex = ['HairFibres', 'HairWisps'].map((name) => strandFlex(scene.getObjectByName(name)))
    }
    if (flex) for (const layer of flex) layer?.(dt, seconds, force * amount, rebase || !individual, amount)
  }
}
const drivers = new WeakMap<Object3D, ReturnType<typeof dynamics>>()
// Pass absolute playback time. A rewind, a large seek or reset rebases all
// guide tips, so teleporting a character cannot pull strands across the stage.
export function updateHair(scene: Object3D, seconds: number, reset = false, wind = 0, individual = true) {
  if (!Number.isFinite(seconds)) return
  if (!drivers.has(scene)) drivers.set(scene, dynamics(scene))
  drivers.get(scene)?.(seconds, reset, wind, individual)
}
