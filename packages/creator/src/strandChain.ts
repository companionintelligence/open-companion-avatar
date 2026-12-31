type Fibre = {
  first: number
  tip: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  phase: number
  rate: number
  turn2: number
}

// One particle per triangular ring. Work in groom coordinates before skinning
// so the existing guide bones can carry the larger locks around the body.
// Every free ring has its own displacement and velocity even on shared guides.
export function strandChain(
  live: Float32Array,
  index: ArrayLike<number>,
  count: number,
  wisp: boolean,
  pinnedWeight: (vertex: number) => number,
  validTip: (vertex: number) => boolean,
) {
  const vertices = live.length / 3
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    vertices > 65535 ||
    vertices % 3 ||
    index.length > 6 * vertices ||
    index.length % 3
  )
    return
  const bind = live.slice()
  const rings = vertices / 3
  const edge = new Float32Array(3 * rings)
  const offset = new Float32Array(3 * rings)
  const velocity = new Float32Array(3 * rings)
  const length2 = new Float64Array(rings)
  const freedom = new Float32Array(rings)
  const fibres: Fibre[] = []
  const centre = (k: number) => (bind[k] + bind[k + 3] + bind[k + 6]) / 3
  // End caps delimit the strands in both freshly generated and loaded GLBs.
  // A ring's first vertex index also addresses its XYZ particle in the arrays.
  let start = 0
  for (let i = 0; i < index.length; i += 3) {
    const tip = index[i]
    if (index[i + 1] !== tip + 1 || index[i + 2] !== tip + 2) continue
    if (tip <= start || tip % 3 || tip + 2 >= vertices || !validTip(tip)) return
    let first = start + 3
    let length = 0
    for (let j = first; j <= tip; j += 3) {
      const k = j / 3
      const free = 1 - pinnedWeight(j)
      if (free === 0) {
        // Long locks have an extended rigid section above the cheek.
        first = j + 3
        length = 0
      } else {
        for (let l = 0; l < 3; l++) edge[j + l] = centre(3 * j + l) - centre(3 * j + l - 9)
        length2[k] = edge[j] ** 2 + edge[j + 1] ** 2 + edge[j + 2] ** 2
        length += Math.sqrt(length2[k])
        freedom[k] = (free * (j - start)) / (tip - start)
      }
    }
    const phase = fibres.length * 2.39996 + (wisp ? 1.53 : 0)
    const rate = 24 + 11 * Math.sin(phase) ** 2 + 7 / (1 + 22 * length)
    // Keep cumulative bends within 4 mm. The tightest curl has a chord
    // bound of 0.12, with projection amplifying by at most 1 / 0.88.
    const turn2 = Math.min(0.12, 0.0035 / Math.max(1e-6, length)) ** 2
    fibres.push({
      first,
      tip,
      x: centre(3 * tip),
      y: centre(3 * tip + 1),
      z: centre(3 * tip + 2),
      vx: 0,
      vy: 0,
      vz: 0,
      phase,
      rate,
      turn2,
    })
    start = tip + 3
  }
  if (start !== vertices || fibres.length !== count) return
  const airLength = Math.hypot(0.35, 0.12, 1)
  const acrossLength = Math.hypot(1, 0.35)
  const previous = new Float64Array(16)
  const change = new Float64Array(16)
  let moved = false,
    fresh = true
  function restore() {
    if (!moved) return false
    live.set(bind)
    offset.fill(0)
    velocity.fill(0)
    for (const f of fibres) f.vx = f.vy = f.vz = 0
    moved = false
    return true
  }

  return (
    dt: number,
    time: number,
    wind: number,
    reset: boolean,
    motion: number,
    pose: ArrayLike<number>,
  ) => {
    // The pose maps the bind coordinates of the head to the host world.
    // Map air currents and head acceleration back to local orthogonal axes.
    const scale2 = pose[0] ** 2 + pose[1] ** 2 + pose[2] ** 2
    if (reset || fresh || !(dt > 0 && dt <= 0.2) || !(scale2 > 1e-12)) {
      previous.set(pose)
      fresh = !(scale2 > 1e-12)
      return restore()
    }
    if (dt < 1e-6) return false
    let settled = wind === 0
    for (let i = 0; i < 16; i++) {
      change[i] = previous[i] - pose[i]
      previous[i] = pose[i]
      if (change[i] !== 0) settled = false
    }
    if (settled && !moved) return false
    const scale = Math.sqrt(scale2)
    const air = (i: number) =>
      (0.35 * pose[i] + 0.12 * pose[i + 1] - pose[i + 2]) / (scale * airLength)
    const across = (i: number) => (pose[i] + 0.35 * pose[i + 2]) / (scale * acrossLength)
    const ax = air(0),
      ay = air(4),
      az = air(8)
    const bx = across(0),
      by = across(4),
      bz = across(8)
    // Up to twelve bounded integration steps even on a stalled frame.
    const steps = Math.ceil(dt * 60 - 1e-9) || 1
    const h = dt / steps
    for (const f of fibres) {
      const { first, tip, phase, rate, turn2, x: tx, y: ty, z: tz } = f
      // Sample the moving frame at each relaxed tip, capturing head turns
      // even if the centre of the skull stays completely still.
      const dx = change[0] * tx + change[4] * ty + change[8] * tz + change[12]
      const dy = change[1] * tx + change[5] * ty + change[9] * tz + change[13]
      const dz = change[2] * tx + change[6] * ty + change[10] * tz + change[14]
      const vx = (pose[0] * dx + pose[1] * dy + pose[2] * dz) / (dt * scale2)
      const vy = (pose[4] * dx + pose[5] * dy + pose[6] * dz) / (dt * scale2)
      const vz = (pose[8] * dx + pose[9] * dy + pose[10] * dz) / (dt * scale2)
      const impulse =
        0.13 *
        motion *
        Math.min(1, 1.5 / Math.sqrt((vx - f.vx) ** 2 + (vy - f.vy) ** 2 + (vz - f.vz) ** 2))
      const ix = (vx - f.vx) * impulse,
        iy = (vy - f.vy) * impulse,
        iz = (vz - f.vz) * impulse
      f.vx = vx
      f.vy = vy
      f.vz = vz
      const damping = 1 / (1 + 1.45 * rate * h)
      const spring = rate * rate * h
      for (let step = 0; step < steps; step++) {
        const t = time - (steps - 1 - step) * h
        const pressure = wind * h * (0.31 + 0.17 * Math.sin(phase + t * rate * 0.41))
        const eddy = wind * h * 0.19 * Math.cos(phase + t * rate * 0.54)
        const fx = pressure * ax + (step ? 0 : ix)
        const fy = pressure * ay + (step ? 0 : iy)
        const fz = pressure * az + (step ? 0 : iz)
        for (let j = first; j <= tip; j += 3) {
          const k = j / 3
          const ox = offset[j],
            oy = offset[j + 1],
            oz = offset[j + 2]
          const px = offset[j - 3],
            py = offset[j - 2],
            pz = offset[j - 1]
          const free = freedom[k]
          const side = eddy * free
          // Shape memory preserves the authored curl. Neighbour coupling
          // propagates local drag down the shaft without a dense solve.
          let x =
            ox -
            px +
            h * damping * (velocity[j] + free * (fx + side * bx) + spring * (0.45 * px - ox))
          let y =
            oy -
            py +
            h * damping * (velocity[j + 1] + free * (fy + side * by) + spring * (0.45 * py - oy))
          let z =
            oz -
            pz +
            h * damping * (velocity[j + 2] + free * (fz + side * bz) + spring * (0.45 * pz - oz))
          const d2 = x * x + y * y + z * z
          const limit = length2[k] * turn2
          if (d2 > limit) {
            const w = Math.sqrt(limit / d2)
            x *= w
            y *= w
            z *= w
          }
          // Project outward from the fixed follicle. Each child keeps its
          // exact relaxed distance from its already constrained predecessor.
          const ex = edge[j],
            ey = edge[j + 1],
            ez = edge[j + 2]
          const norm = (ex + x) ** 2 + (ey + y) ** 2 + (ez + z) ** 2
          const scale = norm > 0 ? Math.sqrt(length2[k] / norm) : 1
          x = px + (ex + x) * scale - ex
          y = py + (ey + y) * scale - ey
          z = pz + (ez + z) * scale - ez
          velocity[j] = (x - ox) / h
          velocity[j + 1] = (y - oy) / h
          velocity[j + 2] = (z - oz) / h
          offset[j] = x
          offset[j + 1] = y
          offset[j + 2] = z
        }
      }
      // Translate each triangle as a unit, retaining its radius and taper.
      for (let j = first; j <= tip; j += 3) {
        if (
          settled &&
          (offset[j] ** 2 + offset[j + 1] ** 2 + offset[j + 2] ** 2 > 1e-16 ||
            velocity[j] ** 2 + velocity[j + 1] ** 2 + velocity[j + 2] ** 2 > 1e-12)
        )
          settled = false
        for (let k = j * 3; k < j * 3 + 9; k += 3) {
          live[k] = bind[k] + offset[j]
          live[k + 1] = bind[k + 1] + offset[j + 1]
          live[k + 2] = bind[k + 2] + offset[j + 2]
        }
      }
    }
    moved = true
    if (settled) return restore()
    return true
  }
}
