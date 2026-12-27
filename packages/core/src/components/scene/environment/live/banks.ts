import * as T from 'three'
import { fade, fract, type Kit, type V } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { grade, surveys } from './places'

export const bankNames: Record<JourneyId, string> = {
  'old-gate': 'Quarry sluice',
  'northern-lights': 'Fractured blue moraine',
  'star-deck': 'Orbital oxygen pond',
  'concert-stage': 'Willow backwater',
  kitchen: 'Market millrace',
  workshop: 'Grassy chalk bluffs',
  observatory: 'Slate scree and snowmelt',
  'record-shop': 'Shell sand spits',
  retrofutura: 'Frosted drainage swale',
  'datacenter-1970s': 'Lichen-covered granite shelves',
  'museum-1960s': 'Willow-lined river bend',
  'museum-1970s': 'Schoolyard brook',
  'museum-1980s': 'Red sandstone cuts',
  'museum-1990s': 'Wind-scoured dunes',
  'gaussian-workshop': 'Limestone spring',
  none: 'Fern gully',
  'cinder-gate': 'Basalt ravine',
  tidewatch: 'Intertidal rock pools',
  'aurora-post': 'Glacial melt channel',
  'storm-orchard': 'Orchard irrigation creek',
  'star-ferry': 'Recirculating water garden'
}

type Bank = {
  form: 'grass' | 'dune' | 'ice' | 'ledge' | 'garden'
  side: number
  width: number
  rise: number
  cover: string
  stone: string
  water: string
}
function profile(
  form: Bank['form'],
  side: -1 | 0 | 1,
  width: number,
  rise: number,
  cover: string,
  stone: string,
  water = '#315a60'
): Bank {
  return { form, side, width, rise, cover, stone, water }
}

// Side selects the channel's bank, zero for dry sites. Width is the typical
// half-width of the channel in metres. Each outer ridge has its own relief.
const banksById: Record<JourneyId, Bank> = {
  'old-gate': profile('ledge', 1, 0.85, 3.74, '#927743', '#987258', '#45675e'),
  'northern-lights': profile('ice', -1, 1.11, 5.2, '#dbeaf4', '#7aa8c8', '#164e68'),
  'star-deck': profile('garden', 1, 0.87, 1.23, '#468653', '#65838a', '#37746c'),
  'concert-stage': profile('grass', -1, 2.1, 1.6, '#728844', '#a08771', '#3a646e'),
  kitchen: profile('grass', -1, 1.15, 2.2, '#8d994f', '#a08763', '#437367'),
  workshop: profile('grass', 0, 0, 2.7, '#799449', '#dbcfab'),
  observatory: profile('ledge', 1, 0.68, 4.8, '#829085', '#667283', '#468fa6'),
  'record-shop': profile('dune', 0, 0, 1.7, '#e4caa0', '#9d8669'),
  retrofutura: profile('ice', -1, 0.55, 1.35, '#aabaa7', '#635e54', '#344f53'),
  'datacenter-1970s': profile('ledge', 0, 0, 4.3, '#768049', '#99927f'),
  'museum-1960s': profile('grass', -1, 1.94, 1.85, '#7c9245', '#8a7560', '#38635f'),
  'museum-1970s': profile('grass', 1, 0.72, 2.4, '#92aa4b', '#bea277', '#457965'),
  'museum-1980s': profile('ledge', 0, 0, 3.9, '#966d48', '#b56141'),
  'museum-1990s': profile('dune', -1, 0.95, 3.12, '#bda974', '#7f7360', '#427175'),
  'gaussian-workshop': profile('ledge', 1, 1.1, 3.26, '#6f8440', '#ddcdaa', '#49868c'),
  none: profile('grass', 1, 0.95, 3.65, '#586e32', '#7f7865', '#214533'),
  'cinder-gate': profile('ledge', -1, 0.73, 5.4, '#70442b', '#433a3c', '#32434b'),
  tidewatch: profile('ledge', -1, 1.22, 1.82, '#726b3e', '#494b52', '#276970'),
  'aurora-post': profile('ice', 1, 1.43, 4.2, '#f0f5fa', '#80c8dd', '#2787a2'),
  'storm-orchard': profile('grass', -1, 0.87, 2.82, '#788938', '#a5906f', '#526d4f'),
  'star-ferry': profile('garden', 1, 0.94, 1.11, '#55723a', '#808686', '#247c7b')
}

const inside = 15.04
const outside = 25.8,
  columns = 40,
  rows = 112
const first = -19,
  last = 11.9
const { sin, cos, abs } = Math

// The water follows a single descending centreline, independent of the local
// crossfall of the promenade. The coastal pools are split by bars of exposed rock.
function channel(id: JourneyId, z: number) {
  const { side, width, form } = banksById[id]
  const bend = surveys[id].bend
  const basin = form === 'garden'
  const phase = z * 0.46 + bend
  const center = basin ? 17.02 + 0.33 * cos(z) : 18.25 + 0.52 * sin(phase) + 0.31 * cos(z * 1.07 + bend)
  const spread = width * (1 + 0.21 * sin(phase * 1.2) + 0.1 * cos(z * 2.3))
  const y = basin ? 0.32 : grade(id, 18 * side, z) - 0.33
  return {
    center: Math.max(center, 15.22 + 1.3 * spread),
    spread: basin ? Math.min(spread, 1.01) : spread,
    y
  }
}

function sample(id: JourneyId, x: number, z: number) {
  const { form, side, rise } = banksById[id]
  const basin = form === 'garden'
  const ax = abs(x)
  const margin = ax - inside
  const edge = basin ? 19 : outside
  const end = basin ? Math.min(z - 1, 9 - z) : Math.min(z - first, last - z)
  const shelf = fade(margin, 0, basin ? 0.33 : 1.5)
  const base = grade(id, x, z)
  const phase = surveys[id].bend + Math.sign(x)
  const t = z * 0.66 + phase
  const ridge = sin(t + ax * 0.74) + 0.52 * cos(t * 1.63 - ax * 1.2) + 0.24 * sin(t * 3.2 + ax * 2.67)
  const grain = cos(4.7 * x + 1.33 * z) * sin(3.86 * z - 1.37 * x)
  const ledge = form === 'ledge' || form === 'ice'
  const bluff = fade(margin, 0.25, 6.8)
  const strata = ledge ? Math.tanh(3.5 * sin(ridge * 3.1 + ax * 2.24 + t)) : 0.45 * cos(ax * 1.88 + t * 0.61)
  const scarp = rise * (0.32 + 0.21 * ridge + 0.085 * strata + 0.31 * bluff)
  let y = base - 0.075 + shelf * (scarp + 0.102 * grain)
  const { center, spread, y: level } = channel(id, z)
  const wet = Math.sign(x) === side
  const u = (ax - center) / (spread || 1)
  if (wet) {
    // Let visitors look over the inner lip. The rockier ridge rises on
    // the far shore instead of walling the channel off from the walk.
    if (basin) y = Math.max(y, 0.48 + 0.09 * ridge)
    else if (u < 0) y = base - 0.075 + shelf * (scarp * 0.115 + 0.085 * grain)
    const crossing = id === 'tidewatch' ? fade(cos(t * 1.71), 0.35, 0.94) : 0
    const close = 1 - fade(end, basin ? 0.6 : 2.2, basin ? 1.22 : 3.62)
    const bed = level - 0.29 + 0.32 * Math.min(3.7, u * u) + 0.106 * grain + 0.57 * (crossing + close)
    y = T.MathUtils.lerp(y, bed, 1 - fade(abs(u), 1.14, basin ? 1.49 : 2.42))
  }
  if (wet && u < 0 && !basin) y = Math.min(y, base + 0.14 + shelf * (0.08 * ridge + 0.04 * grain))
  const apron = Math.min(end, edge - ax)
  y = T.MathUtils.lerp(basin ? 0.42 : -4.3, y, fade(apron, 0, basin ? 0.18 : 1.84))
  return { y, level, u, wet }
}

// Interpolate the exact triangle under a root or stone. Sampling the continuous
// erosion field directly would leave gaps on steep, fractured rock faces.
function seat(id: JourneyId, x: number, z: number) {
  if (banksById[id].form === 'garden') return sample(id, x, z).y
  const dx = (outside - inside) / columns,
    dz = (last - first) / rows
  const u = (x - (x < 0 ? -outside : inside)) / dx,
    v = (z - first) / dz
  const a = fract(u),
    b = fract(v),
    x0 = x - a * dx,
    z0 = z - b * dz
  const left = sample(id, x0, z0 + dz).y,
    right = sample(id, x0 + dx, z0).y
  if (a + b < 1) return (1 - a - b) * sample(id, x0, z0).y + a * right + b * left
  return (a + b - 1) * sample(id, x0 + dx, z0 + dz).y + (1 - a) * left + (1 - b) * right
}

export function bankHeight(id: JourneyId, x: number, z: number): number | undefined {
  if (banksById[id].form === 'garden' || abs(x) < inside || abs(x) > 23.5 || z < first + 2 || z > last - 2) return
  const s = sample(id, x, z)
  if (!s.wet || abs(s.u) > 1.34) return seat(id, x, z)
}

// Scatter windblown clumps at exposed roots and along the actual wet edge.
// The garden grows these as a single batch, separate from the short turf.
export function shoreline(id: JourneyId) {
  const { side, form } = banksById[id]
  const tufts: V[] = []
  if (id === 'aurora-post' || id === 'northern-lights') return tufts
  const basin = form === 'garden'
  let seed = Math.round(200 * Math.abs(surveys[id].bend)) + id.length
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < (basin ? 52 : 171); i++) {
    const z0 = basin ? 1.6 + rand() * 6.8 : -16 + rand() * 25
    const { center, spread } = channel(id, z0)
    const waterside = side && (basin || rand() < 0.6)
    const x0 = waterside
      ? side * (center + (rand() > 0.5 ? 1 : -1) * spread * (0.93 + 0.48 * rand()))
      : (i % 2 ? -1 : 1) * (15.7 + rand() * 6.1)
    for (let j = 0; j < 8; j++) {
      const z = z0 + rand() * 0.8 - 0.4
      const x = x0 + rand() * 0.62 - 0.31
      if (abs(x) < 15.4 || (basin && x > 18.72)) continue
      const y = seat(id, x, z)
      if (side === Math.sign(x) && y < channel(id, z).y - 0.05) continue
      tufts.push([x, y - 0.024, z])
    }
  }
  return tufts
}

// A small repeating height field for soil grains, erosion and exposed stone.
// Generate it once per field without advancing the set's random sequence.
function grit() {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  const { lerp } = T.MathUtils
  function octave(x: number, z: number, n: number) {
    const cell = size / n
    const i = Math.floor(x / cell),
      j = Math.floor(z / cell)
    const hash = (u: number, v: number) => fract(sin((u % n) * 11.61 + (v % n) * 83.1) * 15194.74)
    const a = fade(x / cell - i, 0, 1),
      b = fade(z / cell - j, 0, 1)
    return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b)
  }
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const vein = abs(octave(x, z, 6) * 2 - 1)
      const p = 136 + vein * 34 + octave(x, z, 15) * 21 + octave(x, z, 33) * 29 + octave(x, z, 128) * 35
      data.set([p, p, p, 255], 4 * (z * size + x))
    }
  }
  const map = new T.DataTexture(data, size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

function earth(id: JourneyId, sign: number) {
  const { form, cover, stone } = banksById[id]
  const basin = form === 'garden'
  const g = new T.PlaneGeometry(1, 1, basin ? 24 : columns, basin ? 48 : rows)
  const { position: p, uv } = g.attributes
  const color = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  const soil = new T.Color(cover),
    rock = new T.Color(stone),
    tint = new T.Color()
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i),
      v = 1 - uv.getY(i)
    const x = sign * inside + (sign < 0 ? u - 1 : u) * ((basin ? 19 : outside) - inside)
    const z = basin ? 1 + 8 * v : first + (last - first) * v
    const { y } = sample(id, x, z)
    p.setXYZ(i, x, y, z)
    uv.setXY(i, (x + 0.48 * y) * 0.92, (z - 0.37 * y) * 0.92)
  }
  g.computeVertexNormals()
  const n = g.attributes.normal
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const wet = Math.sign(x) === banksById[id].side
    const level = channel(id, z).y
    const shelf = sin(9 * y + 0.6 * x + 0.43 * z)
    const exposure = fade(1 - n.getY(i), 0.055, 0.44)
    const moisture = wet ? 1 - fade(y - level, -0.05, 0.37) : 0
    const band = form === 'ledge' ? 0.65 + 0.23 * shelf : form === 'dune' ? 0.09 : 0.18
    tint.copy(soil).lerp(rock, Math.min(1, band + exposure * 0.73 + moisture * 0.3))
    tint.multiplyScalar((1.21 + 0.16 * shelf + 0.24 * cos(x * 1.67 - z)) * (1 - 0.54 * moisture))
    color.setXYZ(i, tint.r, tint.g, tint.b)
  }
  g.setAttribute('color', color)
  return g
}

// Use a single instanced weathered cobble, varying flattening, bedding angle
// and size. The vertex offsets are a function of position to keep seams shut.
function deposits(parent: T.Group, id: JourneyId, mat: T.MeshStandardMaterial) {
  const { form, side, stone, cover } = banksById[id]
  const basin = form === 'garden'
  const g = new T.IcosahedronGeometry(1, 1)
  const { position: p } = g.attributes
  const color = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const r = 1 + 0.125 * cos(6 * x + 3 * y) * sin(z * 7 - x * 2)
    p.setXYZ(i, x * r, Math.tanh(1.56 * y) * r, z * r)
    const t = 0.84 + 0.22 * y + 0.14 * cos(13 * y + x)
    color.setXYZ(i, t, t, t)
  }
  g.setAttribute('color', color)
  g.computeVertexNormals()
  const count = basin ? 42 : form === 'dune' ? 65 : 152
  const mesh = new T.InstancedMesh(g, mat, count)
  mesh.name = 'Shore deposits'
  mesh.castShadow = mesh.receiveShadow = true
  const pose = new T.Object3D()
  const base = new T.Color(stone),
    moss = new T.Color(cover),
    tint = new T.Color()
  let seed = Math.floor(998 * surveys[id].bend)
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < count; i++) {
    const z = basin ? 1.62 + rand() * 6.76 : -16.67 + rand() * 26
    const { center, spread } = channel(id, z)
    const wet = side !== 0 && (basin || i % 3 !== 0)
    const x = wet
      ? side * (center + (i % 2 ? -1 : 1) * spread * (0.72 + 0.52 * rand()))
      : (i % 2 ? -1 : 1) * (16.72 + rand() * 6.32)
    const r =
      (0.12 + 0.83 * rand() ** 3) * (basin ? 0.29 : wet ? 0.57 : form === 'dune' ? 0.45 : form === 'ledge' ? 1.87 : 1.3)
    const y = seat(id, x, z)
    pose.position.set(x, y - 0.045 * r, z)
    pose.scale.set(r * (0.74 + 0.34 * rand()), r * (0.28 + rand() * 0.56), r * (0.62 + 0.55 * rand()))
    pose.rotation.set(rand() * 0.54 - 0.27, rand() * Math.PI, rand() * 0.66 - 0.33)
    pose.updateMatrix()
    mesh.setMatrixAt(i, pose.matrix)
    mesh.setColorAt(
      i,
      tint
        .copy(base)
        .lerp(moss, rand() * 0.35)
        .multiplyScalar((wet ? 0.78 : 1.12) * (0.68 + 0.8 * rand()))
    )
  }
  parent.add(mesh)
}

function flow(k: Kit, id: JourneyId, parent: T.Group, texture: T.DataTexture) {
  const { side, water, form } = banksById[id]
  const basin = form === 'garden'
  const g = new T.PlaneGeometry(1, 1, 12, basin ? 44 : 128)
  const { position: p, uv } = g.attributes
  const color = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  const deep = new T.Color(water),
    foam = new T.Color('#cce5df'),
    tint = new T.Color()
  for (let i = 0; i < p.count; i++) {
    const across = (uv.getX(i) - 0.5) * 2.5
    const z = T.MathUtils.lerp(basin ? 1.47 : first + 2, basin ? 8.53 : last - 2, 1 - uv.getY(i))
    const { center, spread, y } = channel(id, z)
    const x = side * center + across * spread
    const wave = sin(z * 7 + x * 3) * cos(z * 6 - x * 2)
    p.setXYZ(i, x, y + 0.012 * wave, z)
    uv.setXY(i, x * 0.47, z * 0.93)
    const shore = fade(abs(across), 0.55, 1.07)
    const rapids = fade(-z, 1, 4) * (1 - fade(-z, 8, 11))
    tint.copy(deep).lerp(foam, (0.23 * shore + 0.11 * rapids) * (0.68 + 0.62 * wave))
    color.setXYZ(i, tint.r, tint.g, tint.b)
  }
  g.setAttribute('color', color)
  g.computeVertexNormals()
  // Share the pixel source, never a mutable sampler with the dry bank.
  const ripples = texture.clone()
  ripples.needsUpdate = true
  k.cleanup.push(() => ripples.dispose())
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    bumpMap: ripples,
    bumpScale: 0.026,
    roughness: 0.195,
    emissive: deep,
    emissiveIntensity: 0.16,
    envMapIntensity: 0.68,
    metalness: 0.28
  })
  const mesh = new T.Mesh(g, mat)
  mesh.name = 'Watercourse'
  mesh.receiveShadow = true
  parent.add(mesh)
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')
  k.ticks.push((t) => {
    if (reduced && reduced.matches) return
    ripples.offset.set(0.022 * sin(t * 0.63), -((t * (basin ? 0.058 : 0.26)) % 1))
  })
}

// Floating crowns cluster on the slack water at the foot of the grade.
// Notched pads and two staggered rings of petals share one lit draw.
function lilies(id: JourneyId, parent: T.Group) {
  const p: number[] = [],
    colors: number[] = [],
    faces: number[] = []
  function vertex(x: number, y: number, z: number, tint: T.Color) {
    p.push(x, y, z)
    colors.push(tint.r, tint.g, tint.b)
    return p.length / 3 - 1
  }
  const side = banksById[id].side
  const shade = new T.Color(),
    gold = new T.Color('#efad31'),
    tip = new T.Color('#fff8e8'),
    base = new T.Color('#d87d99')
  for (let i = 0; i < 24; i++) {
    const z = 2.6 + Math.floor(i / 6) * 1.43 + sin(i * 1.85) * 0.53
    const { center, spread, y } = channel(id, z)
    const x = side * center + spread * (0.29 * cos(i * 1.72) + 0.21 * sin(z * 2.3))
    const r = 0.115 + 0.063 * cos(i * 2.71),
      h = y + 0.015 + i * 0.00055
    const root = vertex(x, h, z, shade.set('#334925'))
    for (let j = 0; j <= 18; j++) {
      const a = i * 2.7 + j * 0.328
      const v = vertex(
        x + sin(a) * r,
        h + 0.008 * (1 + sin(4 * a)),
        z + cos(a) * r,
        shade.set('#80a341').multiplyScalar(0.78 + 0.28 * sin(i * 1.56) + 0.1 * (j % 2))
      )
      if (j) faces.push(root, v - 1, v)
    }
    if (i % 5 !== 0) continue
    const heart = vertex(x, h + 0.063, z, gold)
    for (let j = 0; j < 18; j++) {
      const a = j * 2.793
      const d = j < 9 ? 0.124 : 0.091
      const rise = j < 9 ? 0.054 : 0.091
      const edge = vertex(x + 0.037 * sin(a), h + 0.053, z + 0.037 * cos(a), gold)
      const l = vertex(x + 0.58 * d * sin(a - 0.48), h + 0.05, z + 0.58 * d * cos(a - 0.48), base)
      const r = vertex(x + 0.58 * d * sin(a + 0.48), h + 0.05, z + 0.58 * d * cos(a + 0.48), base)
      const v = vertex(x + d * sin(a), h + rise, z + d * cos(a), tip)
      faces.push(heart, l, edge, edge, r, heart, l, v, edge, edge, v, r)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(faces)
  g.computeVertexNormals()
  const pads = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      roughness: 0.53
    })
  )
  pads.name = 'Water lilies'
  pads.receiveShadow = true
  parent.add(pads)
}

export function banks(k: Kit, id: JourneyId): void {
  const { form, side } = banksById[id]
  const texture = grit()
  k.cleanup.push(() => texture.dispose())
  const group = k.add(new T.Group(), [0, 0, 0])
  group.name = bankNames[id]
  const material = new T.MeshStandardMaterial({
    map: texture,
    bumpMap: texture,
    bumpScale: 0.032,
    vertexColors: true,
    roughness: form === 'ice' ? 0.47 : 0.91
  })
  for (const sign of form === 'garden' ? [1] : [-1, 1]) {
    const land = new T.Mesh(earth(id, sign), material)
    land.name = sign < 0 ? 'West bank' : 'East bank'
    land.receiveShadow = land.castShadow = true
    group.add(land)
  }
  deposits(group, id, material)
  if (side) flow(k, id, group, texture)
  if (['kitchen', 'museum-1960s', 'museum-1970s', 'storm-orchard', 'star-ferry', 'star-deck', 'concert-stage'].includes(id)) lilies(id, group)
  if (form === 'garden') {
    // The ship's shallow planted filter sits in a steel tray projecting
    // from the galley deck. Brace its underside back against the hull.
    const alloy = '#546171'
    k.box([17, -0.03, 5], [4, 0.25, 8.12], alloy, undefined, group)
    for (const z of [1.02, 8.98]) {
      k.box([17, 0.28, z], [4, 0.59, 0.19], alloy, undefined, group)
      k.box([17, 0.58, z], [3.8, 0.035, 0.084], '#a7ebce', undefined, group, true)
    }
    for (const x of [15.09, 18.94]) k.box([x, 0.28, 5], [0.16, 0.59, 8], alloy, undefined, group)
    for (const z of [1.3, 3.76, 6.24, 8.7]) k.beam([15.45, -1.28, z], [18.64, -0.1, z], 0.12, alloy, group)
  }
}
