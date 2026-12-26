#!/usr/bin/env node
// Original card guides for Female Adult 07. Distances below are millimetres relative to Head.
import { createRequire } from 'node:module'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sharp } from './sharp.mjs'
const {
  Vector3: V,
  CatmullRomCurve3,
  MathUtils: { lerp, smoothstep }
} = createRequire(new URL('../packages/core/package.json', import.meta.url))('three')
const out = process.argv[2]
if (!out) throw Error('Pass a new output directory')
mkdirSync(out, { recursive: true })
const { sin, cos, PI, max, min } = Math
let seed = 2173
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const jitter = (n) => (rand() - 0.5) * 2 * n
const rnd = (x) => Math.round(x * 1e6) / 1e6
const pt = (x, y, z) => new V(x, y, z)
const flat = (v) => v.toArray().map(rnd)
const res = 512
// Eight independently combed regions across the atlas, with diffuse streaks,
// rooted shadow and loose fibers that taper separately at the tip.
async function atlas() {
  const data = Buffer.alloc(res * res * 4)
  for (let j = 0; j < 8; j++) {
    const fibers = Array.from({ length: j >= 6 ? 15 : 62 }, () => [
      jitter(0.91),
      jitter(4),
      rand(),
      jitter(0.105),
      jitter(0.08)
    ])
    for (let y = 0; y < res; y++) {
      const t = y / (res - 1),
        line = new Float32Array(64),
        alpha = new Float32Array(64)
      for (const [dx, phase, shade, d, curvature] of fibers) {
        const x = 31.5 + 28 * (dx * (1 - 0.42 * t ** 5) + sin(5 * t + phase) * curvature + d * t)
        const strength = (0.65 + 0.42 * shade) * (1 - smoothstep(t, 0.75 + 0.23 * shade, 0.99))
        for (let i = Math.max(0, Math.floor(x - 2)); i < Math.min(64, x + 2); i++) {
          const w = max(0, 1 - Math.abs(i - x) / (j >= 6 ? 0.96 : 1.5)) * strength
          line[i] += w * (0.52 + shade * 0.84)
          alpha[i] += w
        }
      }
      for (let i = 0; i < 64; i++) {
        const u = Math.abs((i - 31.5) / 31.5),
          k = (y * res + j * 64 + i) * 4
        const a = alpha[i],
          edge = 1 - smoothstep(u, 0.66, 1)
        const body = j < 6 ? edge * 0.69 * (1 - smoothstep(t, 0.57, 0.87)) : 0
        const v =
          (a > 0.01 ? line[i] / a : 0.74) *
          (0.47 + 0.49 * smoothstep(t, 0, 0.33) + 0.15 * sin(PI * t) + 0.11 * t) *
          [0.86, 0.97, 1.16, 1, 0.91, 1.08, 1.17, 0.86][j]
        const c = [76, 42, 28]
        for (let f = 0; f < 3; f++) data[k + f] = min(255, Math.round(c[f] * v))
        data[k + 3] = Math.round(
          255 * smoothstep(t, 0, 0.12) * min(1, max(body, a * edge * 1.23)) * (1 - smoothstep(t, 0.947, 1))
        )
      }
    }
  }
  await sharp(data, { raw: { width: res, height: res, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(join(out, 'silk.png'))
}
await atlas()
const packed = process.argv[3]
if (packed) {
  mkdirSync(packed, { recursive: true })
  copyFileSync(join(out, 'silk.png'), join(packed, 'silk.png'))
}
for (const [id, label] of [
  ['bob', 'Velvet bob'],
  ['pony', 'High ponytail'],
  ['waves', 'Long waves']
]) {
  const hair = { id, label, positions: [], indices: [], uv: [], normals: [], weights: [], guides: [] }
  function strip(points, radius, normal, mobility, loose = false, lock = 0.13) {
    const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.46)
    const lane = loose ? 6 + Math.floor(rand() * 2) : Math.floor(rand() * 6)
    const tone = [0.86, 0.97, 1.16, 1, 0.91, 1.08, 1.17, 0.86][lane]
    const guide = {
      points: [],
      radius: rnd(radius / 1000),
      color: [0.338, 0.182, 0.119].map((n) => rnd(n * tone))
    }
    const first = hair.weights.length
    let prev
    for (let i = 0; i < 16; i++) {
      const t = i / 15,
        p = curve.getPointAt(t),
        dir = curve.getTangentAt(t)
      const n = typeof normal === 'function' ? normal(t, p) : normal
      const right = new V().crossVectors(dir, n).normalize()
      if (prev && prev.dot(right) < 0) right.negate()
      if (right.lengthSq() < 0.01) right.copy(prev || pt(1, 0, 0))
      prev = right
      const surf = new V().crossVectors(right, dir).normalize()
      // Shade the hair as a single curved volume at the crown.
      const scalp = pt(p.x, (p.y - 94) * 0.79, (p.z - 8) * 0.68).normalize()
      if (surf.dot(scalp) < 0) surf.negate()
      surf.lerp(scalp, 0.68 * smoothstep(p.y, 51, 124) * smoothstep(p.z, -160, -95)).normalize()
      const r = radius * (0.68 + 0.32 * smoothstep(t, 0, 0.24)) * (1 - 0.95 * smoothstep(t, 0.65, 1))
      guide.points.push(...flat(p.clone().multiplyScalar(0.001)))
      for (const side of [-1, 1]) {
        hair.positions.push(
          ...flat(
            p
              .clone()
              .addScaledVector(right, side * r)
              .multiplyScalar(0.001)
          )
        )
        hair.normals.push(
          ...flat(
            surf
              .clone()
              .addScaledVector(right, 0.28 * side)
              .normalize()
          )
        )
        hair.uv.push(rnd((lane + 0.5 + 0.488 * side) / 8), rnd(0.003 + t * 0.994))
        hair.weights.push(rnd(mobility * smoothstep(t, lock, 1)))
      }
      if (i) {
        const v = first + 2 * i
        hair.indices.push(v - 2, v - 1, v, v, v - 1, v + 1)
      }
    }
    hair.guides.push(guide)
  }
  const waves = id === 'waves',
    bob = id === 'bob'
  // A part, a crown and a denser underlayer. Outer lengths are free below the ear.
  if (bob || waves) {
    for (const side of [-1, 1])
      for (let j = 0; j < 76; j++) {
        const s = (j + rand()) / 76,
          a = lerp(0.79, PI + 0.09, s) + jitter(0.033)
        const front = 1 - smoothstep(a, 0.88, 1.5),
          rx = sin(a),
          rz = cos(a)
        const lift = jitter(2.5) + (j % 2) * 3
        const part = waves ? -5 : -18
        const phase = s * 9 + side
        const x = side * rx,
          len = waves ? -141 + jitter(30) - 42 * s : -1 + jitter(8) - 23 * front + 9 * s
        const roots = [
          pt(part + jitter(3), 189 - 33 * front + jitter(2), 10 + rz * 72),
          pt(part * 0.75 + x * 32, 206 + lift - 22 * front, 12 + rz * 85),
          pt(x * (73 + lift), 172 + lift - 16 * front, 14 + rz * (108 + lift)),
          pt(x * (87 + lift), 134 + lift - 12 * front, 12 + rz * (115 + lift)),
          pt(x * (91 + lift), 80 + jitter(9), 10 + rz * (116 + lift))
        ]
        const ends = bob
          ? [
              pt(x * (99 + lift), 35, 7 + rz * (113 + lift)),
              pt(x * (91 + lift), len + 12, 8 + rz * (102 + lift)),
              pt(x * (78 + lift), len, 8 + rz * (93 + lift))
            ]
          : [
              pt(x * (102 + lift + 9 * sin(phase)), 30, 6 + rz * 121 + 7 * cos(phase)),
              pt(x * (97 + lift + 12 * sin(phase + 2)), -27, rz * 132 + 12 * cos(phase + 2)),
              pt(x * (111 + lift + 21 * sin(phase + 4)), -81, rz * 168 + 21 * cos(phase + 4)),
              pt(x * (109 + lift + 18 * sin(phase + 6)), len + 17, rz * 175 + 15 * cos(phase + 6)),
              pt(x * (91 + lift + 14 * sin(phase + 7)), len, rz * 159 + 14 * cos(phase + 7))
            ]
        strip(
          [...roots, ...ends],
          (j % 7 === 0 ? 7 : 14) + jitter(3),
          (t, p) => pt(x * (0.42 + t), max(0, (p.y - 97) / 110), rz),
          waves ? 0.92 : 0.46,
          j % 7 === 0,
          waves ? 0.42 : 0.53
        )
      }
    for (const side of [-1, 1])
      for (let j = 0; j < 21; j++) {
        const q = j / 20,
          r = jitter(2),
          p = waves ? -6 : -20
        strip(
          [
            pt(p, 147 + r, 78 + r),
            pt(p + side * (14 + q * 14), 166 + q * 14 + r, 100 - 21 * q),
            pt(side * 46, 156 + r + q * 17, 102 - 14 * q),
            pt(side * (68 + 9 * q), 119 + r + 12 * q, 91 - 10 * q),
            pt(side * (83 + 9 * q), 87 + r, 80 - 13 * q),
            pt(side * (90 + 6 * q), 46 + r, 65 - 18 * q),
            pt(side * (bob ? 68 : 83), bob ? -10 - 14 * q : -53 - 53 * q, 61 - 16 * q)
          ],
          7 + jitter(2),
          pt(side * 0.5, 0.29, 1),
          0.54,
          j % 4 === 0,
          0.48
        )
      }
  } else {
    // Swept back from temples to a gathered crown. Overlapping wraps form the tie.
    for (const side of [-1, 1])
      for (let j = 0; j < 62; j++) {
        const q = (j + rand()) / 62,
          t = q * PI * 0.46,
          x = side * sin(t),
          y = cos(t),
          r = jitter(1.6)
        strip(
          [
            pt(x * 57, 95 + 80 * y + q * 15, 48 - 67 * q),
            pt(x * 77, 106 + (85 + r) * y + q * 13, 39 - 67 * q),
            pt(x * (82 + r), 104 + (100 + r) * y + q * 6, 1 - 45 * q),
            pt(x * 75, 116 + (82 + r) * y, -47 - 20 * q),
            pt(x * 59, 141 + 45 * y, -85),
            pt(x * 28, 158 + 24 * y, -104),
            pt(x * 9, 174, -123)
          ],
          11 + jitter(2),
          (a) => pt(x * (1 - a * 0.55), y, -0.25 - a),
          0.02,
          j % 10 === 0
        )
      }
    for (const side of [-1, 1])
      for (let j = 0; j < 18; j++) {
        const a = (j + rand()) * 0.08,
          x = side * sin(a),
          z = -cos(a)
        strip(
          [
            pt(x * 60, 15, z * 72),
            pt(x * 72, 61, z * 101),
            pt(x * 74, 105, z * 100 - 7),
            pt(x * 47, 141, -99),
            pt(x * 12, 172, -124)
          ],
          15,
          () => pt(x, 0, z),
          0.05
        )
      }
    for (let j = 0; j < 89; j++) {
      const a = (2 * PI * j) / 89,
        x = sin(a),
        z = cos(a),
        r = jitter(8),
        tip = -61 + jitter(41)
      strip(
        [
          pt(x * 11, 170 + z * 10, -111),
          pt(x * 17, 177 + z * 15, -135),
          pt(x * 33 + r, 181 + z * 24, -163),
          pt(x * 44 + r, 153 + z * 18, -195 + z * 26),
          pt(x * 41 + r, 89, -202 + z * 29),
          pt(x * 36 + r + 11, 13, -193 + z * 26),
          pt(x * 20 + r + 7, tip, -170 + z * 24)
        ],
        11 + jitter(3),
        pt(x, 0.05, z),
        1,
        j % 7 === 0,
        0.18
      )
    }
    for (const side of [-1, 1])
      for (let j = 0; j < 6; j++) {
        const r = jitter(6)
        strip(
          [
            pt(side * 46, 147, 31),
            pt(side * 67, 128, 54 + r),
            pt(side * 74, 89, 56 + r),
            pt(side * 77, 54, 57 + r),
            pt(side * 68, 21 + r, 50 + r)
          ],
          6,
          pt(side * 0.7, 0, 1),
          0.57,
          j > 1,
          0.23
        )
      }
  }
  writeFileSync(join(out, id + '.json'), JSON.stringify(hair))
  // 18 bytes per vertex. Micrometre-scale quantization, no index or tangent stream.
  if (packed) {
    // WebGL's alpha cutoff reveals the painted scalp in close-up. Comb a short
    // underlayer over the part only in the packed cards. Keep the native guides stable.
    const nextStyleSeed = seed
    if (bob || waves) {
      for (const side of [-1, 1])
        for (let j = 0; j < 16; j++) {
          const q = j / 15,
            r = jitter(1.2),
            b = waves ? -6 : -18
          strip(
            [
              pt(b - side * 5, 147 + 24 * q + r, 78 - 25 * q),
              pt(b + side * 3, 160 + 25 * q + r, 98 - 28 * q),
              pt(b + side * 21, 168 + 23 * q + r, 103 - 26 * q),
              pt(side * 47, 161 + 18 * q + r, 100 - 23 * q),
              pt(side * 71, 127 + 15 * q + r, 86 - 18 * q),
              pt(side * 84, 89 + 14 * q + r, 64 - 12 * q)
            ],
            6 + q + jitter(1),
            pt(side * 0.28, 0.42, 1),
            0.04,
            j % 5 === 0,
            0.82
          )
        }
    }
    seed = nextStyleSeed
    const bytes = Buffer.alloc(hair.weights.length * 18)
    for (let v = 0; v < hair.weights.length; v++) {
      const values = [
        ...hair.positions.slice(v * 3, v * 3 + 3),
        ...hair.normals.slice(v * 3, v * 3 + 3),
        ...hair.uv.slice(v * 2, v * 2 + 2),
        hair.weights[v]
      ]
      values.forEach((x, i) => bytes.writeInt16LE(Math.round(x * (i < 3 ? 100000 : 32767)), v * 18 + i * 2))
    }
    writeFileSync(join(packed, id + '.bin'), bytes)
  }
  console.log(label, hair.guides.length, hair.indices.length / 3)
}
