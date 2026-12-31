import { MathUtils, Vector3 } from 'three'
import { detailSample } from './scanTiles'
import type { Camera } from './scanSurface'
import type { HandSample } from './scanHands'

export function pixel(c: Camera, x: number, y: number) {
  if (x < 0 || y < 0 || x >= c.width || y >= c.height) return
  const i = Math.floor(x) + Math.floor(y) * c.width
  if (!c.mask[i] || !c.pixels[i * 4 + 3]) return
  if (c.details) {
    for (let j = 1; j < c.details.length; j++) {
      const rgb = new Float32Array(3)
      if (detailSample(c.details[j], x, y, rgb) > 0.98) return [...rgb]
    }
  }
  return [c.pixels[i * 4], c.pixels[i * 4 + 1], c.pixels[i * 4 + 2]]
}

export const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]

// A slightly curved cuticle and free edge, with a broader bed on the
// thumb. Use the same boundaries for relief and projected colour.
export function nailProfile(t: number, dorsal: number, thumb: boolean) {
  const side = 1 - MathUtils.clamp(dorsal, 0, 1)
  const base = 0.17 + 0.22 * side
  const end = 0.84 - 0.18 * side
  const width = MathUtils.smoothstep(dorsal, thumb ? 0.47 : 0.55, thumb ? 0.76 : 0.84)
  const bed = width * MathUtils.smoothstep(t, base - 0.04, base + 0.11) * (1 - MathUtils.smoothstep(t, end, end + 0.09))
  const rim = MathUtils.smoothstep(t, end - 0.17, end - 0.04)
  const cuticle = width * Math.exp(-(((t - base) / 0.059) ** 2))
  return { bed, rim, cuticle }
}
export function error(a: number[], b: number[]) {
  const r = a[0] - b[0],
    g = a[1] - b[1],
    blue = a[2] - b[2]
  return Math.max(Math.abs(r - blue), Math.abs(g - blue), Math.abs(r - g), Math.abs((r + g + blue) / 5))
}

export function projectHand(p: Vector3, c: Camera) {
  const f = c.scale / (1 - (c.sin * p.x + c.cos * p.z) / c.distance)
  return [c.cx + f * (c.cos * p.x - c.sin * p.z), c.cy + (c.verticalScale ?? f) * (0.89 - p.y), f]
}

// Measure a colour reference inside each palm independently. This lets us
// trace boundaries against clothing as well as the silhouette without a
// fixed skin-colour assumption. Keep the original subpixel observations.
export function handViews(hand: Vector3[], cameras: Camera[], samples: HandSample[]) {
  return samples.flatMap(({ frame, points, quality }) => {
    const c = cameras[frame]
    if (quality <= 0.12 || !c?.mask.length || points.length !== 21) return []
    const palette: number[][] = []
    for (const j of [5, 9, 13, 17])
      for (const t of [0.48, 0.69, 0.9]) {
        const rgb = pixel(
          c,
          MathUtils.lerp(points[0][0], points[j][0], t),
          MathUtils.lerp(points[0][1], points[j][1], t)
        )
        if (rgb) palette.push(rgb)
      }
    if (palette.length < 6) return []
    const color = [0, 1, 2].map((k) => median(palette.map((p) => p[k])))
    const noise = median(palette.map((p) => error(p, color)))
    if (noise > 32) return []
    const projected = hand.map((p) => projectHand(p, c))
    const disparity = points.map(([x, y], i) => [x - projected[i][0], y - projected[i][1]])
    return [{ c, points, quality, color, disparity, limit: MathUtils.clamp(3.5 * noise, 22, 41) }]
  })
}
export type HandView = ReturnType<typeof handViews>[number]

// The palm-colour gate used to reject clothing would also discard
// nail colour. Sample the interior of each plate separately and require
// a matching patch from a second angle on the back of this finger.
export function nailColor(hand: Vector3[], j: number, dorsal: Vector3, views: HandView[]) {
  const votes: { c: Camera; rgb: number[]; weight: number }[] = []
  for (const { c, points, color, limit, quality } of views) {
    const p = hand[j]
    const facing =
      dorsal.x * (c.sin - p.x / c.distance) +
      dorsal.y * (c.verticalScale ? 0 : (0.89 - p.y) / c.distance) +
      dorsal.z * (c.cos - p.z / c.distance)
    if (facing < 0.45) continue
    const [x, y] = points[j],
      dx = points[j + 1][0] - x,
      dy = points[j + 1][1] - y
    const length = Math.hypot(dx, dy)
    if (length < 8) continue
    const base = pixel(c, MathUtils.lerp(x, points[j - 1][0], 0.25), MathUtils.lerp(y, points[j - 1][1], 0.25))
    if (!base || error(base, color) > limit) continue
    const patch: number[][] = []
    for (const t of [0.42, 0.56, 0.7])
      for (const k of [-0.1, 0, 0.1]) {
        const rgb = pixel(c, x + dx * t + dy * k, y + dy * t - dx * k)
        if (rgb) patch.push(rgb)
      }
    if (patch.length < 8) continue
    const rgb = [0, 1, 2].map((k) => median(patch.map((p) => p[k])))
    if (error(rgb, base) < 6 || patch.filter((v) => error(v, rgb) < 16).length < 6) continue
    votes.push({ c, rgb, weight: facing * quality })
  }
  let best = 0,
    observed: number[] | undefined
  for (const a of votes) {
    const group = votes.filter((b) => error(a.rgb, b.rgb) < 15)
    if (!group.some((b) => a.c.cos * b.c.cos + a.c.sin * b.c.sin < 0.975)) continue
    const weight = group.reduce((n, v) => n + v.weight, 0)
    if (weight <= best) continue
    best = weight
    observed = [0, 1, 2].map((k) => Math.round(group.reduce((n, v) => n + v.rgb[k] * v.weight, 0) / weight))
  }
  return observed
}

// At a joint-relative image position, trace both sides of the digit.
// Differentiate the actual projection perpendicular to the projected
// bone. The stacked photo rig has distinct horizontal/vertical scales.
function width(view: HandView, hand: Vector3[], j: number, t: number, expected: number) {
  const { points, c, limit, color } = view
  const [x, y] = points[j],
    dx = points[j + 1][0] - x,
    dy = points[j + 1][1] - y
  const length = Math.hypot(dx, dy)
  if (length < 4) return
  const nx = -dy / length,
    ny = dx / length
  const p = hand[j].clone().lerp(hand[j + 1], t)
  const [u, v, f] = projectHand(p, c)
  const scale = Math.hypot(
    nx * f,
    ny * (c.verticalScale ?? f),
    (f * (nx * (u - c.cx) + (c.verticalScale ? 0 : ny * (v - c.cy)))) / (c.scale * c.distance)
  )
  const radius = scale * expected
  if (radius < 2.3) return
  const cx = x + t * dx,
    cy = y + t * dy
  const center = pixel(c, cx, cy)
  if (!center || error(center, color) > limit * 1.25) return
  const edge = (sign: number) => {
    let first = 0
    for (let d = 0.5; d <= radius * 2.2 + 1; d += 0.5) {
      const rgb = pixel(c, cx + nx * sign * d, cy + ny * sign * d)
      if (rgb && error(rgb, center) < limit && error(rgb, color) < 1.45 * limit) first = 0
      else if (!first) first = d
      else if (d - first >= 0.75) return first - 0.25
    }
    return 0
  }
  const a = edge(1),
    b = edge(-1)
  const r = (a + b) / (2 * scale)
  if (Math.min(a, b) < 0.23 * radius || r < expected * 0.61 || r > expected * 1.46) return
  const alignment = Math.min(1, length / (f * hand[j].distanceTo(hand[j + 1])))
  const offset = (a - b) / 2
  return {
    r,
    weight: view.quality * alignment * alignment * (1 - Math.abs(a - b) / (a + b)),
    offset,
    nx,
    ny,
    alignment,
    scale
  }
}

// Landmarks can lie a few pixels off a finger's centreline. Re-centre
// each measured segment using both observed edges, then follow the
// terminal segment out to the silhouette to locate the end of its pad.
// An overlapping digit or missing edge provides no extra constraint.
export function centerDigits(hand: Vector3[], views: HandView[]) {
  if (views.length < 2) return views
  const radii = fingerRadii(hand, views)
  const votes = new Uint8Array(21)
  const changes = views.map((view) => {
    const { c, points, color, limit } = view
    const deltas = points.map(() => [0, 0, 0])
    for (let digit = 0; digit < 5; digit++)
      for (let part = 0; part < 3; part++) {
        const j = 1 + 4 * digit + part
        const w = width(view, hand, j, 0.54, radii[digit][part])
        if (!w || w.alignment < 0.72 || w.scale * w.r < 3.5) continue
        const { nx, ny, offset } = w
        const amount = MathUtils.clamp(offset, -0.004 * w.scale, 0.004 * w.scale)
        for (const id of [j, j + 1]) {
          deltas[id][0] += nx * amount
          deltas[id][1] += ny * amount
          deltas[id][2]++
        }
        if (part !== 2) continue
        const [u, v] = points[j + 1]
        const reach = Math.min(0.007 * w.scale, 0.84 * w.scale * w.r)
        const at = (s: number) => {
          const rgb = pixel(c, u + ny * s + nx * amount, v - nx * s + ny * amount)
          return rgb && error(rgb, color) < limit * 1.4
        }
        if (!at(-reach) || at(reach)) continue
        let boundary = -reach
        while (boundary < reach && at(boundary)) boundary += 0.5
        // A single dark texel in the nail cannot truncate the fingertip.
        if (at(boundary + 1) || at(boundary + 2)) continue
        deltas[j + 1][0] += ny * (boundary - 0.25)
        deltas[j + 1][1] -= nx * (boundary - 0.25)
      }
    for (const [i, d] of deltas.entries()) if (d[2]) votes[i]++
    return deltas
  })
  return views.map((view, i) => {
    const move = (p: number[], j: number) => {
      const [dx, dy, count] = changes[i][j]
      if (votes[j] < 2 || !count) return p
      return [p[0] + (0.8 * dx) / count, p[1] + (0.8 * dy) / count]
    }
    return { ...view, points: view.points.map(move), disparity: view.disparity.map(move) }
  })
}

// Per digit, measure the three phalanges separately. Occluded fingers and
// low-resolution images use a bounded estimate from the knuckle spacing.
export function fingerRadii(hand: Vector3[], views: HandView[]) {
  const spacing = hand[17].distanceTo(hand[5]) / 3
  const base = MathUtils.clamp(0.435 * spacing, 0.0068, 0.0108)
  return [1.18, 1, 1.035, 0.96, 0.855].map((size, digit) =>
    [1, 0.89, 0.815].map((taper, joint) => {
      const expected = base * size * taper
      const j = 1 + digit * 4 + joint
      const data = []
      for (const view of views) {
        const a = width(view, hand, j, 0.38, expected),
          b = width(view, hand, j, 0.59, expected)
        if (a && b) data.push({ r: (a.r + b.r) / 2, weight: (a.weight + b.weight) / 2 })
        else if (a || b) {
          const value = (a ?? b)!
          data.push({ r: value.r, weight: value.weight * 0.65 })
        }
      }
      if (data.length < 2) return expected
      data.sort((a, b) => a.r - b.r)
      const total = data.reduce((sum, s) => sum + s.weight, 0)
      let cumulative = 0
      const center = data.find((s) => (cumulative += s.weight) >= 0.5 * total)!.r
      let sum = 0,
        weight = 0
      for (const s of data) {
        const w = s.weight / (1 + ((s.r - center) / (0.16 * expected)) ** 2)
        sum += s.r * w
        weight += w
      }
      return MathUtils.lerp(expected, sum / weight, Math.min(0.82, weight / 1.6))
    })
  )
}
