import {
  BufferAttribute,
  DynamicDrawUsage,
  Matrix4,
  SkinnedMesh,
  Vector3,
  type Object3D,
} from 'three'

type Fibre = {
  start: number
  tip: number
  joint: Object3D
  n: Vector3
  axis: Vector3
  phase: number
  rate: number
  velocity: number
  offset: number
  last: number
}

// One transverse bending mode per solid fibre. Read the end caps from the
// existing triangle mesh so the live player needs no extra GLB attributes.
export function strandFlex(mesh: Object3D | undefined) {
  if (!(mesh instanceof SkinnedMesh) || !mesh.userData.fibres) return
  const {
    attributes: { position, normal, skinWeight, skinIndex },
    index,
  } = mesh.geometry
  if (
    !(position instanceof BufferAttribute) ||
    !(position.array instanceof Float32Array) ||
    !normal ||
    !skinWeight ||
    !skinIndex ||
    !index ||
    position.count > 65535 ||
    position.count % 3 ||
    index.count > 6 * position.count
  )
    return
  const bend = new Float32Array(position.count / 3)
  const fibres: Fibre[] = []
  const tangent = new Vector3()
  let start = 0
  for (let i = 0; i < index.count; i += 3) {
    const tip = index.getX(i)
    if (index.getX(i + 1) !== tip + 1 || index.getX(i + 2) !== tip + 2) continue
    if (tip <= start || tip % 3 || tip + 2 >= position.count) return
    const joint = mesh.skeleton.bones[skinIndex.getZ(tip)]
    if (!joint || !joint.name.startsWith('HairGuide')) return
    // Give the three vertices in each ring the same offset so the strand
    // keeps its taper. The bind weight also protects the full pinned region.
    for (let j = start; j <= tip; j += 3) {
      const s = (j - start) / (tip - start)
      bend[j / 3] = s * s * (1 - skinWeight.getX(j))
    }
    const n = new Vector3().fromBufferAttribute(normal, tip).normalize()
    const axis = new Vector3()
      .fromBufferAttribute(position, tip)
      .sub(tangent.fromBufferAttribute(position, tip - 3))
      .normalize()
      .cross(n)
    const phase = fibres.length * 2.39996
    const rate = 30 + 16 * Math.sin(phase) ** 2 + 60 / (tip - start)
    fibres.push({ start, tip, joint, n, axis, phase, rate, velocity: 0, offset: 0, last: 0 })
    start = tip + 3
  }
  if (start !== position.count || fibres.length !== mesh.userData.fibres) return
  const live = position.array
  const bind = live.slice()
  position.setUsage(DynamicDrawUsage)
  const air = new Vector3()
  const inverse = new Matrix4()
  let moved = false
  return (dt: number, time: number, wind: number, reset: boolean) => {
    if (reset) {
      if (moved) {
        live.set(bind)
        position.needsUpdate = true
      }
      for (const f of fibres) f.velocity = f.offset = f.last = 0
      moved = false
      return
    }
    // Integrate tip lag and turbulent pressure at a bounded substep. The
    // main spring chain has already handled large motion and contact.
    const steps = Math.ceil(dt * 120),
      h = dt / steps
    inverse
      .multiplyMatrices(mesh.skeleton.bones[0].matrixWorld, mesh.skeleton.boneInverses[0])
      .invert()
    air.set(0.35, 0.12, -1).transformDirection(inverse)
    for (const f of fibres) {
      const { joint, n, axis, phase, rate, start, tip } = f
      const q = joint.quaternion
      const swing = q.x * axis.x + q.y * axis.y + q.z * axis.z
      const speed = (swing - f.last) / dt
      f.last = swing
      const gust = wind * n.dot(air) * (0.52 + 0.48 * Math.sin(phase + time * rate * 0.41))
      const drive = gust * 0.32 - Math.min(18, Math.max(-18, speed * 4))
      for (let k = 0; k < steps; k++) {
        f.velocity += (drive - rate * rate * f.offset - 1.04 * rate * f.velocity) * h
        f.offset += f.velocity * h
      }
      const shift = 0.004 * Math.tanh(f.offset / 0.004)
      for (let j = start; j <= tip; j += 3) {
        const scale = shift * bend[j / 3]
        for (let k = j * 3; k < j * 3 + 9; k += 3) {
          live[k] = bind[k] + scale * n.x
          live[k + 1] = bind[k + 1] + scale * n.y
          live[k + 2] = bind[k + 2] + scale * n.z
        }
      }
    }
    moved = true
    position.needsUpdate = true
  }
}
