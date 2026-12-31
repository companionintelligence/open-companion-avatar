import { CatmullRomCurve3, MathUtils, Vector3 } from 'three'
import type { Surface } from './scanSurface'
import { nailProfile } from './scanHandProfile'

// Find the connected component beyond the wrist plane. Testing only
// distance to a plane would also cut off the legs and the opposite hand.
function wristLoop(surface: Surface, origin: Vector3, axis: Vector3) {
  const { positions, indices } = surface
  const n = positions.length / 3
  const parents = new Int32Array(n).fill(-1)
  const distance = new Float32Array(n)
  function find(i: number) {
    while (parents[i] >= 0) i = parents[i]
    return i
  }
  const point = new Vector3()
  const target = origin.clone().addScaledVector(axis, 0.018)
  let seed = -1,
    best = 0.059
  for (let i = 0; i < n; i++) {
    point.fromArray(positions, 3 * i)
    const d = point.distanceTo(target)
    distance[i] = point.sub(origin).dot(axis)
    if (distance[i] > 0 && d < best) {
      seed = i
      best = d
    }
  }
  if (seed < 0) return
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1]
    if (distance[a] <= 0 || distance[b] <= 0) continue
    let first = find(a),
      second = find(b)
    if (first === second) continue
    if (parents[first] > parents[second]) [first, second] = [second, first]
    parents[first] += parents[second]
    parents[second] = first
  }
  const root = find(seed)
  if (-parents[root] < 20) return
  const vertices: number[] = [],
    faces: number[] = []
  const old = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    if (find(i) === root) {
      if (point.fromArray(positions, i * 3).distanceTo(origin) > 0.29) return
      old[i] = -1
    } else {
      old[i] = vertices.length / 3
      vertices.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
    }
  }
  const firstCut = vertices.length / 3
  const edgePoints = new Map<number, number>()
  const next = new Map<number, number>()
  function cut(a: number, b: number) {
    const key = Math.min(a, b) * n + Math.max(a, b)
    let id = edgePoints.get(key)
    if (id === undefined) {
      const t = distance[a] / (distance[a] - distance[b])
      id = vertices.length / 3
      for (let d = 0; d < 3; d++) vertices.push(MathUtils.lerp(positions[a * 3 + d], positions[b * 3 + d], t))
      edgePoints.set(key, id)
    }
    return id
  }
  // Clip triangles exactly on the wrist plane. The retained oriented
  // edges give a closed, consistently wound starting ring for the palm.
  for (let i = 0; i < indices.length; i += 3) {
    const a = old[indices[i]],
      b = old[indices[i + 1]],
      c = old[indices[i + 2]]
    if (a >= 0 && b >= 0 && c >= 0) {
      faces.push(a, b, c)
      continue
    }
    if (a < 0 && b < 0 && c < 0) continue
    const poly: number[] = []
    for (let k = 0; k < 3; k++) {
      const u = indices[i + k],
        v = indices[i + ((k + 1) % 3)]
      if (old[u] >= 0) poly.push(old[u])
      if (old[u] < 0 !== old[v] < 0) poly.push(cut(u, v))
    }
    for (let k = 2; k < poly.length; k++) faces.push(poly[0], poly[k - 1], poly[k])
    for (let k = 0; k < poly.length; k++) {
      const u = poly[k],
        v = poly[(k + 1) % poly.length]
      if (u >= firstCut && v >= firstCut) next.set(v, u)
    }
  }
  if (next.size < 8 || next.size > 180 || edgePoints.size !== next.size) return
  const loop: number[] = []
  let id = firstCut
  do {
    if (!next.has(id) || loop.length >= next.size || point.fromArray(vertices, id * 3).distanceTo(origin) > 0.097)
      return
    loop.push(id)
    id = next.get(id)!
  } while (id !== firstCut)
  if (loop.length !== next.size) return
  return { vertices, faces, loop, old }
}

// Loft the palm from the scan's open wrist. Each digit shares the exact
// opening in the palm, including the webbing between adjacent knuckles.
export function fitPalm(
  surface: Surface,
  hand: Vector3[],
  elbow: Vector3,
  radii: number[][],
  side: number,
  moving = false
) {
  const wrist = hand[0]
  const along = hand[9].clone().sub(wrist).normalize()
  const across = hand[17].clone().sub(hand[5]).projectOnPlane(along)
  const step = across.length() / 3
  across.normalize()
  const normal = across.clone().cross(along)
  const palm = normal.clone().multiplyScalar(side === 0 ? 1 : -1)
  const arm = wrist.clone().sub(elbow).normalize()
  const axis = arm
    .clone()
    .lerp(along, moving ? 0.2 : 0.45)
    .normalize()
  if (axis.dot(along) < 0.7) return false
  // A moving silhouette can leave small holes, pinches or a missing
  // cuff. For a turning subject, allow a slightly longer transition.
  let patch: ReturnType<typeof wristLoop>
  const offsets = [0.012, 0.02, 0.028, 0.04, 0.055, 0.07]
  for (const offset of moving ? offsets.reverse() : offsets) {
    if (offset > 0.32 * wrist.distanceTo(elbow)) continue
    patch = wristLoop(surface, wrist.clone().addScaledVector(axis, -offset), axis)
    if (patch) break
  }
  if (!patch) return false
  const { vertices, faces, loop } = patch
  // Preserve the first hand when clipping the second wrist. The integer
  // part identifies the measured finger. The fractional part is half the
  // curve parameter and stays below 1 even on the tip.
  const tags: number[] = new Array(vertices.length / 3).fill(0)
  if (surface.fingerTags) for (const [i, j] of patch.old.entries()) if (j >= 0) tags[j] = surface.fingerTags[i]
  const at = (i: number) => new Vector3().fromArray(vertices, i * 3)
  const add = (point: Vector3) => vertices.push(point.x, point.y, point.z) / 3 - 1
  if (moving) {
    // Slight differences between the arm positions in a video can
    // inflate one side of the cuff. Only trim the excess on the local
    // component touching the wrist. Do not move the adjacent hip.
    const eligible = new Uint8Array(vertices.length / 3)
    const delta = new Vector3()
    for (let i = 0; i < eligible.length; i++) {
      delta.fromArray(vertices, i * 3).sub(wrist)
      const d = -delta.dot(arm)
      if (d >= 0 && d < 0.15 && delta.lengthSq() - d * d < 0.108 ** 2) eligible[i] = 1
    }
    const neighbors = new Map<number, number[]>()
    for (let i = 0; i < faces.length; i++) {
      const a = faces[i],
        b = faces[i % 3 === 2 ? i - 2 : i + 1]
      if (!eligible[a] || !eligible[b]) continue
      if (!neighbors.has(a)) neighbors.set(a, [])
      neighbors.get(a)!.push(b)
    }
    const depth = normal.clone().projectOnPlane(arm).normalize()
    const span = depth.clone().cross(arm)
    const reached = new Set(loop)
    for (const id of reached) {
      for (const j of neighbors.get(id) ?? []) reached.add(j)
      const p = at(id)
      delta.subVectors(p, wrist)
      const d = -delta.dot(arm)
      const width = Math.max(0.029, 1.52 * step) + 0.122 * d
      const thickness = Math.max(0.021, 0.99 * step) + 0.144 * d
      const r = Math.hypot(delta.dot(depth) / thickness, delta.dot(span) / width)
      if (r <= 1) continue
      const amount = 0.94 * (1 - MathUtils.smoothstep(d, 0.068, 0.15))
      p.addScaledVector(delta.projectOnPlane(arm), amount * (1 / r - 1)).toArray(vertices, 3 * id)
    }
  }
  const tau = Math.PI * 2
  const transition: number[] = []
  // The two rings have different sampling densities. Match their angle
  // at the thumb, then resample by arc length to handle irregular cuffs.
  function cuff(first: number[]) {
    const center = loop.reduce((sum, i) => sum.add(at(i)), new Vector3()).divideScalar(loop.length)
    const angleAt = (p: Vector3) => Math.atan2(p.dot(normal), p.dot(across))
    const start = angleAt(at(first[0]).sub(wrist))
    const alignment = loop.map((i) => Math.cos(start - angleAt(at(i).sub(center))))
    const shift = alignment.indexOf(Math.max(...alignment))
    const ids = loop.slice(shift).concat(loop.slice(0, shift))
    const length = [0]
    for (const [i, id] of ids.entries()) length.push(length[i] + at(id).distanceTo(at(ids[(i + 1) % ids.length])))
    const phase = length.map((value) => value / length.at(-1)!)
    const steps = Math.max(3, Math.ceil(center.distanceTo(wrist) / 0.011))
    let next = first
    for (let step = steps - 1; step > 0; step--) {
      let i = 0
      const ring = first.map((id, j) => {
        const t = j / first.length
        while (i < ids.length - 1 && phase[i + 1] <= t) i++
        const base = at(ids[i]).lerp(
          at(ids[(i + 1) % ids.length]),
          (t - phase[i]) / Math.max(phase[i + 1] - phase[i], 1e-9)
        )
        // Ease each profile from the forearm direction into the palm.
        // A straight loft leaves two visible hard rings on a bent wrist.
        // Limit the tangents where the inner bend has very little room.
        const end = at(id)
        const span = Math.max(0, end.clone().sub(base).dot(axis))
        const f = step / steps
        const bend = MathUtils.smoothstep(span, 0.003, 0.028)
        return add(
          base
            .lerp(end, MathUtils.lerp(f, f * f * (3 - 2 * f), bend))
            .addScaledVector(arm, bend * span * f * (1 - f) ** 2)
            .addScaledVector(along, -bend * span * f * f * (1 - f))
        )
      })
      transition.push(...ring)
      connect(ring, next)
      next = ring
    }
    let i = 0,
      j = 0
    while (i < ids.length || j < next.length) {
      const a = ids[i % ids.length],
        b = next[j % next.length]
      if (j === next.length || (i < ids.length && phase[i + 1] <= (j + 1) / next.length)) {
        i++
        faces.push(a, ids[i % ids.length], b)
      } else {
        j++
        faces.push(a, next[j % next.length], b)
      }
    }
  }
  function connect(a: number[], b: number[], thumb = false) {
    for (let i = 0; i < a.length; i++) {
      if (thumb && (i >= 32 || i === 0)) continue
      const j = (i + 1) % a.length
      faces.push(a[i], a[j], b[i], a[j], b[j], b[i])
    }
  }
  const palmFaces = faces.length
  const layers: number[][] = []
  for (const t of [0.07, 0.19, 0.39, 0.62, 0.76, 0.88, 0.96, 1]) {
    const ring: number[] = []
    for (let j = 0; j < 34; j++) {
      const k = j <= 16 ? j : 33 - j
      const alpha = Math.PI - (tau * (j + 0.5)) / 34
      const start = wrist
        .clone()
        .addScaledVector(across, 1.46 * step * Math.cos(alpha))
        .addScaledVector(normal, 0.88 * step * Math.sin(alpha))
      const span = k / 4 - 0.5
      const f = MathUtils.clamp(Math.floor(span), 0, 2)
      const end = hand[5 + 4 * f].clone().lerp(hand[9 + 4 * f], span - f)
      const palmar = j <= 16 === (side === 0)
      const ridge = Math.sin((k * Math.PI) / 4) ** 2
      const size = MathUtils.lerp(radii[1 + f][0], radii[2 + f][0], span - f)
      end.addScaledVector(normal, (j <= 16 ? 1 : -1) * size * (0.65 + 0.36 * ridge))
      // The skin between adjacent fingers extends farther on the palm.
      if (k > 0 && k < 16) end.addScaledVector(along, (1 - ridge) * (palmar ? 0.005 : -0.0015))
      const point = start.lerp(end, t)
      const swell = Math.sin(t * Math.PI)
      // A fuller heel beneath the thumb, shallow central hollow and a
      // smaller pad along the little finger. Blend the thumb opening
      // into the measured metacarpal instead of a sharp side branch.
      const thumb = Math.exp(-((k / 4.2) ** 2))
      const heel = Math.exp(-(((16 - k) / 3.9) ** 2))
      const pad = palmar ? 0.08 + 0.48 * thumb + 0.35 * heel : 0.2 + 0.085 * ridge * t
      point.addScaledVector(normal, pad * step * Math.sin(alpha) * swell)
      point.addScaledVector(across, step * swell * (0.11 * heel - 0.16 * thumb))
      point.lerp(hand[1].clone().lerp(hand[2], 0.39), thumb * swell * 0.18)
      if (!palmar) point.addScaledVector(palm, -ridge * size * 0.17 * Math.exp(-(((t - 0.91) / 0.12) ** 2)))
      ring.push(add(point))
    }
    if (!layers.length) cuff(ring)
    else connect(layers.at(-1)!, ring, layers.length === 2 || layers.length === 3)
    layers.push(ring)
  }
  function digit(base: number[], first: number) {
    const id = (first - 1) / 4
    const tag = 1 + id + 5 * side
    let along = 0
    const [proximal, middle, distal] = radii[id]
    const start = base.reduce((sum, i) => sum.add(at(i)), new Vector3()).divideScalar(base.length)
    const curve = new CatmullRomCurve3([start, ...hand.slice(first + 1, first + 4)])
    const radial = at(base[0]).sub(start)
    let previous = base
    // A thumb rotates towards the index finger. Other pads face the palm.
    const pad = id ? palm : hand[8].clone().sub(hand[4]).normalize().lerp(palm, 0.42).normalize()
    // Keep each section perpendicular to the measured curve. Transport
    // the radial frame as the finger bends and rotate the section's
    // flatter surface towards the back of the hand.
    function section(center: Vector3, tangent: Vector3, r: number, tip: number, joint: number, transition = 1) {
      radial.projectOnPlane(tangent).normalize()
      const around = radial.clone().cross(tangent)
      const inward = pad.clone().projectOnPlane(tangent).normalize()
      const ring = Array.from({ length: base.length * 2 }, (_, i) => {
        const a = (-i * tau) / (base.length * 2)
        const offset = radial.clone().multiplyScalar(Math.cos(a)).addScaledVector(around, Math.sin(a))
        const facing = offset.dot(inward)
        // Flatten the nail bed, round the finger pulp and make the
        // knuckle more prominent dorsally than on the flexor side.
        const nail = MathUtils.smoothstep(-facing, 0.55, 0.95)
        const shape = (0.16 * nail + 0.085 * Math.max(0, facing)) * tip - joint * (0.045 + 0.07 * Math.max(0, -facing))
        const crease = Math.exp(-(((along - 1 / 3) / 0.019) ** 2)) + 0.82 * Math.exp(-(((along - 2 / 3) / 0.019) ** 2))
        // Shallow flexion folds on the pad side and a gently raised nail
        // plate above the flattened bed on the last phalanx.
        const fold = crease * MathUtils.smoothstep(facing, 0.3, 0.92)
        const { bed, cuticle } = nailProfile(3 * along - 2, -facing, id === 0)
        offset.addScaledVector(inward, shape - 0.057 * fold - 0.056 * bed + 0.015 * cuticle).multiplyScalar(r)
        // Ease the irregular outline of the palm into each round digit.
        // A direct jump can fold the first thumb ring back on itself.
        if (transition < 1) {
          const k = i >> 1
          const origin = at(base[k])
          if (i % 2) origin.lerp(at(base[(k + 1) % base.length]), 0.5)
          offset.lerp(origin.sub(start), 1 - transition)
        }
        const vertex = add(center.clone().add(offset))
        tags[vertex] = tag + along * 0.5
        return vertex
      })
      if (previous === base) {
        // Double the loop resolution without splitting the shared web.
        for (let i = 0; i < base.length; i++) {
          const j = (i + 1) % base.length,
            mid = ring[i * 2 + 1]
          faces.push(base[i], base[j], mid, base[j], ring[j * 2], mid, base[i], mid, ring[i * 2])
        }
      } else connect(previous, ring)
      previous = ring
    }
    for (const t of [
      0.08,
      0.16,
      0.24,
      0.29,
      0.316,
      1 / 3,
      0.35,
      0.38,
      0.45,
      0.53,
      0.6,
      0.641,
      2 / 3,
      0.692,
      0.72,
      0.746,
      0.78
    ]) {
      along = t
      const joint = Math.exp(-(((t - 1 / 3) / 0.075) ** 2)) + 0.78 * Math.exp(-(((t - 2 / 3) / 0.058) ** 2))
      const r =
        t < 0.5
          ? MathUtils.lerp(proximal, middle, MathUtils.smoothstep(t, 0.14, 0.5))
          : MathUtils.lerp(middle, distal, MathUtils.smoothstep(t, 0.5, 0.79))
      const root = id === 0 ? 1 + 0.23 * (1 - MathUtils.smoothstep(t, 0.04, 0.44)) : 1
      // Guard close or touching digits. The direction comes from the
      // measurement even when the silhouette cannot resolve the gap.
      let limit = Infinity
      for (const other of [first - 4, first + 4]) {
        if (id === 0 || other < 5 || other > 17) continue
        const k = Math.floor(3 * t),
          u = 3 * t - k
        const p = hand[other + k].clone().lerp(hand[other + k + 1], u)
        limit = Math.min(limit, 0.484 * p.distanceTo(curve.getPoint(t)))
      }
      section(
        curve.getPoint(t),
        curve.getTangent(t),
        Math.min(limit, r * root * (1 + 0.067 * joint)),
        MathUtils.smoothstep(t, 0.64, 0.8),
        joint,
        MathUtils.smoothstep(t, 0, id === 0 ? 0.34 : 0.21)
      )
    }
    // End in a broad elliptical pad. Its depth can be shorter than
    // the radius for a foreshortened distal phalanx.
    const tangent = curve.getTangent(1)
    const depth = Math.min(0.76 * distal, 0.79 * curve.getPoint(0.78).distanceTo(curve.getPoint(1)))
    const center = curve
      .getPoint(1)
      .addScaledVector(tangent, -depth)
      .addScaledVector(pad, 0.075 * distal)
    for (const a of [0, 0.34, 0.67, 0.99, 1.29]) {
      along = 0.81 + 0.19 * Math.sin(a)
      section(center.clone().addScaledVector(tangent, depth * Math.sin(a)), tangent, distal * 0.98 * Math.cos(a), 1, 0)
    }
    const tip = add(center.addScaledVector(tangent, depth))
    tags[tip] = tag + 0.5
    for (let i = 0; i < previous.length; i++) faces.push(previous[i], previous[(i + 1) % previous.length], tip)
  }
  const thumb = [32, 33, 0, 1].map((j) => layers[1][j])
  thumb.push(layers[2][1], ...[1, 0, 33, 32].map((j) => layers[3][j]), layers[2][32])
  const thumbStart = vertices.length / 3
  digit(thumb, 1)
  const edge = layers.at(-1)!
  for (let d = 0; d < 4; d++) {
    const top = Array.from({ length: 5 }, (_, i) => 4 * d + i)
    digit([...top.map((j) => edge[j]), ...top.reverse().map((j) => edge[33 - j])], 5 + d * 4)
  }
  // Round the thumb web and the step where the first ring meets the
  // wrist. Keep the measured knuckles, tips and scan boundary fixed.
  // The opposite edges of a bent thumb can be very close, so average
  // along the oriented mesh rather than using nearby points in space.
  const web = new Map<number, number[]>()
  for (const id of transition) web.set(id, [])
  for (const [j, ring] of layers.slice(0, 5).entries()) {
    for (const [k, id] of ring.entries()) if (!j || k <= 4 || k >= 29) web.set(id, [])
  }
  for (let id = thumbStart; id < vertices.length / 3 && tags[id] < 1 + 5 * side + 0.13; id++) web.set(id, [])
  for (let i = palmFaces; i < faces.length; i++) web.get(faces[i])?.push(faces[i % 3 === 2 ? i - 2 : i + 1])
  for (let pass = 0; pass < 3; pass++) {
    const next = new Map<number, Vector3>()
    for (const [i, ring] of web) {
      if (!ring.length) continue
      const p = at(i)
      const offset = ring
        .reduce((sum, k) => sum.add(at(k)), new Vector3())
        .divideScalar(ring.length)
        .sub(p)
      next.set(i, p.add(offset.multiplyScalar(0.43).clampLength(0, 0.0016)))
    }
    for (const [id, p] of next) p.toArray(vertices, 3 * id)
  }
  surface.positions = new Float32Array(vertices)
  surface.indices = new Uint32Array(faces)
  surface.fingerTags = Float32Array.from(tags, (t) => t ?? 0)
  return true
}
