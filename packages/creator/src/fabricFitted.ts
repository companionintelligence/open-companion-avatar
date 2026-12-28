import { MathUtils, Matrix4, Vector3, type BufferGeometry, type SkinnedMesh } from 'three'

// Camera charts duplicate vertices. Simulating those triangles as independent
// panels pulls apart the UV seams. Fit closed rings to transverse measurements
// in bind space, then extend displacement (never absolute position) from these
// welded shells to every render vertex. This preserves detail and UV splits.
type Ring = { x: number; z: number; rx: number; rz: number }
type Shell = { rings: Ring[]; base: number; cols: number; low: number; high: number }
const { clamp, lerp, smoothstep } = MathUtils
const tau = Math.PI * 2

export function fittedShell(mesh: SkinnedMesh, height: number, pins: number[], strength?: number, trim?: SkinnedMesh) {
  const { position } = mesh.geometry.attributes
  const styled = strength !== undefined
  const joints = mesh.skeleton.bones
  const joint = (name: string) => joints.findIndex((b) => b.name === name)
  const spine = ['Hips', 'Spine', 'Spine1', 'Spine2'].map(joint)
  const arm = ['Left', 'Right'].map((side) => [joint(side + 'Arm'), joint(side + 'ForeArm')])
  if ([...spine, ...arm.flat()].includes(-1)) return
  // The authored biped has a horizontal T pose. Its armature (rather
  // than the garment nodes) carries the user's height adjustment.
  const bindScale = styled ? (joints[spine[0]].parent?.scale.y ?? 1) : 1
  if (!Number.isFinite(bindScale) || bindScale < 0.1 || bindScale > 10) return
  const sleeveBones = joints.map((b) => /^(Left|Right)(Shoulder|Arm|ForeArm|Hand)$/.test(b.name))
  function armPoint(part: SkinnedMesh, i: number) {
    const { skinIndex, skinWeight } = part.geometry.attributes
    for (let k = 0; k < 4; k++)
      if (skinWeight.getComponent(i, k) > 0 && sleeveBones[skinIndex.getComponent(i, k)]) return true
    return false
  }
  const rest: Vector3[] = [],
    drivers: [number, number, number][] = []
  const indices: number[] = [],
    anchors: number[] = []
  const n = position.count
  let low = 1,
    high = 0
  const cuffs = styled ? [0, 0] : [1, 1]
  const upper = new Uint8Array(n)
  let width = styled ? 0 : 0.109
  for (let i = 0; i < n; i++) {
    const x = position.getX(i) / height,
      y = position.getY(i) / height
    if (styled) {
      if (armPoint(mesh, i)) {
        const side = x > 0 ? 0 : 1
        upper[i] = 1
        cuffs[side] = Math.max(cuffs[side], Math.abs(x))
      } else {
        low = Math.min(low, y)
        high = Math.max(high, y)
        width = Math.max(width, Math.abs(x))
      }
    } else if (Math.abs(x) < 0.11) {
      low = Math.min(low, y)
      high = Math.max(high, y)
    } else if (Math.abs(x) > 0.122) {
      const s = x > 0 ? 0 : 1
      cuffs[s] = Math.min(cuffs[s], y)
    }
  }
  if (low < 0.25 || high > 1 || high - low < 0.06) return
  function section(y: number, side: number, band: number) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity
    for (let i = 0; i < n; i++) {
      const horizontal = styled && side !== 0
      if (Math.abs((horizontal ? side * position.getX(i) : position.getY(i)) / height - y) > band) continue
      const x = (horizontal ? position.getY(i) : position.getX(i)) / height,
        z = position.getZ(i) / height
      if (styled ? !!side !== !!upper[i] : side ? x * side < width : Math.abs(x) > width) continue
      minX = Math.min(x, minX)
      maxX = Math.max(x, maxX)
      minZ = Math.min(z, minZ)
      maxZ = Math.max(z, maxZ)
    }
    if (!Number.isFinite(minX)) return
    const x = (minX + maxX) / 2,
      z = (minZ + maxZ) / 2
    const rz = clamp((maxZ - minZ) * 0.47, 0.014, side ? 0.041 : 0.13)
    const rx = clamp((maxX - minX) * 0.47, 0.012, side ? 0.041 : width)
    // Allow sliding at each armhole. The shoulder can touch the trunk,
    // but their triangles must start apart even on merged silhouettes.
    return { x: side && !styled ? side * Math.max(Math.abs(x), width + 0.004 + rx) : x, z, rx, rz }
  }
  function shell(low: number, high: number, side: number) {
    const cols = side ? 8 : 16
    const rows = Math.max(3, Math.ceil((high - low) / 0.034) + 1)
    const band = ((high - low) / (rows - 1)) * 0.7
    const base = rest.length
    const rings: Ring[] = []
    const pair = arm[side === 1 ? 0 : 1]
    const bone = new Matrix4().copy(mesh.skeleton.boneInverses[pair[1]]).invert()
    const elbow = (styled ? Math.abs(bone.elements[12]) : bone.elements[13]) / height
    for (let row = 0; row < rows; row++) {
      const y = lerp(low, high, row / (rows - 1))
      const ring = section(y, side, band) ?? rings[row - 1] ?? { x: side * 0.15, z: 0, rx: 0.03, rz: 0.03 }
      rings.push(ring)
      const t = clamp((y - (styled ? 0.49 : 0.515)) * 12, 0, 3)
      const segment = Math.min(2, Math.floor(t))
      for (let i = 0; i < cols; i++) {
        const a = (i * tau) / cols
        const id = rest.length,
          next = base + row * cols + ((i + 1) % cols)
        const p = new Vector3(ring.x + Math.cos(a) * ring.rx, y, ring.z + Math.sin(a) * ring.rz)
        if (styled && side) p.set(side * y, p.x, p.z)
        rest.push(p.multiplyScalar(height))
        drivers.push(
          side
            ? [pair[0], pair[1], smoothstep(styled ? y - elbow : elbow - y, -0.038, 0.04)]
            : [spine[segment], spine[segment + 1], t - segment]
        )
        if (!side && ((!styled && row === 0) || row === rows - 1)) anchors.push(id)
        if (row) indices.push(id - cols, id, next, next, next - cols, id - cols)
      }
    }
    return { rings, base, cols, low, high }
  }
  const torso = shell(low, high, 0)
  const sleeves = cuffs.map((y, i) => {
    const side = i ? -1 : 1
    if (styled) return y > width + 0.08 ? shell(width + 0.005, y, side) : undefined
    return y < high - 0.065 ? shell(y, high - 0.018, side) : undefined
  })
  // Blend in height and around each ring. Skinning the fine geometry first
  // keeps the scanned binding authoritative, including partial arm weights.
  const total = n + (trim?.geometry.attributes.position.count ?? 0)
  const ids = new Uint16Array(total * 8),
    coeffs = new Float32Array(ids.length)
  function bind(k: number, s: Shell, x: number, y: number, z: number, weight: number) {
    const { rings, base, cols, low, high } = s
    const t = clamp((y - low) / (high - low), 0, 1) * (rings.length - 1)
    const row = Math.min(rings.length - 2, Math.floor(t))
    for (let j = 0; j <= 1; j++) {
      const ring = rings[row + j]
      const u = cols * (1 + Math.atan2((z - ring.z) / ring.rz, (x - ring.x) / ring.rx) / tau)
      const cell = Math.floor(u)
      const v = weight * (j ? t - row : 1 - (t - row))
      for (let a = 0; a <= 1; a++) {
        ids[k] = base + (row + j) * cols + ((cell + a) % cols)
        coeffs[k++] = v * (a ? u - cell : 1 - (u - cell))
      }
    }
  }
  // Feather against seam positions, including duplicates on other charts.
  // Cap crowded cells (e.g. malformed scans with coincident pins) by
  // pinning the cell and using its bounds for the adjacent region.
  const bin = 0.021 * height
  const cells = new Map<number, Vector3[]>()
  const key = (x: number, y: number, z: number) => x + 256 * y + 65536 * z
  for (const i of pins) {
    const p = new Vector3().fromBufferAttribute(position, i)
    const k = key(Math.floor(p.x / bin), Math.floor(p.y / bin), Math.floor(p.z / bin))
    const list = cells.get(k) ?? []
    if (list.length <= 64) list.push(p)
    cells.set(k, list)
  }
  const point = new Vector3()
  for (let i = 0; i < total; i++) {
    const part = i < n ? mesh : trim!
    const vertex = i < n ? i : i - n
    point.fromBufferAttribute(part.geometry.attributes.position, vertex)
    if (styled) {
      const { x, y, z } = point.divideScalar(height)
      if (y < low - 0.004) continue
      const sleeve = sleeves[x > 0 ? 0 : 1]
      if (sleeve && armPoint(part, vertex)) {
        // Feather the shoulder into the torso. The cuff and its trim
        // receive the same angular weights, ending before the fingers.
        const u = Math.abs(x)
        const gain =
          smoothstep(u, sleeve.low - 0.045, sleeve.low + 0.018) *
          (1 - smoothstep(u, sleeve.high + 0.003, sleeve.high + 0.012))
        bind(i * 8, sleeve, y, u, z, gain * strength)
      } else {
        const gain = 1 - smoothstep(y, high - 0.065, high - 0.005)
        bind(i * 8, torso, x, y, z, gain * strength)
      }
      continue
    }
    const gx = Math.floor(point.x / bin),
      gy = Math.floor(point.y / bin),
      gz = Math.floor(point.z / bin)
    let distance = bin * bin
    for (let a = gx - 1; a <= gx + 1; a++)
      for (let b = gy - 1; b <= gy + 1; b++)
        for (let c = gz - 1; c <= gz + 1; c++) {
          const near = cells.get(key(a, b, c))
          if (!near) continue
          if (near.length <= 64) {
            for (const p of near) distance = Math.min(distance, point.distanceToSquared(p))
          } else {
            const dx = point.x - clamp(point.x, a * bin, (a + 1) * bin)
            const dy = point.y - clamp(point.y, b * bin, (b + 1) * bin)
            const dz = point.z - clamp(point.z, c * bin, (c + 1) * bin)
            distance = Math.min(distance, dx * dx + dy * dy + dz * dz)
          }
        }
    const { x, y, z } = point.divideScalar(height)
    const s = sleeves[x > 0 ? 0 : 1]
    const mix = s ? smoothstep(Math.abs(x), 0.09, 0.138) : 0
    const gain = smoothstep(Math.sqrt(distance), 0, bin)
    if (mix < 1) bind(i * 8, torso, x, y, z, (1 - mix) * gain)
    if (s && mix) bind(i * 8 + 4, s, x, y, z, mix * gain)
  }

  const matrices = joints.map(() => new Matrix4())
  const hems = joints.flatMap((j, i) => (styled && /^Hem_/.test(j.name) ? [i] : []))
  const world = new Matrix4()
  const lateral = new Vector3()
  function targets(out: Vector3[], offset: number) {
    world.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
    for (let i = 0; i < matrices.length; i++)
      matrices[i]
        .multiplyMatrices(joints[i].matrixWorld, mesh.skeleton.boneInverses[i])
        .multiply(mesh.bindMatrix)
        .premultiply(world)
    // The analytic hem guides are the ordinary GLB / VRM fallback. A
    // solver takes over that motion while keeping true thigh influences.
    for (const i of hems) matrices[i].copy(matrices[spine[0]])
    for (let i = 0; i < rest.length; i++) {
      const [a, b, t] = drivers[i]
      point.copy(rest[i]).applyMatrix4(matrices[b])
      out[i + offset].copy(rest[i]).applyMatrix4(matrices[a]).lerp(point, t)
    }
    // A clip may already have the arms against the body at time zero. A
    // swept test cannot infer the original sides of intersecting triangles.
    // Give each sleeve guide a separate side of the torso. Translate the
    // whole guide to preserve its shape. This correction never translates
    // the measured render skin and is released as the arm swings out.
    const chest = matrices[spine[3]]
    const separation = 0.003 * height * chest.getMaxScaleOnAxis()
    for (let i = 0; i < sleeves.length; i++) {
      const s = sleeves[i]
      if (!s) continue
      lateral.set(i ? -1 : 1, 0, 0).transformDirection(chest)
      let body = -Infinity,
        inner = Infinity
      for (let j = 0; j < torso.cols * torso.rings.length; j++) body = Math.max(body, out[offset + j].dot(lateral))
      const end = s.base + s.cols * s.rings.length
      for (let j = s.base; j < end; j++) inner = Math.min(inner, out[offset + j].dot(lateral))
      if (inner < body + separation) {
        for (let j = s.base; j < end; j++) out[offset + j].addScaledVector(lateral, body + separation - inner)
      }
    }
  }

  const displacement = rest.map(() => new Vector3())
  const axis = new Vector3()
  function draw(
    geometry: BufferGeometry,
    start: number,
    p: Vector3[],
    target: Vector3[],
    local: Matrix4,
    trimGeometry?: BufferGeometry
  ) {
    for (let i = 0; i < rest.length; i++) displacement[i].subVectors(p[start + i], target[start + i])
    for (const m of matrices) m.premultiply(local)
    for (const d of displacement) d.applyMatrix4(local).sub(axis.setFromMatrixPosition(local))
    transfer(mesh, geometry, 0)
    if (trim && trimGeometry) transfer(trim, trimGeometry, n)
  }
  const transfer = fittedTransfer(matrices, displacement, ids, coeffs)
  return { rest, indices, anchors, targets, draw, trim, bindScale }
}

export function fittedTransfer(
  matrices: Matrix4[],
  displacement: Vector3[],
  ids: Uint16Array,
  coeffs: Float32Array,
  normalDelta?: Vector3[]
) {
  const point = new Vector3(),
    axis = new Vector3()
  return function transfer(part: SkinnedMesh, geometry: BufferGeometry, offset: number) {
    const { position, normal, skinWeight, skinIndex } = part.geometry.attributes
    const { position: pos, normal: normals } = geometry.attributes
    // Batched skinning avoids four matrix products per render vertex. The
    // original normal field is smooth across charts, unlike recomputed normals.
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i)
      const a = normal.getX(i),
        b = normal.getY(i),
        c = normal.getZ(i)
      point.set(0, 0, 0)
      axis.set(0, 0, 0)
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i, j)
        if (!w) continue
        const m = matrices[skinIndex.getComponent(i, j)].elements
        point.x += w * (x * m[0] + y * m[4] + z * m[8] + m[12])
        point.y += w * (x * m[1] + y * m[5] + z * m[9] + m[13])
        point.z += w * (x * m[2] + y * m[6] + z * m[10] + m[14])
        axis.x += w * (a * m[0] + b * m[4] + c * m[8])
        axis.y += w * (a * m[1] + b * m[5] + c * m[9])
        axis.z += w * (a * m[2] + b * m[6] + c * m[10])
      }
      for (let k = (offset + i) * 8; k < (offset + i + 1) * 8; k++)
        if (coeffs[k]) {
          point.addScaledVector(displacement[ids[k]], coeffs[k])
          if (normalDelta) axis.addScaledVector(normalDelta[ids[k]], coeffs[k])
        }
      pos.setXYZ(i, point.x, point.y, point.z)
      axis.normalize()
      normals.setXYZ(i, axis.x, axis.y, axis.z)
    }
    normals.needsUpdate = true
    pos.needsUpdate = true
  }
}
