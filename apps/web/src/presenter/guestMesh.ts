type Point = { x: number; y: number; z: number }
type Edge = { start: number; end: number }
type Speech = { open: number; round: number; wide: number; speaking?: boolean }

// MediaPipe's face oval, the two rows of each eyelid, and the inner lip.
// The face tessellation deliberately leaves the eyes and mouth hollow.
const rim = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149,
  150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]
const eyes = [
  [
    [33, 246, 161, 160, 159, 158, 157, 173, 133],
    [33, 7, 163, 144, 145, 153, 154, 155, 133],
  ],
  [
    [263, 466, 388, 387, 386, 385, 384, 398, 362],
    [263, 249, 390, 373, 374, 380, 381, 382, 362],
  ],
]
const upper = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]
const lower = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]
const unit = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => unit(x) ** 2 * (3 - 2 * unit(x))

// Continue the measured surface to a stationary image boundary. Cast rays
// through the contour so motion decays into hair, ears and shoulders.
// Keep a full frame even when a tight crop cuts off the top of the head.
function backdrop(uv: number[], triangles: number[], points: readonly Point[]) {
  const xs = rim.map((i) => points[i].x),
    ys = rim.map((i) => points[i].y)
  const cx = xs.reduce((a, b) => a + b) / xs.length,
    cy = ys.reduce((a, b) => a + b) / ys.length
  const left = Math.min(0, Math.min(...xs) - 0.04),
    right = Math.max(1, Math.max(...xs) + 0.04)
  const top = Math.min(0, Math.min(...ys) - 0.04),
    bottom = Math.max(1, Math.max(...ys) + 0.04)
  function add(x: number, y: number) {
    uv.push(x, y)
    return uv.length / 2 - 1
  }
  const corners = [add(left, top), add(right, top), add(right, bottom), add(left, bottom)]
  const rays = rim.map((i) => {
    const dx = points[i].x - cx,
      dy = points[i].y - cy
    const scale = Math.min(
      dx ? ((dx > 0 ? right : left) - cx) / dx : Infinity,
      dy ? ((dy > 0 ? bottom : top) - cy) / dy : Infinity
    )
    if (!Number.isFinite(scale) || scale < 1) throw Error('Invalid face contour')
    return add(cx + dx * scale, cy + dy * scale)
  })
  const angle = (i: number) => Math.atan2(uv[2 * i + 1] - cy, uv[2 * i] - cx)
  const turn = (a: number, b: number) => (angle(b) - angle(a) + 2 * Math.PI) % (2 * Math.PI)
  rim.forEach((i, k) => {
    const j = (k + 1) % rim.length
    const arc = turn(i, rim[j])
    let prev = rays[k]
    for (const c of corners)
      if (arc < Math.PI && turn(i, c) < arc) {
        triangles.push(i, prev, c)
        prev = c
      }
    triangles.push(i, prev, rays[j], i, rays[j], rim[j])
  })
}

export function guestMesh(points: readonly Point[], edges: readonly Edge[]) {
  if (
    points.length < 468 ||
    points.length > 478 ||
    !edges.length ||
    edges.length % 3 ||
    points.some((p) => ![p.x, p.y, p.z].every(Number.isFinite)) ||
    edges.some((e) => ![e.start, e.end].every((i) => Number.isInteger(i) && i >= 0 && i < points.length))
  )
    throw Error('Invalid face mesh')
  const coords = points.flatMap((p) => [p.x, p.y])
  const indices = edges.map((e) => e.start)
  backdrop(coords, indices, points)
  for (const [top, bottom] of eyes) {
    for (let i = 0; i < top.length - 1; i++) {
      if (top[i] !== bottom[i]) indices.push(top[i], bottom[i], top[i + 1])
      if (top[i + 1] !== bottom[i + 1]) indices.push(top[i + 1], bottom[i], bottom[i + 1])
    }
  }
  const uv = Float32Array.from(coords)
  const triangles = Uint16Array.from(indices)

  // The photographed ear line is the axis for head rotation. Jaw and
  // eyelid controls live in face coordinates so they follow camera roll.
  const a = points[234],
    b = points[454]
  const cx = (a.x + b.x) / 2,
    cy = (a.y + b.y) / 2,
    cz = (a.z + b.z) / 2
  const width = Math.hypot(b.x - a.x, b.y - a.y)
  const mouth = Math.hypot(points[308].x - points[78].x, points[308].y - points[78].y)
  if (width < 0.04 || mouth < 0.005) throw Error('Face too small')
  const cos = (b.x - a.x) / width,
    sin = (b.y - a.y) / width
  const x = points.map((p) => (p.x - cx) * cos + (p.y - cy) * sin)
  const y = points.map((p) => (p.y - cy) * cos - (p.x - cx) * sin)
  const z = points.map((p) => p.z - cz - width * 0.14)
  const mx = (x[78] + x[308]) / 2,
    my = (y[13] + y[14]) / 2

  // Blend a lip opening and a separate horizontal stretch over connected
  // tissue. Only the lower jaw moves the chin. Use mesh distance weights
  // so very thin lip triangles stay together even on a broad smile.
  const jaw = y.map(
    (v, i) =>
      ease((v - my + 0.06 * width) / (0.4 * width)) * (1 - ease((Math.abs(x[i]) / width - 0.2) / 0.34)) * 0.62
  )
  const opening = jaw.slice()
  // Subtract the photographed aperture only during speech. The upper and
  // lower lip arcs then meet on /p/, /b/, /m/ even in a smiling portrait.
  const gap = y[14] - y[13]
  const closure = jaw.map((weight) => weight * gap)
  const stretch = x.map(() => 0)
  const pinned = new Set(rim)
  for (const [row, d] of [
    [upper, -0.2],
    [lower, 0.8],
  ] as const) {
    row.forEach((k, i) => {
      pinned.add(k)
      const t = Math.sin((Math.PI * i) / (row.length - 1))
      opening[k] = t * d + 0.07 * (1 - t)
      closure[k] = (y[lower[i]] - y[upper[i]]) * d
      stretch[k] = 1
    })
  }
  const links = points.map(() => new Map<number, number>())
  for (const { start: i, end: j } of edges) {
    const weight = width / Math.max((0.006 * width) ** 2, (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2)
    links[i].set(j, weight)
    links[j].set(i, weight)
  }
  for (let step = 0; step < 20; step++) {
    links.forEach((neighbors, i) => {
      if (pinned.has(i) || y[i] < my - 0.15 * width) return
      const rest = 6 / width
      let total = rest,
        lift = jaw[i] * rest,
        press = jaw[i] * gap * rest,
        pull = 0
      for (const [j, w] of neighbors) {
        total += w
        lift += opening[j] * w
        press += closure[j] * w
        pull += stretch[j] * w
      }
      opening[i] = lift / total
      closure[i] = press / total
      stretch[i] = pull / total
    })
  }
  function pose(ms: number, speech: Speech, reduced: boolean) {
    const out = uv.slice()
    const t = reduced ? 0 : ms / 1000
    const nod = ease(t / 0.24) * (1 - ease((t - 0.24) / 0.54))
    const yaw = 0.024 * nod + 0.028 * Math.sin(1.7 * t) - 0.011 * Math.sin(3.5 * t)
    const pitch = 0.033 * nod + 0.017 * Math.sin(2.25 * t)
    const roll = 0.013 * Math.sin(1.3 * t)
    const sy = Math.sin(yaw),
      cyaw = Math.cos(yaw),
      sp = Math.sin(pitch),
      cp = Math.cos(pitch)
    const sr = Math.sin(roll),
      cr = Math.cos(roll)
    const open = unit(speech.open) * Math.min(0.29 * mouth, 0.097 * width)
    const round = unit(speech.round)
    const spread = 0.13 * unit(speech.wide) - 0.26 * round
    for (let i = 0; i < x.length; i++) {
      const u = x[i] + stretch[i] * (x[i] - mx) * spread
      const v = y[i] + opening[i] * open - (speech.speaking ? closure[i] : 0)
      const depth =
        z[i] - stretch[i] * mouth * 0.1 * round + (open - (speech.speaking ? gap : 0)) * jaw[i] * 0.28
      const side = u * cyaw + depth * sy
      const down = v * cp - (depth * cyaw - u * sy) * sp
      const dx = side * cr - down * sr - x[i],
        dy = side * sr + down * cr - y[i]
      out[2 * i] += dx * cos - dy * sin
      out[2 * i + 1] += dx * sin + dy * cos
    }
    // Faster close than release. Both lids move toward the same seam;
    // keep a sliver of the textured eye to avoid an inverted triangle.
    const blinkTime = (t % 3.72) - 0.76
    const blink = ease(blinkTime / 0.08) * (1 - ease((blinkTime - 0.1) / 0.14))
    if (blink)
      for (const [top, bottom] of eyes) {
        for (let i = 1; i < top.length - 1; i++)
          for (let d = 0; d < 2; d++) {
            const hi = top[i] * 2 + d,
              lo = bottom[i] * 2 + d
            const delta = (out[lo] - out[hi]) * blink
            out[hi] += 0.77 * delta
            out[lo] -= 0.2 * delta
          }
      }
    return out
  }
  return { uv, triangles, pose }
}
