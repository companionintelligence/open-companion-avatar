import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Matrix4,
  MathUtils,
  Quaternion,
  Vector3
} from 'three'

const knots = 16
// One paired strip per lock. No per-fibre simulation, tessellation or sorting on mobile.
export function decodeLocks(bytes: ArrayBuffer) {
  const raw = new DataView(bytes),
    count = bytes.byteLength / 18
  if (!Number.isInteger(count / (knots * 2)) || !count || count > 65535) throw Error('Invalid June haircut')
  const vertices = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    uv = new Float32Array(count * 2)
  const weights = new Float32Array(count / 2),
    indices: number[] = []
  for (let i = 0; i < count; i++) {
    const offset = i * 18
    for (let k = 0; k < 3; k++) {
      vertices[i * 3 + k] = raw.getInt16(offset + k * 2, true) / 100000
      normals[i * 3 + k] = raw.getInt16(offset + 6 + k * 2, true) / 32767
    }
    uv[i * 2] = raw.getInt16(offset + 12, true) / 32767
    uv[i * 2 + 1] = raw.getInt16(offset + 14, true) / 32767
    if (i % 2 === 0) {
      weights[i / 2] = raw.getInt16(offset + 16, true) / 32767
      if (i % (knots * 2) !== 0) indices.push(i - 2, i - 1, i, i, i - 1, i + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new BufferAttribute(vertices.slice(), 3).setUsage(DynamicDrawUsage))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  return { geometry, vertices, weights }
}

export function outside(p: Vector3, center: Vector3, x: number, y: number, z: number) {
  const dx = p.x - center.x,
    dy = p.y - center.y,
    dz = p.z - center.z
  const d = (dx * dx) / (x * x) + (dy * dy) / (y * y) + (dz * dz) / (z * z)
  if (d >= 1) return
  if (d < 1e-9) {
    p.copy(center)
    p.y += y
    return
  }
  p.sub(center)
    .multiplyScalar(1 / Math.sqrt(d))
    .add(center)
}

const skull = new Vector3(0, 0.095, 0.004)
const collar = new Vector3(0, -0.06, -0.015)

// Project last. Clamping the simulated displacement after this step used to pull
// the hair through the shoulder again. Only remove velocity into the surface.
function repel(p: Vector3, v: Vector3, c: Vector3, rx: number, ry: number, rz: number, n: Vector3) {
  const x = (p.x - c.x) / rx,
    y = (p.y - c.y) / ry,
    z = (p.z - c.z) / rz
  const q = x * x + y * y + z * z
  if (q >= 1) return
  outside(p, c, rx, ry, rz)
  n.set(x / rx, y / ry, z / rz).normalize()
  v.addScaledVector(n, -Math.min(0, v.dot(n)))
}

/** Inertial locks in the Head frame. Root positions and all authored card widths
 * stay fixed. The collar carries long sections as the head turns independently. */
export function makeMotion({ geometry, vertices, weights }: ReturnType<typeof decodeLocks>) {
  const position = geometry.getAttribute('position') as BufferAttribute
  const normal = geometry.getAttribute('normal') as BufferAttribute
  normal.setUsage(DynamicDrawUsage)
  const baseNormals = normal.array.slice()
  const prev = new Matrix4(),
    inv = new Matrix4(),
    delta = new Matrix4()
  const home: Vector3[] = [],
    points: Vector3[] = [],
    velocity: Vector3[] = [],
    carried: Vector3[] = []
  const lengths: number[] = [],
    falls: number[] = [],
    stiffness: number[] = [],
    damping: number[] = []
  const tmp = new Vector3(),
    gravity = new Vector3(),
    wind = new Vector3(),
    goal = new Vector3(),
    last = new Vector3(),
    baseSpeed = new Vector3()
  const edge = new Vector3(),
    before = new Vector3(),
    after = new Vector3(),
    axis = new Vector3(),
    pivot = new Vector3()
  const twist = new Quaternion(),
    up = new Vector3(),
    front = new Vector3()
  for (let i = 0; i < weights.length; i++) {
    const center = new Vector3().fromArray(vertices, 6 * i).lerp(tmp.fromArray(vertices, 6 * i + 3), 0.5)
    home.push(center)
    points.push(center.clone())
    velocity.push(new Vector3())
    carried.push(new Vector3())
    lengths.push(i % knots === 0 ? 0 : center.distanceTo(home[i - 1]))
    const fall = MathUtils.smoothstep(-center.y, -0.048, 0.128)
    falls.push(fall)
    const k = (332 - 187 * weights[i]) * (1 + 0.095 * Math.sin(18 * center.x + 11 * center.z))
    stiffness.push(k)
    damping.push(1.27 * Math.sqrt(k))
  }
  let initialized = false,
    time = 0
  return (world: Matrix4, seconds: number, breeze: boolean, shoulders: Vector3[], still = false) => {
    if (seconds <= 0 || !Number.isFinite(seconds)) return
    const dt = Math.min(seconds, 1 / 15)
    inv.copy(world).invert()
    delta.multiplyMatrices(inv, prev)
    const reset = still || !initialized || seconds > 0.2 || tmp.setFromMatrixPosition(delta).lengthSq() > 0.16
    prev.copy(world)
    initialized = true
    time += dt
    gravity.set(0, -1, 0).transformDirection(inv).y += 1
    wind.set(1, 0.03, 0.22).transformDirection(inv)
    const gust = breeze && !still ? 0.01 + 0.011 * Math.sin(time * 2.6) + 0.004 * Math.cos(time * 4.1) : 0
    const chest = shoulders.length === 2
    if (chest) {
      axis.subVectors(shoulders[0], shoulders[1]).normalize()
      pivot.copy(shoulders[0]).lerp(shoulders[1], 0.5)
      up.copy(pivot).negate().normalize()
      front.crossVectors(axis, up).normalize()
      up.crossVectors(front, axis)
    }
    const steps = Math.ceil(120 * dt),
      h = dt / steps
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        rest = home[i],
        v = velocity[i],
        w = weights[i]
      if (!w) continue
      // A steady walk creates little drag. It is the acceleration and turn that
      // throw the ends outward, so drive the spring by a change in velocity.
      baseSpeed
        .copy(rest)
        .applyMatrix4(delta)
        .sub(rest)
        .multiplyScalar(-1 / seconds)
      if (reset) {
        v.setScalar(0)
        carried[i].setScalar(0)
      } else {
        v.addScaledVector(tmp.subVectors(carried[i], baseSpeed).clampLength(0, 1.65), 0.48 * w)
        carried[i].copy(baseSpeed)
      }
      const phase = rest.x * 16 + rest.z * 12
      const sway = gust * (0.84 + 0.16 * Math.sin(time * 3 + phase))
      goal
        .copy(rest)
        .addScaledVector(gravity, 0.077 * w)
        .addScaledVector(wind, sway * w)
      if (chest && falls[i] > 0) {
        // The lock drapes over a rotating jacket. At the tips use its local
        // frame, blending back to the comb at ear height.
        tmp
          .copy(pivot)
          .addScaledVector(axis, rest.x)
          .addScaledVector(up, rest.y + 0.132)
          .addScaledVector(front, rest.z)
        goal.addScaledVector(tmp.sub(rest), 0.86 * falls[i])
      }
      if (reset) p.copy(goal)
      // At spawn, some ends begin deep inside the jacket. Settle only the
      // affected section at a fixed step before drawing the first frame.
      const settle = reset && !still && p.y < 0.025 && w > 0.12 && chest
      const tick = settle ? 1 / 120 : h
      for (let pass = 0; pass < (settle ? 20 : 1); pass++) {
        if (settle) last.copy(p)
        for (let j = 0; j < (settle ? 4 : steps); j++) {
          v.multiplyScalar(1 - damping[i] * tick).addScaledVector(
            tmp.subVectors(goal, p),
            stiffness[i] * tick
          )
          p.addScaledVector(v, tick)
        }
        tmp.subVectors(p, goal).clampLength(0, 0.078 * w)
        p.addVectors(goal, tmp)
        // Bend round the parent lock without freely stretching or collapsing.
        const parent = points[i - 1],
          length = lengths[i]
        tmp.subVectors(p, parent)
        if (tmp.lengthSq() > length * length * 1.21) p.copy(parent).add(tmp.setLength(length * 1.1))
        if (w > 0.075 && p.y > 0.002) repel(p, v, skull, 0.081, 0.101, 0.098, tmp)
        if (p.y < 0.025 && w > 0.12) {
          repel(p, v, collar, 0.062, 0.081, 0.072, tmp)
          for (const shoulder of shoulders) repel(p, v, shoulder, 0.109, 0.084, 0.114, tmp)
        }
        if (settle && last.distanceToSquared(p) < 1e-10) break
      }
    }
    // Parallel transport each card's width and shading across the bend so
    // highlights follow the lock rather than remaining painted on the head.
    for (let i = 0; i < points.length; i++) {
      if (!weights[i]) continue
      const j = i % knots === knots - 1 ? i : i + 1
      before.subVectors(home[j], home[i - 1]).normalize()
      after.subVectors(points[j], points[i - 1]).normalize()
      twist.setFromUnitVectors(before, after)
      const k = i * 6
      edge
        .fromArray(vertices, k + 3)
        .sub(home[i])
        .applyQuaternion(twist)
      const p = points[i]
      position.setXYZ(2 * i, p.x - edge.x, p.y - edge.y, p.z - edge.z)
      position.setXYZ(2 * i + 1, p.x + edge.x, p.y + edge.y, p.z + edge.z)
      for (let side = 0; side < 2; side++) {
        tmp.fromArray(baseNormals, k + side * 3).applyQuaternion(twist)
        normal.setXYZ(2 * i + side, tmp.x, tmp.y, tmp.z)
      }
    }
    normal.needsUpdate = true
    position.needsUpdate = true
  }
}
