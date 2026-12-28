import { anchors, ids, type Point } from './anchors'
import { changeFace, nearestTone, frames, frameOf, mapWidth, mapHeight, type Design, type Face } from './design'

const clamp = (n: number, hi = 100) => Math.max(-hi, Math.min(hi, n))
const percent = (n: number) => Math.round(clamp(n * 100))
const span = (pts: Point[], a: number, b: number) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y)
const mid = (p: Point[], a: number, b: number) => (p[a].y + p[b].y) / 2
const depth = (p: Point[]) => (p[468].z + p[473].z) / 2 - p[1].z
const length = (p: Point[]) => p[152].y - mid(p, 468, 473)
const width = (p: Point[]) => span(p, 234, 454)

function match(p: Point[]) {
  const ratios = (q: Point[]) => [
    length(q) / width(q),
    span(q, 172, 397) / width(q),
    (span(q, 468, 473) / width(q)) * 2,
    span(q, 98, 327) / width(q),
    span(q, 61, 291) / width(q),
    (span(q, 159, 145) / width(q)) * 2,
    (q[1].y - mid(q, 468, 473)) / length(q)
  ]
  const target = ratios(p)
  // Brad has a beard painted across the entire jaw. The neutral heads let the
  // fitted map supply visible facial hair without adding a beard to other faces.
  const faces: Face[] = frames.flatMap((group) => [...group.faces]).filter((face) => face !== 'Brad')
  const score = (face: Face) => ratios(anchors(face)).reduce((total, x, i) => total + (x - target[i]) ** 2, 0)
  return faces.sort((a, b) => score(a) - score(b))[0]
}

function hex(rgb: number[]) {
  return '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
}

// Sample the annulus on both sides of the pupils. Median color rejects small highlights.
// A portrait without enough iris pixels keeps the template eyes.
function irisTone(points: Point[], sample: (x: number, y: number) => number[]) {
  const colors: number[][] = []
  for (const i of [468, 473]) {
    if (!points[i + 3]) continue
    const radius = span(points, i + 1, i + 3) / 2
    if (radius < 3) continue
    for (const side of [-1, 1])
      for (const r of [0.55, 0.67, 0.78]) {
        const rgb = sample(points[i].x + side * radius * r, points[i].y + 0.12 * radius)
        if (Math.max(...rgb) < 200) colors.push(rgb)
      }
  }
  if (colors.length < 4) return
  return hex([0, 1, 2].map((k) => colors.map((c) => c[k]).sort((a, b) => a - b)[Math.floor(colors.length / 2)]))
}

function sampler({ data, width: w, height: h }: ImageData) {
  return (x: number, y: number, radius = 0) => {
    const rgb = [0, 0, 0]
    let count = 0
    for (let j = -radius; j <= radius; j++)
      for (let i = -radius; i <= radius; i++) {
        const u = Math.min(w - 1, Math.max(0, Math.round(x) + i))
        const v = Math.min(h - 1, Math.max(0, Math.round(y) + j))
        for (let k = 0; k < 3; k++) rgb[k] += data[4 * (v * w + u) + k]
        count++
      }
    return rgb.map((value) => Math.round(value / count))
  }
}

// Interpolate displacements from a similarity transform, rather than absolute coordinates.
// A constant tilt, scale or translation then leaves the entire fitted surface unchanged.
function albedo(p: Point[], ref: Point[], scale: number, rgb: ReturnType<typeof sampler>, skin: number[]) {
  const points = ids.map((i) => ({ ...ref[i], dx: p[i].x - ref[i].x * scale, dy: p[i].y - ref[i].y * scale }))
  const center = [178, 128, 106]
  let binary = ''
  for (let row = 0; row < mapHeight; row++)
    for (let col = 0; col < mapWidth; col++) {
      const x = ((col + 0.5) * 160) / mapWidth - 80,
        y = ((row + 0.5) * 200) / mapHeight - 80
      const mask = (x / 70) ** 2 + ((y - 30) / 82) ** 2
      const eye = ((Math.abs(x) - ref[473].x) / 19) ** 2 + ((y - mid(ref, 468, 473)) / 9) ** 2
      const lips = (x / (ref[291].x + 1)) ** 4 + ((y - mid(ref, 13, 14)) / 7) ** 2
      if (mask >= 1 || eye < 1 || lips < 1) {
        binary += String.fromCharCode(...center)
        continue
      }
      let u = 0,
        v = 0,
        sum = 0
      for (const a of points) {
        const weight = 1 / ((x - a.x) ** 2 + (y - a.y) ** 2 + 18) ** 1.5
        u += weight * a.dx
        v += weight * a.dy
        sum += weight
      }
      const colors = rgb(x * scale + u / sum, y * scale + v / sum, Math.min(3, Math.floor(scale * 0.55)))
      for (let k = 0; k < 3; k++) {
        // Normalize exposure and color cast before re-lighting with the scene lights.
        const value = (colors[k] * center[k]) / Math.max(32, skin[k])
        binary += String.fromCharCode(Math.max(0, Math.min(255, Math.round(value))))
      }
    }
  return btoa(binary)
}

export function fitFace(design: Design, landmarks: Point[], image: ImageData): Design {
  const points = landmarks.map(({ x, y, z }) => ({ x: x * image.width, y: y * image.height, z: z * image.width }))
  const a = points[468],
    b = points[473]
  if (
    !a ||
    !b ||
    span(points, 468, 473) < 32 ||
    ids.some((i) => points[i].x < 0 || points[i].y < 0 || points[i].x >= image.width || points[i].y >= image.height)
  )
    throw new Error('Use a closer photo showing your whole face.')
  const angle = Math.atan2(b.y - a.y, b.x - a.x)
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const cx = (a.x + b.x) / 2,
    cy = (a.y + b.y) / 2
  const p = points.map(({ x, y, z }) => ({ x: (x - cx) * c + (y - cy) * s, y: (y - cy) * c - (x - cx) * s, z }))
  if (
    Math.abs(p[1].x) > width(p) * 0.105 ||
    Math.abs(p[234].z - p[454].z) > width(p) * 0.42 ||
    length(p) < width(p) * 0.47
  )
    throw new Error('Use a front-facing photo, looking straight at the camera.')
  const face = match(p)
  const ref = anchors(face)
  const scale = (length(p) / length(ref) + width(p) / width(ref)) * 0.5
  const sample = sampler(image)
  const rgb = (x: number, y: number, r = 0) => sample(cx + x * c - y * s, cy + y * c + x * s, r)
  const at = (id: number) => rgb(p[id].x, p[id].y, Math.max(1, Math.round(width(p) * 0.022)))
  const skin = [0, 1, 2].map((k) => [101, 330, 50, 280, 151].map((i) => at(i)[k]).sort((a, b) => a - b)[2])
  const radius = Math.max(2, Math.round(width(p) * 0.04))
  const hair = rgb(0, p[10].y - width(p) * 0.11, radius)
  const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))
  const long = [-1, 1].every((side) => distance(hair, rgb(side * width(p) * 0.57, length(p) * 0.88, radius)) < 58)
  const first = frameOf(face) === frames[0]
  const style = distance(skin, hair) < 32 ? 'none' : first ? (long ? 'Courtney' : 'Ashley') : long ? 'Noor' : 'Greg'
  const dx = (i: number, j: number) => span(p, i, j) / scale - span(ref, i, j)
  const dy = (i: number, j: number) => mid(p, i, j) / scale - (mid(ref, i, j) - mid(ref, 468, 473))
  const widthRatio = width(p) / scale / width(ref) - 1
  const mouth = span(p, 0, 17) - span(p, 13, 14)
  return {
    ...changeFace(design, face),
    hair: style,
    hairColor: hex(hair),
    tone: hex(skin),
    iris: irisTone(p, rgb),
    skin: nearestTone(skin),
    width: percent(widthRatio / 0.12),
    jaw: percent((span(p, 172, 397) / scale / span(ref, 172, 397) - 1 - widthRatio) / 0.22),
    spacing: percent((dx(468, 473) - widthRatio * span(ref, 468, 473)) / 8.4),
    nose: percent((depth(p) / scale - depth(ref)) / 14),
    fit: {
      chin: percent((length(p) / scale - length(ref)) / 10),
      eyeSize: percent((dx(33, 133) + dx(362, 263)) / 14),
      noseWidth: percent(dx(98, 327) / 9),
      mouthWidth: percent(dx(61, 291) / 13),
      lipHeight: percent((mouth / scale - span(ref, 0, 17)) / 8),
      mouthLevel: percent(dy(61, 291) / 9),
      browLevel: percent(dy(105, 334) / 9),
      pixels: albedo(p, ref, scale, rgb, skin)
    }
  }
}
