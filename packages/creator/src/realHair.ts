import {
  type Bone,
  type Scene,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three'

import { strandGroom } from './strands'
import { strandRig } from './strandRig'
import type { Portrait } from './portraits'

const { sin, cos, PI, abs, sqrt } = Math
const tau = PI * 2
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
function random(seed: number) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// The shared atlas contains dense, sparse and wispy locks. Hair colour and
// occlusion are vertex attributes, so dyes don't require extra textures.
let atlas: Uint8Array | undefined
function fibres() {
  const width = 128,
    height = 256,
    stride = width * 4
  if (!atlas) {
    const data = new Uint8Array(height * stride * 4)
    const rand = random(137)
    for (let tile = 0; tile < 4; tile++) {
      const count = [184, 121, 66, 26][tile]
      for (let i = 0; i < count; i++) {
        const start = 9 + (rand() + rand()) * 55
        const lean = rand() * 33 - 16
        const wave = rand() * 8 - 4,
          phase = rand() * tau
        const shade = 61 + rand() * 178
        const tip = (0.67 + 0.33 * rand()) * height
        const size = 0.27 + rand() * 0.84
        for (let row = 0; row < tip; row++) {
          const t = row / height
          const x = mix(start, 64 + lean, 0.66 * t) + wave * sin(t * 6.6 + phase)
          const w = size * Math.min(1, (tip - row) / 57)
          for (let u = Math.floor(x) - 2; u <= Math.ceil(x) + 2; u++) {
            const alpha = Math.round(255 * clamp(w - abs(x - u) + 0.3))
            if (alpha === 0) continue
            const j = 4 * (row * stride + tile * width + u)
            const tone = Math.round(shade + 12 * sin(7 * t + phase))
            const l = Math.round(mix(data[j], tone, data[j + 3] ? alpha / 255 : 1))
            data[j] = data[j + 1] = data[j + 2] = l
            data[j + 3] = Math.max(data[j + 3], alpha)
          }
        }
      }
    }
    atlas = data
  }
  const map = new DataTexture(atlas, stride, height)
  map.colorSpace = SRGBColorSpace
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// HM08 landmark coordinates in the current bind pose. Fit radial residuals
// against the actual temple, brow, crown and occiput after all target edits.
function scalp(points: Float32Array) {
  const at = (i: number) => new Vector3().fromArray(points, 3 * i)
  function joint(first: number) {
    const v = new Vector3()
    for (let i = first; i < first + 8; i++) v.add(at(i))
    return v.multiplyScalar(1 / 8)
  }
  const center = joint(14070).lerp(joint(14566), 0.6)
  center.y = joint(13606).y - 0.004
  const rx = (points[11998 * 3] - points[5399 * 3]) * 0.5
  const ry = joint(14566).y - center.y
  const front = points[5320 * 3 + 2] - center.z
  const back = center.z - points[962 * 3 + 2]
  const H = 28,
    W = 64
  const radii = new Float32Array((H + 1) * W)
  const weights = new Float32Array(radii.length)
  const radius = (x: number, y: number, z: number) =>
    1 / sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / (z > 0 ? front : back)) ** 2)
  for (let id = 0; id < 13380; id++) {
    const p = at(id).sub(center)
    if (p.y < -0.068 || p.z > front * 1.07) continue
    const r = p.length()
    p.normalize()
    const pitch = Math.acos(p.y),
      yaw = Math.atan2(p.x, p.z)
    if (pitch > 2.4 || (abs(p.x) > 0.88 && pitch > 1.38 && p.z < 0.2 && p.z > -0.37)) continue
    const d = r - radius(p.x, p.y, p.z)
    if (abs(d) > 0.022) continue
    const k = (pitch / 2.4) * H,
      l = (yaw / tau) * W
    const spread = Math.min(W / 2, 3 / Math.max(0.001, sin(pitch)))
    for (let row = Math.max(0, Math.ceil(k - 3)); row <= Math.min(H, k + 3); row++) {
      for (let col = Math.ceil(l - spread); col <= l + spread; col++) {
        const i = row * W + ((col + W) % W)
        const weight = Math.exp(-0.64 * ((row - k) ** 2 + ((col - l) * sin(pitch)) ** 2))
        radii[i] += weight * d
        weights[i] += weight
      }
    }
  }
  for (let i = 0; i < radii.length; i++) radii[i] /= Math.max(0.01, weights[i])
  const on = (dir: Vector3, lift: number) => {
    dir.normalize()
    const k = Math.min(H - 0.001, (Math.acos(dir.y) / 2.4) * H),
      l = (Math.atan2(dir.x, dir.z) / tau + 1) * W
    const left = Math.floor(l),
      row = Math.floor(k)
    const sample = (i: number) =>
      mix(radii[i * W + (left % W)], radii[i * W + ((left + 1) % W)], l - left)
    return dir
      .multiplyScalar(
        radius(dir.x, dir.y, dir.z) + mix(sample(row), sample(row + 1), k - row) + lift,
      )
      .add(center)
  }
  // The loose hair wraps below the hairline. Keep the inner layers outside
  // the cheeks through the full range of cheekbone and head-width edits.
  const lateral = rx * 1.17
  const clear = (p: Vector3) => {
    const y = p.y - center.y
    const zone = smooth((y + 0.097) * 28) * smooth((0.05 - y) * 22)
    if (zone > 0) {
      const dx = p.x - center.x,
        dz = p.z - center.z
      const h = Math.hypot(dx / lateral, dz / (dz > 0 ? front * 1.13 : back * 1.06))
      if (h > 0 && h < 1) {
        const k = (1 / h - 1) * zone
        p.x += dx * k
        p.z += dz * k
      }
    }
    return p
  }
  return { center, on, clear }
}

const polar = (yaw: number, pitch: number) =>
  new Vector3(sin(yaw) * sin(pitch), cos(pitch), cos(yaw) * sin(pitch))
function line(yaw: number) {
  const angles = [0, 10, 24, 33, 43, 51, 60, 67, 71, 76, 85, 94, 103, 110, 119, 132, 155, 180]
  const pitch = [
    0.966, 0.966, 0.985, 1.048, 1.19, 1.19, 1.3, 1.4, 1.71, 1.48, 1.32, 1.32, 1.43, 1.67, 1.94,
    2.05, 2.08, 2.12,
  ]
  const t = Math.min(180, (abs(yaw) * 180) / PI)
  let i = 1
  while (angles[i] < t) i++
  return (
    mix(pitch[i - 1], pitch[i], (t - angles[i - 1]) / (angles[i] - angles[i - 1])) +
    0.012 * sin(19 * yaw) +
    0.007 * sin(41 * yaw)
  )
}

function cap(on: ReturnType<typeof scalp>['on'], dye: Color) {
  const positions: number[] = [],
    indices: number[] = []
  const W = 112,
    H = 22
  for (let row = 0; row <= H; row++) {
    for (let col = 0; col < W; col++) {
      const a = (col / W - 0.5) * tau
      const v = on(polar(a, ((line(a) - 0.035) * row) / H), row === H ? -0.001 : 0.0016)
      positions.push(v.x, v.y, v.z)
      if (row > 0) {
        const i = row * W + col,
          j = row * W + ((col + 1) % W)
        indices.push(i - W, i, j)
        if (row > 1) indices.push(i - W, j, j - W)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const base = new Mesh(
    geometry,
    new MeshStandardMaterial({
      color: dye.clone().multiplyScalar(0.35),
      roughness: 0.93,
      side: DoubleSide,
    }),
  )
  base.name = 'HairRoots'
  return base
}

export function realHair(
  head: Bone,
  points: Float32Array,
  style: Portrait['cut'],
  color: string,
  scene?: Scene,
) {
  if (style === 'none') return
  const long = style === 'waves' || style === 'bob'
  const rand = random(7023)
  const { on, center, clear } = scalp(points)
  const dye = new Color(color)
  const rig =
    scene && scene.userData.avatarWorkshop?.hairMotion !== 0
      ? strandRig(scene, head, center, style)
      : undefined
  const strands = strandGroom(dye, center, long ? clear : undefined, rig?.fibre)
  head.attach(cap(on, dye))
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const up = new Vector3(0, 1, 0)
  // Parallel-transport the ribbon width through high-curvature sections.
  // Each row has separate edge normals, tapered width, root shadow, and a
  // strand atlas tile. No custom shaders or transparency sorting in GLB.
  function lock(
    count: number,
    width: number,
    tile: number,
    curve: (t: number) => Vector3,
    detail = 0,
  ) {
    const samples = Array.from({ length: count + 1 }, (_, i) => curve(i / count))
    const path =
      long && count >= 24
        ? samples.map((v, i) => {
            if (i === 0 || i === count) return v
            return v
              .clone()
              .multiplyScalar(0.4)
              .addScaledVector(samples[i - 1], 0.235)
              .addScaledVector(samples[i + 1], 0.235)
              .addScaledVector(samples[Math.max(0, i - 2)], 0.065)
              .addScaledVector(samples[Math.min(count, i + 2)], 0.065)
          })
        : samples
    if (detail) strands.follow(path, width, detail)
    rig?.ribbon(path)
    const tint = dye.clone().multiplyScalar(0.9 + rand() * 0.76)
    const twist = (rand() - 0.5) * (long ? 0.92 : 1.2)
    const depth = rand() * 0.24
    let last: Vector3 | undefined
    for (let i = 0; i <= count; i++) {
      const v = path[i]
      const t = i / count
      const tangent = path[Math.min(count, i + 1)]
        .clone()
        .sub(path[Math.max(0, i - 1)])
        .normalize()
      const normal = v.clone().sub(center)
      normal.y = Math.max(0, normal.y)
      normal.normalize()
      const across = tangent.clone().cross(normal)
      if (across.lengthSq() < 0.015) across.copy(last || tangent.clone().cross(up))
      if (last && across.dot(last) < 0) across.negate()
      across.normalize()
      if (last) across.lerp(last, 0.33).normalize()
      last = across.clone()
      across.applyAxisAngle(tangent, twist * (0.2 + t))
      const lit = across.clone().cross(tangent).normalize()
      if (lit.dot(normal) < 0) lit.negate()
      const lum = 0.33 + 0.75 * smooth(t * 6) - depth
      const index = positions.length / 3
      const w = width * (0.087 + 0.48 * smooth(t * 5)) * (1 - 0.65 * smooth((t - 0.64) * 2.7))
      for (const side of [-1, 1]) {
        const p = v.clone().addScaledVector(across, w * side)
        if (long) clear(p)
        const n = normal
          .clone()
          .lerp(lit, 0.42)
          .addScaledVector(across, side * 0.25)
          .normalize()
        positions.push(p.x, p.y, p.z)
        normals.push(n.x, n.y, n.z)
        colors.push(Math.min(1, tint.r * lum), Math.min(1, tint.g * lum), Math.min(1, tint.b * lum))
        uv.push((tile + (side < 0 ? 0.006 : 0.994)) * 0.25, t)
      }
      if (i > 0) {
        const a = index - 2
        if (across.clone().cross(tangent).dot(normal) >= 0)
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
        else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    }
  }

  // Fine taper at the hairline, denser cropped underlayers behind the ears.
  const short = style === 'sweep' || style === 'crop'
  for (let i = 0; i < (short ? 1240 : long ? 240 : 540); i++) {
    const a = (rand() - 0.5) * tau
    const boundary = line(a)
    const edge = i < 400
    const pitch = edge ? boundary - 0.016 - 0.043 * rand() : boundary * sqrt(rand())
    const length = (0.24 + rand() * 0.36) * Math.min(1, 0.65 + pitch)
    const natural = sin(a * 1.5) * (0.11 + rand() * 0.31) + 0.08 * (rand() - 0.5)
    const turn = style === 'sweep' ? mix(0.38, natural, smooth((abs(a) - 0.74) / 0.55)) : natural
    const lift = long ? 0.0006 : 0.002 + rand() * (short ? 0.005 : 0.004)
    const forward = short && !edge && abs(a) > 1.35
    lock(
      7,
      edge ? 0.005 + rand() * 0.003 : 0.007 + rand() * 0.007,
      edge ? 2 : 0,
      (t) => {
        const sweep = turn * t
        const yaw = a + sweep * cos(a * 0.5)
        const angle = forward
          ? mix(pitch, Math.min(boundary, pitch + length), t)
          : pitch - t * length
        return on(polar(yaw, angle), -0.00025 + lift * sin(t * 2.6))
      },
      style === 'crop' || (style === 'sweep' && i % 2 === 0) ? 8 : 0,
    )
  }
  for (let i = 0; i < (long ? 340 : 570); i++) {
    const a = tau * (i / (long ? 340 : 570) - 0.5)
    const pitch = line(a) - rand() * 0.034 - 0.003
    const amplitude = (rand() - 0.5) * 0.08
    const length = 0.12 + rand() * 0.22
    const rise = 0.001 + rand() * 0.002
    lock(4, 0.001 + rand() * 0.002, 2, (t) =>
      on(polar(a + amplitude * t, pitch - length * t), 0.0002 + rise * sin(t * 2.3)),
    )
  }
  // Fine temple hair grows out of an irregular band that straddles the
  // hairline. Sweep toward the ears at the sides and away from the part
  // across the forehead. The nape gets shorter, more vertical fibres.
  for (let i = 0; i < 790; i++) {
    const a = (rand() - 0.5) * (i < 350 ? 2.64 : tau)
    const edge = line(a)
    const pitch = edge - 0.008 + (rand() + rand() - 1) * 0.044
    const front = smooth((1.8 - abs(a)) * 0.9)
    const height = (0.14 + rand() * 0.24) * (0.68 + 0.32 * front)
    const rise = 0.002 + rand() * 0.003
    const curl = (rand() - 0.5) * 0.1
    const turn = front * (0.11 + 0.16 * rand()) * Math.tanh(4 * (a - (style === 'bob' ? 0.15 : 0)))
    const path = Array.from({ length: 6 }, (_, j) => {
      const t = j / 5
      return on(
        polar(a + turn * t + curl * sin(t * PI), pitch - height * t),
        -0.0004 + rise * sin(t * 2.8),
      )
    })
    strands.fibre(path, true)
  }
  if (short) {
    // The upper back of the head has its own downward growth pattern.
    for (let i = 0; i < 414; i++) {
      const a = 1.36 + (tau - 2.72) * rand()
      const pitch = rand() * 1.25
      const turn = 0.23 * sin(a * 2) + 0.18 * (rand() - 0.5)
      const rise = 0.005 + rand() * 0.009
      lock(
        9,
        0.006 + rand() * 0.006,
        i % 3 ? 1 : 0,
        (t) => {
          const theta = a + turn * t
          const hairline = line(theta > PI ? theta - tau : theta)
          const end = Math.min(pitch + 0.66, hairline - 0.06)
          const current = mix(pitch, end, t)
          const clearance = smooth((hairline - current) * 3.1)
          return on(polar(theta, current), 0.0004 + clearance * rise * sin(t * 3.02))
        },
        style === 'crop' || i % 3 === 0 ? 10 : 0,
      )
    }
  }
  if (style === 'coils') {
    for (let i = 0; i < 840; i++) {
      const a = (rand() - 0.5) * tau
      const edge = line(a) - 0.024,
        pitch = edge * sqrt(rand())
      const root = polar(a, pitch)
      const rise =
        (0.031 + 0.017 * rand()) * (0.7 + 0.3 * cos(pitch)) * smooth((edge - pitch) * 3.7)
      const radius = (0.004 + rand() * 0.005) * smooth((edge - pitch) * 4 + 0.18)
      const u = new Vector3(cos(a), 0, -sin(a)),
        v = u.clone().cross(root)
      const phase = rand() * tau
      lock(
        19,
        0.004 + rand() * 0.006,
        i % 3 === 0 ? 2 : 1,
        (t) => {
          const theta = phase + t * tau * 2
          const d = radius * smooth(t * 4) * (1 - 0.32 * smooth((t - 0.5) * 2))
          return on(root.clone(), t * rise)
            .addScaledVector(u, d * cos(theta))
            .addScaledVector(v, d * sin(theta))
        },
        20,
      )
    }
  }
  if (style === 'sweep') {
    for (let i = 0; i < 610; i++) {
      const a = (rand() - 0.5) * 1.84
      const angle = line(a) * (0.15 + rand() * 0.82)
      const root = polar(a, angle)
      const turn = rand() * 0.31
      const rise = (0.014 + rand() * 0.01) * (1 - 0.65 * smooth((a - 0.25) / 0.75))
      const loose = i % 4 === 0
      lock(
        14,
        loose ? 0.002 : 0.007,
        loose ? 3 : 2,
        (t) => {
          const d = root.clone()
          d.x += t * (0.54 + turn)
          d.y += sin(t * PI) * 0.19
          d.z -= t * t * 1.28
          return on(d, rise * sin(t * 2.97))
        },
        15,
      )
    }
  }
  if (style === 'bun') {
    const knot = new Vector3(0, 0.74, -0.67).normalize()
    for (let i = 0; i < 710; i++) {
      const a = (i / 710 - 0.5) * tau
      const root = polar(a, line(a) * (0.67 + rand() * 0.32))
      const rise = 0.005 + rand() * 0.012
      const angle = rand() * tau
      lock(
        16,
        0.008 + rand() * 0.009,
        i % 6 === 0 ? 3 : 1,
        (t) => {
          const d = root.clone().lerp(knot, t)
          d.x += sin(t * PI) * 0.033 * cos(angle)
          d.y += sin(t * PI) * 0.033 * sin(angle)
          return on(d, rise * sin(t * 1.53))
        },
        17,
      )
    }
    const base = on(knot.clone(), 0.029)
    const across = new Vector3(1, 0, 0),
      side = across.clone().cross(knot)
    for (let i = 0; i < 240; i++) {
      const a = rand() * tau
      const r = 0.019 + rand() * 0.018
      lock(
        14,
        0.014 + rand() * 0.013,
        i % 5 === 0 ? 2 : 1,
        (t) => {
          const angle = a + 2.5 * t
          const turn = t * PI * 1.26
          const radius = 0.008 + r * sin(turn)
          return base
            .clone()
            .addScaledVector(across, radius * cos(angle))
            .addScaledVector(side, radius * sin(angle))
            .addScaledVector(knot, -r * cos(turn))
        },
        15,
      )
    }
  }
  if (long) {
    const waves = style === 'waves'
    const partX = waves ? 0.043 : 0.163
    // Short roots on either side of the part follow the direction of
    // growth. Their arc fills the transition to the longer combed layers.
    for (const side of [-1, 1])
      for (let i = 0; i < 164; i++) {
        const pitch = 0.95 - ((i + rand()) / 164) * 1.29
        const height = 0.004 + rand() * 0.006
        const reach = 0.35 + rand() * 0.29
        const seam = partX + 0.009 * sin(pitch * 11) + side * (0.004 + 0.01 * rand())
        const fall = 0.08 * (rand() + sin(pitch * 6))
        lock(8, 0.0055, i % 3 === 0 ? 1 : 2, (t) => {
          const v = polar(0, pitch + fall * t)
          v.x = seam + side * reach * t
          return on(v, 0.0016 + height * sin(t * 2.43))
        })
      }
    // Fill the underside with shorter layers turning in toward the nape.
    for (let i = 0; i < 242; i++) {
      const a = 1.07 + ((tau - 2.14) * (i + rand())) / 242
      const bend = 0.024 + rand() * 0.016
      const length = (waves ? 0.151 : 0.086) + rand() * 0.023
      const phase = rand() * tau
      lock(14, 0.018 + rand() * 0.006, 0, (t) => {
        const p = on(polar(a, 1 + t * 0.7), 0.003 + 0.011 * sin(PI * t))
        const inset = bend * smooth((t - 0.5) * 2) * (0.65 - 0.25 * cos(a))
        p.x += 0.004 * sin(phase + 5 * t) - inset * sin(a)
        p.z += 0.003 * cos(phase + 5 * t) - inset * cos(a)
        p.y -= length * t * t
        return p
      })
    }
    for (const side of [-1, 1])
      for (let i = 0; i < 314; i++) {
        const a = 0.88 + rand() * (PI - 0.71)
        const part =
          mix(0.96, -0.69, (a - 0.88) / (PI - 0.88)) + 0.014 * sin(a * 7) - rand() * 0.027
        const lift = 0.008 + rand() * 0.014 + 0.002 * cos(a * 12)
        const fall =
          (waves ? 0.183 : 0.101) + 0.024 * rand() + 0.009 * cos(a) + 0.011 * sin(7 * a + side)
        const fringe = i % 7 === 0
        const phase = 4.2 * a + side * 0.8 + rand() * 1.34
        const amp = waves ? 0.006 + rand() * 0.01 : 0.002 + rand() * 0.003
        const curl = rand()
        lock(
          31,
          fringe ? 0.002 : 0.016,
          fringe ? 1 : i % 2,
          (t) => {
            const d = sin(Math.min(t / 0.62, 1) * PI * 0.5)
            const f = t < 0.4 ? 0 : t < 0.6 ? (t - 0.4) ** 2 / 0.2 : (t - 0.5) / 0.5
            const root = polar(0, part)
            root.x = partX + side * 0.002 + 0.007 * sin(phase)
            const h = polar(a * side, 1.57)
            const curve = root.lerp(h, d)
            curve.y += sin(d * PI) * (waves ? 0.18 : 0.13)
            curve.z += sin(PI * d) * (waves ? 0.35 : 0.44) * part
            const volume = 0.42 + 0.58 * smooth((d - 0.26) * 2.3)
            const p = on(
              curve,
              (lift * volume + (fringe ? 0.002 : 0)) * smooth(d * 3.8) * (1 - side * 0.11),
            )
            const wrap = smooth((f - 0.4) * 1.68) * (0.008 + 0.013 * curl)
            p.x += side * (amp * sin(11 * t + phase) * smooth((t - 0.21) * 3) - wrap * sin(a))
            p.z += amp * cos(13 * t + phase) * smooth((t - 0.27) * 4) - wrap * cos(a) - f * 0.018
            p.y -= fall * f
            return p
          },
          23,
        )
      }
    // Loose face-framing fibres follow a softer arc than the main layers.
    for (const side of [-1, 1])
      for (let i = 0; i < 48; i++) {
        const part = partX
        const lift = rand() * 0.009
        const overlap = rand()
        const fall = rand() * 0.046
        const angle = 0.85 + rand() * 0.115
        lock(
          16,
          0.001 + rand() * 0.003,
          i < 18 ? 1 : 2,
          (t) => {
            const d = Math.min(1, t / 0.76)
            const theta = part + side * d * (angle - part * side)
            const pitch = 0.874 + 0.104 * overlap + 0.72 * d * d + 0.126 * overlap * sin(d * PI)
            const v = on(polar(theta, pitch), 0.0004 + (0.009 + lift) * smooth(d * 2.2))
            const f = smooth((t - 0.65) / 0.35)
            v.y -= fall * f
            v.x += side * f * (lift - 0.004)
            return v
          },
          17,
        )
      }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const material = new MeshPhysicalMaterial({
    map: fibres(),
    roughness: 0.61,
    specularIntensity: 0.4,
    vertexColors: true,
    alphaTest: 0.36,
    side: DoubleSide,
  })
  const hair = new Mesh(geometry, material)
  hair.name = 'HairStrands'
  if (rig) rig.finish(hair, strands.finish())
  else {
    head.attach(hair)
    head.attach(strands.finish())
  }
}
