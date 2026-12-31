import type { DepthPoint } from './scanFace'

// MediaPipe contours in perimeter order. Work on the projected scan, so
// eyelids, lip peaks and corners follow the observed expression and roll.
export const perimeters = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
]
export const mouth = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]

function outline(p: DepthPoint[], openPath = false) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  const lines = p.map(({ x, y }, i) => {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    const b = p[(i + 1) % p.length]
    const u = b.x - x,
      v = b.y - y
    return { x, y, u, v, k: 1 / Math.max(1e-9, u * u + v * v) }
  })
  if (openPath) lines.pop()
  return (a: number, b: number, factor: number, margin = 0) => {
    if (a < left - margin || a > right + margin || b < top - margin || b > bottom + margin) return -Infinity
    let nearest = Infinity,
      inside = false
    for (const { x, y, u, v, k } of lines) {
      const dx = a - x,
        dy = b - y
      const t = Math.max(0, Math.min(1, (dx * u + dy * v) * k))
      nearest = Math.min(nearest, (dx - t * u) ** 2 + (dy - t * v) ** 2)
      if (dy < 0 !== dy < v && dx < (dy * u) / v) inside = !inside
    }
    return (inside ? 1 : -1) * Math.sqrt(nearest) * factor
  }
}

// The clear surface of an eye reflects a narrower highlight than the
// surrounding face. Derive a soft mask from each measured opening. A
// closed eye has no interior and consequently no corneal highlight.
export function surfaceGloss(points: DepthPoint[], factor: number) {
  const contours = perimeters.map((ids) => outline(ids.map((id) => points[id])))
  return (x: number, y: number) => {
    const eye = Math.max(contours[0](x, y, factor), contours[1](x, y, factor))
    if (eye > 0) return Math.min(1, eye / 0.0018)
    const lip = contours[2](x, y, factor)
    return lip > 0 ? 0.45 * Math.min(1, lip / 0.0022) : 0
  }
}

export function facialFeatures(points: DepthPoint[], factor: number) {
  const curves = perimeters.map((ids, i) => {
    const p = ids.map((id) => points[id])
    const a = p[0],
      b = p[p.length / 2]
    const width = Math.hypot(a.x - b.x, a.y - b.y) * factor
    const lip = i === 2
    if (width < (lip ? 0.022 : 0.014) || width > (lip ? 0.092 : 0.052)) return
    const dist = outline(p)
    const pupil = lip ? undefined : points[i === 0 ? 468 : 473]
    const iris = pupil && dist(pupil.x, pupil.y, factor) > 0 ? pupil : undefined
    const crease = lip ? outline(mouth.map((id) => points[id])) : undefined
    const upper = points[13],
      lower = points[14]
    const closed = lip && Math.hypot(upper.x - lower.x, upper.y - lower.y) * factor < 0.0025
    // Do not connect the mouth corners by a straight chord through a
    // closed smile. Follow the actual inner edge of the upper lip.
    const contact = closed
      ? outline(
          mouth.slice(0, 11).map((id) => points[id]),
          true
        )
      : undefined
    const openEye = !lip && Math.hypot(p[4].x - p[12].x, p[4].y - p[12].y) * factor > 0.002
    return (x: number, y: number) => {
      const d = dist(x, y, factor, openEye ? 0.005 / factor : 0)
      if (d === -Infinity) return 0
      // The raised rim is strongest just outside the visible opening.
      // Fade at both corners, where the two lids merge.
      const across = (((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) * factor ** 2) / width ** 2
      const rim = openEye
        ? Math.max(0, Math.min(1, 5 * across, 5 * (1 - across))) * 0.00064 * Math.exp(-(((d + 0.001) / 0.00142) ** 2))
        : 0
      if (d < 0) return rim
      const t = Math.min(1, d / (lip ? 0.0042 : 0.0052))
      const round = t * t * (3 - 2 * t)
      if (!crease) {
        // The visible surface bulges near the tracked iris, fading to
        // zero at the lids. Keep the contour-only fit on older detections.
        if (!iris) return rim + round * 0.00155
        const radial = (factor * Math.hypot(x - iris.x, y - iris.y)) / width
        const cornea = 0.0011 * Math.exp(-((radial / 0.18) ** 2))
        return rim + round * (0.00145 + cornea)
      }
      // Crease position follows the inside edges, including closed lips
      // whose inner contour has practically no area.
      const opening = crease(x, y, factor, 0.006 / factor)
      const line = contact ? Math.abs(contact(x, y, factor, 0.006 / factor)) : Math.max(0, -opening)
      return round * (0.0016 - 0.0024 * Math.exp(-((line / 0.00175) ** 2)))
    }
  })
  return (x: number, y: number) => {
    for (const curve of curves) {
      const z = curve?.(x, y)
      if (z) return z
    }
    return 0
  }
}
