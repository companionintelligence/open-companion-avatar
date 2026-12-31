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
let atlas: { color: Uint8Array; normals: Uint8Array } | undefined
function fibres() {
  const width = 256,
    height = 384,
    stride = width * 4
  if (!atlas) {
    const data = new Uint8Array(height * stride * 4)
    // Round each painted shaft across U. Neutral normals in the gaps keep
    // the mip average flat at portrait distance instead of darkening edges.
    const normals = new Uint8Array(data.length)
    for (let i = 0; i < normals.length; i += 4) {
      normals[i] = normals[i + 1] = 128
      normals[i + 2] = normals[i + 3] = 255
    }
    const rand = random(137)
    for (let tile = 0; tile < 4; tile++) {
      const count = [222, 146, 86, 34][tile]
      for (let i = 0; i < count; i++) {
        const start = 18 + (rand() + rand()) * 110
        const lean = rand() * 68 - 34
        const wave = rand() * 14 - 7,
          phase = rand() * tau
        const shade = 106 + 136 * rand()
        // The dense underlayer must survive mip averaging when several
        // shafts share one pixel. Outer flyaways keep their loose taper.
        const taper = [0.12, 0.21, 0.28, 0.28][tile]
        const tip = (1 - taper * rand()) * height
        const size = 0.47 + rand() * 1.06
        for (let row = 0; row < tip; row++) {
          const t = row / height
          const x = mix(start, 128 + lean, 0.47 * t) + wave * sin(t * 6.6 + phase)
          const w = size * Math.min(1, (tip - row) / (tile ? 69 : 43))
          for (let u = Math.floor(x) - 2; u <= Math.ceil(x) + 2; u++) {
            const alpha = Math.round(255 * clamp(w - abs(x - u) + 0.3))
            if (alpha === 0) continue
            const j = 4 * (row * stride + tile * width + u)
            const tone = Math.round(shade + 12 * sin(7 * t + phase))
            const l = Math.round(mix(data[j], tone, data[j + 3] ? alpha / 255 : 1))
            data[j] = data[j + 1] = data[j + 2] = l
            if (alpha >= data[j + 3]) {
              const nx = 0.83 * Math.max(-1, Math.min(1, (u - x) / (w + 0.3)))
              normals[j] = Math.round(127.5 * (nx + 1))
              normals[j + 2] = Math.round(127.5 * (sqrt(1 - nx * nx) + 1))
              data[j + 3] = alpha
            }
          }
        }
      }
    }
    // A transparent texel still contributes RGB when a mip is built.
    // Carry the preceding strand colour into the gaps so silhouettes and
    // pale tints don't pick up black fringes as the camera pulls back.
    for (let row = 0; row < height; row++) {
      let last = 0
      for (let col = 0; col < stride; col++) {
        if (col % width === 0) last = 0
        const k = 4 * (row * stride + col)
        if (data[k + 3]) last = data[k]
        else data[k] = data[k + 1] = data[k + 2] = last || 161
      }
    }
    atlas = { color: data, normals }
  }
  function texture(bytes: Uint8Array) {
    const map = new DataTexture(bytes, stride, height)
    map.generateMipmaps = true
    map.minFilter = LinearMipmapLinearFilter
    map.magFilter = LinearFilter
    map.anisotropy = 4
    map.needsUpdate = true
    return map
  }
  const map = texture(atlas.color)
  map.colorSpace = SRGBColorSpace
  return { map, normalMap: typeof Image === 'undefined' ? null : texture(atlas.normals) }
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
  const lateral = rx * 1.2
  const temple = Math.max(Math.abs(points[21 * 3]), Math.abs(points[6805 * 3])) + 0.009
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
      // Keep face-framing wisps on the temple side of the fitted outer
      // eyelid. An isolated tapered fibre over a moving eye can alias to
      // a series of dark dots at portrait and full-body distances.
      const bend = smooth((0.033 - y) * 36) * smooth((y + 0.106) * 28)
      if (dz > 0 && Math.abs(dx) < temple && dx !== 0)
        p.x = mix(p.x, center.x + Math.sign(dx) * temple, bend)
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
    0.024 * sin(5 * yaw + 0.35) +
    0.008 * sin(19 * yaw) +
    0.007 * sin(41 * yaw)
  )
}

// The undercoat and individual coils share the same growth envelope. Fade
// it out at the roots around the ears and nape, preserving the skin fade.
function curlBody(yaw: number, pitch: number) {
  const edge = smooth((line(yaw) - pitch - 0.026) * 4.1)
  const x = sin(yaw) * sin(pitch)
  const z = cos(yaw) * sin(pitch)
  const tufts = sin(x * 18 + 3 * z) * cos(z * 15 - x * 4) + 0.45 * sin(33 * z + 6 * x)
  return edge * (0.74 + 0.26 * cos(pitch)) * (0.0315 + 0.003 * tufts)
}

function cap(on: ReturnType<typeof scalp>['on'], dye: Color, parted: boolean, curls: boolean) {
  const positions: number[] = [],
    indices: number[] = []
  const W = 112,
    H = curls ? 52 : 22
  for (let row = 0; row <= H; row++) {
    for (let col = 0; col < W; col++) {
      const a = (col / W - 0.5) * tau
      // Bring the shadow layer under the front of the part. Loose strands
      // otherwise leave isolated bright flecks of scalp between dark roots.
      const inset = parted ? mix(0.022, 0.093, smooth(abs(a) * 2.4)) : 0.093
      const pitch = ((line(a) - inset) * row) / H
      const lift = curls
        ? (0.31 + 0.16 * smooth(1 - pitch)) * curlBody(a, pitch) * smooth((H - row) / 5)
        : 0
      const v = on(polar(a, pitch), row === H ? -0.001 : 0.0016 + lift)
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
  // A second 16-bit mesh retains submillimetre detail around the full
  // silhouette. The strands share the two-link chains of the existing rig.
  const wisps = strandGroom(dye, center, long ? clear : undefined, rig?.wisp, 'HairWisps')
  head.attach(cap(on, dye, long, style === 'coils'))
  const positions: number[] = [],
    normals: number[] = [],
    tangents: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const up = new Vector3(0, 1, 0)
  const strandTangent = new Vector3(),
    bitangent = new Vector3()
  // Parallel-transport the ribbon width through high-curvature sections.
  // Each row has separate edge normals, tapered width, root shadow, and a
  // strand atlas tile. No custom shaders or transparency sorting in GLB.
  function lock(
    count: number,
    width: number,
    tile: number,
    curve: (t: number) => Vector3,
    detail = 0,
    origin = center,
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
    if (detail) {
      strands.follow(path, width, detail)
      wisps.follow(path, width, Math.min(20, detail))
    }
    rig?.ribbon(path)
    const tint = dye.clone().multiplyScalar(0.77 + rand() * 0.76)
    const twist = (rand() - 0.5) * (long ? 0.74 : 1.2)
    const coiled = style === 'coils' && count === 20
    const flowing = (long && count >= 14) || (short && count >= 7)
    const shade = 0.14 * sin(positions.length * 0.43)
    const depth = rand() * 0.24
    let last: Vector3 | undefined
    for (let i = 0; i <= count; i++) {
      const v = path[i]
      const t = i / count
      const tangent = path[Math.min(count, i + 1)]
        .clone()
        .sub(path[Math.max(0, i - 1)])
        .normalize()
      // The bun has an independent radial frame. Its underside curves
      // below its centre even when it is high above the main scalp.
      const normal = v.clone().sub(origin)
      if (origin === center) normal.y = Math.max(0, normal.y)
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
      // Keep the volume through the jaw, then narrow loose ends so a
      // distant mip cannot turn every card into a broad, flat spike.
      const taper = flowing
        ? 0.95 * smooth((t - 0.68 + 0.33 * shade) / (0.32 + 0.33 * shade))
        : (coiled ? 0.92 : 0.61) * smooth((t - 0.65) * 2.7)
      const w = width * (0.057 + 0.46 * smooth(t * 4.5)) * (1 - taper)
      for (const side of [-1, 1]) {
        const p = v.clone().addScaledVector(across, w * side)
        if (long) clear(p)
        const n = normal
          .clone()
          .lerp(lit, coiled ? 0.36 : 0.42)
          .addScaledVector(across, side * 0.25)
          .normalize()
        positions.push(p.x, p.y, p.z)
        normals.push(n.x, n.y, n.z)
        // The glTF tangent follows U across the lock. Its bitangent runs
        // along the shaft. Preserve handedness on reversed ribbon rows.
        strandTangent.copy(across).addScaledVector(n, -n.dot(across)).normalize()
        const sign = bitangent.crossVectors(n, strandTangent).dot(tangent) >= 0 ? 1 : -1
        tangents.push(strandTangent.x, strandTangent.y, strandTangent.z, sign)
        // Vary dye and exposure across a lock, retaining the brighter
        // upper surface and a darker occluded edge at distance.
        const value = lum * (1 + side * shade + 0.09 * sin(t * 9 + twist * 16))
        colors.push(
          Math.min(1, tint.r * value),
          Math.min(1, tint.g * value),
          Math.min(1, tint.b * value),
        )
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
    const pitch = edge ? boundary - 0.039 - 0.061 * rand() : boundary * sqrt(rand())
    const length = (0.24 + rand() * 0.36) * Math.min(1, 0.65 + pitch)
    const natural = sin(a * 1.5) * (0.11 + rand() * 0.31) + 0.08 * (rand() - 0.5)
    const turn = style === 'sweep' ? mix(0.38, natural, smooth((abs(a) - 0.74) / 0.55)) : natural
    const lift = long ? 0.0006 : 0.002 + rand() * (short ? 0.005 : 0.004)
    const forward = short && !edge && abs(a) > 1.35
    const nape = smooth((abs(a) - 1.72) * 2)
    const fade = short ? 1 - nape * smooth((pitch - boundary + 0.34) / 0.32) * 0.8 : 1
    lock(
      7,
      fade * (edge ? 0.005 + rand() * 0.003 : 0.007 + rand() * 0.007),
      edge ? 2 : 0,
      (t) => {
        const sweep = turn * t
        const yaw = a + sweep * cos(a * 0.5)
        const angle = forward
          ? mix(pitch, Math.min(boundary - nape * (0.09 + 0.044 * sin(11 * a)), pitch + length), t)
          : pitch - t * length
        return on(polar(yaw, angle), -0.00025 + fade * lift * sin(t * 2.6))
      },
      style === 'crop' || (style === 'sweep' && i % 2 === 0) ? 8 : 0,
    )
  }
  // Tuck short upward hairs behind the outward-combed wisps at the
  // part. Otherwise a stray vertical strand bisects the forehead.
  const tuck = (yaw: number) => (long ? smooth((0.65 - abs(yaw)) * 3) : 0)
  for (let i = 0; i < (long ? 340 : 570); i++) {
    const a = tau * (i / (long ? 340 : 570) - 0.5)
    const pitch = line(a) - rand() * 0.034 - 0.003 - 0.038 * tuck(a)
    const amplitude =
      (rand() - 0.5) * 0.12 + (style === 'sweep' ? 0.19 : 0.11 * sin(4 * a)) * smooth(1.33 - abs(a))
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
    const pitch = edge - 0.003 - 0.055 * tuck(a) + (rand() + rand() - 1) * 0.055
    const front = smooth((1.8 - abs(a)) * 0.9)
    const height = (0.14 + rand() * 0.24) * (0.68 + 0.32 * front)
    const rise = 0.002 + rand() * 0.003
    const curl = (rand() - 0.5) * 0.1
    const turn = front * (0.11 + 0.16 * rand()) * Math.tanh(4 * (a - (style === 'bob' ? 0.15 : 0)))
    const path = Array.from({ length: 5 }, (_, j) => {
      const t = j / 4
      return on(
        polar(a + turn * t + curl * sin(t * PI), pitch - height * t),
        -0.0004 + rise * sin(t * 2.8),
      )
    })
    strands.fibre(path, true)
  }
  // Tufts straddling the perimeter. Comb the rear down the nape, the
  // temples back behind the ear, and the forehead away from the part.
  // Offsets vary within each tuft so the edge does not read as a seam.
  const tuft = random(5201)
  for (let group = 0; group < 176; group++) {
    const yaw = tau * ((group + tuft()) / 176 - 0.5)
    const rear = smooth((abs(yaw) - 1.77) * 1.9)
    const reach = 0.1 + 0.17 * tuft()
    const turn = 0.045 + 0.16 * tuft()
    const bend = (tuft() - 0.5) * 0.11
    const start = line(yaw) + 0.038 * (tuft() - 0.5) - 0.082 * rear - 0.055 * tuck(yaw)
    for (let strand = 0; strand < 5; strand++) {
      const root = yaw + 0.017 * (tuft() - 0.5)
      const angle =
        turn * Math.tanh(5 * (root - (style === 'bob' ? 0.16 : 0))) + 0.05 * (tuft() - 0.5)
      const pitch = start + 0.058 * (tuft() - 0.32)
      const length = reach * (0.74 + 0.44 * tuft())
      const rise = 0.0018 + 0.0034 * tuft()
      const path = Array.from({ length: 6 }, (_, i) => {
        const t = i / 5
        const a = root + t * angle * (1 - 0.76 * rear) + bend * sin(PI * t)
        const h = pitch + length * mix(-1, 0.86, rear) * t
        return on(polar(a, h), -0.00024 + rise * sin(2.48 * t))
      })
      wisps.fibre(path, true)
    }
  }
  // Finer, short hairs at the temples comb in small groups. Let a few
  // curl back across the hairline before lifting away from the skin.
  // Keep this random stream independent of the main cut.
  const wisp = random(8139)
  for (let i = 0; i < 108; i++) {
    const side = i % 2 ? -1 : 1
    const yaw = side * (0.23 + (Math.floor(i / 6) + wisp() * 0.32) * 0.065)
    const start = line(yaw) - 0.055 - 0.026 * wisp()
    const length = 0.082 + 0.118 * wisp()
    const height = 0.004 + wisp() * 0.004
    const bend = 0.024 + 0.034 * wisp()
    const path = Array.from({ length: 9 }, (_, k) => {
      const t = k / 8
      const theta = yaw + side * t * length
      const pitch = mix(start, line(theta) + bend, t) + 0.045 * sin(PI * t)
      return on(polar(theta, pitch), -0.0003 + height * sin(t * 2.4))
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
          const end = Math.min(pitch + 0.66, hairline - 0.114 - 0.05 * sin(8 * a + pitch))
          const current = mix(pitch, end, t)
          const clearance = smooth((hairline - current) * 3.1)
          return on(polar(theta, current), 0.0004 + clearance * rise * sin(t * 3.02))
        },
        style === 'crop' || i % 3 === 0 ? 10 : 0,
      )
    }
  }
  if (style === 'coils') {
    for (let i = 0; i < 1200; i++) {
      // Uniformly sampling yaw and fractional pitch starves the wider
      // back of the head. Stagger follicles on a golden-angle spiral and
      // allocate more long loops to the occiput.
      const angle = i * 2.399963 + 0.17 * (rand() - 0.5)
      const yaw = (angle % tau) - PI
      const a = yaw + 0.25 * sin(yaw)
      const edge = line(a) - 0.024,
        pitch = Math.acos(1 - ((i + rand()) / 1200) * (1 - cos(edge)))
      const root = polar(a, pitch)
      const rise = curlBody(a, pitch) * (0.79 + 0.46 * rand())
      const radius = (0.0028 + rand() * 0.0035) * smooth((edge - pitch) * 4 + 0.18)
      const u = new Vector3(cos(a), 0, -sin(a)),
        v = u.clone().cross(root)
      const phase = rand() * tau
      const loops = 1.4 + rand() * 0.57
      const lean = (0.002 + 0.005 * rand()) * smooth((edge - pitch) * 5)
      lock(
        20,
        0.003 + rand() * 0.003,
        i % 3 === 0 ? 2 : 1,
        (t) => {
          const theta = phase + t * tau * loops
          const d = radius * smooth(t * 4) * (1 - 0.32 * smooth((t - 0.5) * 2))
          return on(root.clone(), sin(t * 2.16) * rise)
            .addScaledVector(u, d * cos(theta) + lean * sin(phase) * t)
            .addScaledVector(v, d * sin(theta) + lean * cos(phase) * t)
        },
        i % 6 ? 16 : 0,
      )
    }
  }
  if (style === 'sweep') {
    for (let i = 0; i < 610; i++) {
      const a = (rand() - 0.5) * 1.84
      const angle = line(a) * (0.15 + rand() * 0.82)
      const root = polar(a, angle)
      const turn = rand() * 0.31
      const rise = (0.009 + rand() * 0.013) * (1 - 0.65 * smooth((a - 0.25) / 0.75))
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
        base,
      )
    }
  }
  if (long) {
    const waves = style === 'waves'
    const partX = waves ? 0.043 : 0.163
    // Spread the front of the part into a shallow arch. Stagger the
    // follicles across its edge and comb them outwards along the brow.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 120; i++) {
        const root = partX + side * (0.004 + 0.225 * tuft() ** 1.5)
        const pitch = 0.924 + 0.095 * tuft() + 0.015 * sin(root * 25)
        const span = 0.13 + 0.26 * tuft()
        const lift = 0.002 + 0.005 * tuft()
        const bend = 0.014 + 0.03 * tuft()
        wisps.fibre(
          Array.from({ length: 8 }, (_, k) => {
            const t = k / 7
            const yaw = root + side * span * t
            const arc = pitch + bend * sin(PI * t) - 0.042 * t * t
            return on(polar(yaw, arc), -0.0004 + lift * sin(2.55 * t))
          }),
          true,
        )
      }
    }
    // Short roots on either side of the part follow the direction of
    // growth. Their arc fills the transition to the longer combed layers.
    for (const side of [-1, 1])
      for (let i = 0; i < 164; i++) {
        const pitch = 0.95 - ((i + rand()) / 164) * 1.29
        const height = 0.004 + rand() * 0.006
        const reach = 0.35 + rand() * 0.29
        const seam = partX + 0.009 * sin(pitch * 11) + side * (0.002 + 0.021 * rand())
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
      const length = (waves ? 0.133 : 0.081) + rand() * 0.023
      const phase = rand() * tau
      lock(14, 0.018 + rand() * 0.006, 0, (t) => {
        const rear = smooth(-cos(a) * 1.4)
        const p = on(polar(a, 1 + t * 0.7), 0.003 + (0.011 - rear * 0.006) * sin(PI * t))
        const inset = bend * smooth((t - 0.5 + 0.11 * rear) * 1.9) * (0.65 - 0.25 * cos(a))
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
        // Shape the ends in local groups. Ease them up at the collar
        // beside the neck rather than shearing through the shirt.
        const group = sin(15 * a + side * 2.3)
        const lift = 0.009 + rand() * 0.012 + 0.003 * group
        const fall =
          (waves ? 0.164 : 0.1) +
          (waves ? 0.029 : 0.018) * rand() +
          0.006 * cos(a) +
          0.005 * group +
          0.011 * sin(7 * a + side)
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
            curve.z += sin(PI * d) * (waves ? 0.35 : 0.44) * part * mix(0.2, 1, smooth(3.5 * d))
            const volume = 0.42 + 0.58 * smooth((d - 0.26) * 2.3)
            const p = on(
              curve,
              (lift * volume + (fringe ? 0.002 : 0)) * smooth(d * 3.8) * (1 - side * 0.11),
            )
            const wrap = smooth((f - 0.4) * 1.68) * (0.008 + 0.013 * curl)
            p.x += side * (amp * sin(11 * t + phase) * smooth((t - 0.21) * 3) - wrap * sin(a))
            // Keep the back surface above the tucked-in underlayers until
            // the ends turn under. This removes the diagonal seam where
            // the two previously crossed behind the ear.
            const nape = smooth((a - 1.63) * 0.9) * smooth((t - 0.24) * 3)
            p.z +=
              amp * cos(13 * t + phase) * smooth((t - 0.27) * 4) * (1 - 0.56 * nape) -
              wrap * cos(a) -
              f * 0.018 -
              nape * 0.012
            p.y -= fall * f
            return p
          },
          21,
        )
      }
    // Small groups grow from the part, drift away from one another over
    // the temple and turn inward under their own weight near the jaw.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 62; i++) {
        const group = Math.floor(i / 7)
        const pitch = 0.9 + 0.023 * sin(group * 2.31) + 0.018 * wisp()
        const lift = 0.007 + 0.003 * sin(group * 4.8) + wisp() * 0.003
        const bend = 0.024 * sin(group * 3.6) + 0.045 * wisp()
        const end = 0.965 + 0.059 * sin(group * 2.77 + 0.93 * side) + 0.014 * wisp()
        // Stagger the ends in groups down the cheek and curve some of the
        // strands forward. A uniform stop leaves a hard edge under the ear.
        const longWisp = group % 3 === 1
        const spread = (waves ? 0.098 : 0.079) * ((longWisp ? 0.78 : 0.18) + 0.33 * wisp())
        const path = Array.from({ length: 14 }, (_, k) => {
          const t = k / 13
          const d = sin((t * PI) / 2)
          const theta =
            mix(partX, side * end, d) +
            bend * sin(PI * t) +
            side * 0.037 * sin(2 * PI * d + group) * t
          const angle = pitch + (0.702 + bend) * t ** 1.37 + 0.12 * sin(PI * t) ** 2
          const v = on(polar(theta, angle), -0.0004 + lift * sin(t * 2.3))
          v.x += side * 0.005 * sin(group + 6 * t) * t
          const fall = t ** 3
          v.y -= spread * fall
          v.x -= side * (longWisp ? 0.014 : 0.008) * fall * fall
          v.z += 0.012 * Math.sin(group * 2.7 + t * PI) * fall
          return v
        })
        strands.fibre(path, i % 5 !== 0)
      }
    }
    // Loose face-framing fibres follow a softer arc than the main layers.
    for (const side of [-1, 1])
      for (let i = 0; i < 48; i++) {
        const part = partX + side * 0.09 * tuft()
        const lift = rand() * 0.009
        const overlap = rand()
        const fall = rand() * 0.046 + (i % 4 === 0 ? 0.047 : 0)
        const angle = 0.946 + rand() * 0.115
        lock(
          16,
          0.001 + rand() * 0.003,
          i < 18 ? 1 : 2,
          (t) => {
            const d = Math.min(1, t / 0.76)
            const theta = part + side * d * (angle - part * side)
            const pitch =
              0.874 + 0.104 * overlap + 0.72 * d * d + 0.093 * overlap * sin(d * PI) ** 2
            const v = on(polar(theta, pitch), 0.0004 + (0.009 + lift) * smooth(d * 2.2))
            const f = smooth((t - 0.65) / 0.35)
            v.y -= fall * f
            v.x += side * f * (lift - 0.004 - 0.18 * fall * f)
            return v
          },
          17,
        )
      }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('tangent', new Float32BufferAttribute(tangents, 4))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const material = new MeshPhysicalMaterial({
    ...fibres(),
    anisotropy: 0.74,
    roughness: long ? 0.36 : 0.46,
    specularIntensity: long ? 0.95 : 0.76,
    vertexColors: true,
    alphaTest: 0.36,
    side: DoubleSide,
  })
  // Reuse the fibre albedo to break up the specular band. The browser
  // exporter shares the same image between the base and specular slots.
  material.normalScale.setScalar(0.56)
  if (typeof Image !== 'undefined') material.specularColorMap = material.map
  const hair = new Mesh(geometry, material)
  hair.name = 'HairStrands'
  // Subpixel solid flyaways otherwise flash opaque pixels on displays
  // without multisampling. Leave the underlying cards depth-writing.
  const fibresMesh = strands.finish()
  fibresMesh.material.transparent = true
  fibresMesh.material.opacity = 0.43
  const fineMesh = wisps.finish()
  fineMesh.material.transparent = true
  fineMesh.material.opacity = 0.55
  if (rig) rig.finish(hair, fibresMesh, fineMesh)
  else {
    head.attach(hair)
    head.attach(fibresMesh)
    head.attach(fineMesh)
  }
}
