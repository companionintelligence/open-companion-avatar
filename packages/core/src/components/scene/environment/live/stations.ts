import * as T from 'three'
import { type Kit, type V, tau } from '../dioramas/kit'
import { assemble, box, cyl, graphic, group, motion, ring, wire } from '../museum/kit'
import type { JourneyId } from '../environmentTypes'
import { grade, surveys } from './places'

type Site = JourneyId
const ink = '#19232b',
  steel = '#7c8c92',
  ivory = '#eddcba',
  alloy = '#c4c9c7',
  copper = '#b16a43'
const red = '#bb402b',
  brass = '#d2a65f',
  oak = '#804c36',
  slate = '#40525a',
  green = '#3d7265'
const sides = [-1, 1]

// Oil paint and enamel. Project a fine hammered finish onto the baked casting
// in metres, keeping the grain the same size on dial rims and cabinet faces.
function finish(k: Kit, root: T.Group) {
  assemble(root)
  const pixels = new Uint8Array(64 * 64 * 4)
  let seed = 1
  for (let i = 0; i < pixels.length; i += 4) {
    seed = Math.imul(seed, 16807) >>> 0
    const v = 215 + (seed >>> 27)
    pixels.set([v, v, v, 255], i)
  }
  const skin = new T.DataTexture(pixels, 64, 64)
  skin.wrapS = skin.wrapT = T.RepeatWrapping
  skin.magFilter = T.LinearFilter
  skin.minFilter = T.LinearMipmapLinearFilter
  skin.generateMipmaps = true
  skin.needsUpdate = true
  k.cleanup.push(() => skin.dispose())
  root.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    const m = node.material
    if (m.map instanceof T.CanvasTexture) {
      const print = m.map
      k.cleanup.push(() => print.dispose())
    } else if (m instanceof T.MeshStandardMaterial && m.vertexColors) {
      const { position: p, normal: n, color } = node.geometry.attributes
      const uv = new T.BufferAttribute(new Float32Array(p.count * 2), 2)
      for (let i = 0; i < p.count; i++) {
        const horizontal = Math.abs(n.getY(i)) > 0.65
        uv.setXY(i, (Math.abs(n.getX(i)) > 0.65 ? p.getZ(i) : p.getX(i)) * 4, (horizontal ? p.getZ(i) : p.getY(i)) * 4)
        const ao = 0.84 + 0.16 * n.getY(i)
        color.setXYZ(i, color.getX(i) * ao, color.getY(i) * ao, color.getZ(i) * ao)
      }
      node.geometry.setAttribute('uv', uv)
      m.color.setScalar(1.18)
      m.metalness = 0.29
      m.roughness = 0.51
      m.map = m.bumpMap = skin
      m.bumpScale = 0.002
      node.receiveShadow = node.castShadow = true
    }
  })
}

// The walk surface slopes beneath the bench. Lay the occlusion patch on
// that same surface, rather than casting a second shadow through the air.
function contact(k: Kit, id: Site, [x, , z]: V, w: number, d: number) {
  const patch = k.shadow([x, 0, z], w, d)
  patch.geometry.dispose()
  patch.geometry = new T.PlaneGeometry(w, d, 10, 6)
  const p = patch.geometry.attributes.position
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.016 + grade(id, x + p.getX(i), z - p.getY(i)))
  return patch
}

function plate(g: T.Group, text: string, at: V, width: number, height: number, paint = ink, lettering = ivory) {
  box(g, paint, ...at, width, height, 0.016, 0.007)
  if (typeof document === 'undefined') return
  graphic(
    g,
    at[0],
    at[1],
    at[2] + 0.0085,
    width * 0.97,
    height * 0.92,
    (ctx, w, h) => {
      ctx.fillStyle = paint
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = lettering
      ctx.lineWidth = 1.6
      ctx.strokeRect(3, 3, w - 6, h - 6)
      ctx.fillStyle = lettering
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold ' + Math.round(h * 0.61) + 'px monospace'
      ctx.fillText(text, w * 0.5, h * 0.53, w * 0.83)
      for (const f of [0.039, 0.961]) {
        ctx.beginPath()
        ctx.arc(w * f, h * 0.5, 3, 0, tau)
        ctx.fill()
      }
    },
    384
  )
}

function gauge(g: T.Group, at: V, r: number, clock = false) {
  const [x, y, z] = at
  cyl(g, ink, x, y, z, r, 0.064, 'z', 40)
  cyl(g, ivory, x, y, z + 0.034, r * 0.9, 0.008, 'z', 40)
  ring(g, brass, x, y, z + 0.039, r * 0.92, r * 0.055)
  const dial = group(g, x, y, z + 0.04)
  for (let i = 0; i < 60; i++) {
    if (!clock && i > 22 && i < 38) continue
    const a = (i * tau) / 60
    box(
      dial,
      i % 5 ? slate : ink,
      Math.sin(a) * r * 0.762,
      Math.cos(a) * r * 0.762,
      0,
      0.007,
      (i % 5 ? 0.08 : 0.17) * r,
      0.005
    ).rotation.z = -a
  }
  if (clock) box(dial, ink, r * 0.18, r * 0.15, 0.006, r * 0.53, 0.019, 0.005).rotation.z = 0.68
  const hand = motion(dial, 'needle', 'spin', 0, 0, 0.011)
  box(hand, red, 0, 0.29 * r, 0, 0.013, r * 0.86, 0.008)
  cyl(dial, brass, 0, 0, 0.018, r * 0.08, 0.02, 'z')
  return hand
}

function horn(g: T.Group, at: V, angle: number, size = 1) {
  const h = group(g, ...at)
  h.rotation.y = angle
  h.rotation.x = 0.22
  h.scale.setScalar(size)
  cyl(h, slate, 0, 0, -0.11, 0.086, 0.21, 'z')
  for (let i = 0; i <= 8; i++) {
    const r = 0.08 + i * i * 0.0023,
      z = 0.023 * i
    ring(h, i === 8 ? ink : alloy, 0, 0, z, r, 0.024)
  }
  cyl(h, ink, 0, 0, 0.11, 0.14, 0.04, 'z')
  cyl(h, alloy, 0, 0, 0.165, 0.04, 0.115, 'z')
}

// A patch cord actually returns to a socket. Keep its slack against the fascia.
function handset(g: T.Group, x: number, y: number, paint: string) {
  wire(g, ink, 0.009, [
    [x, y - 0.17, 0.307],
    [x * 0.56, y - 0.49, 0.35],
    [0, y - 0.57, 0.342],
    [-x * 0.2, y - 0.27, 0.345]
  ])
  box(g, paint, x, y, 0.316, 0.054, 0.31, 0.053, 0.023)
  for (const side of sides) {
    box(g, paint, x, y + side * 0.144, 0.283, 0.089, 0.094, 0.095, 0.032)
    cyl(g, ink, x, y + side * 0.144, 0.232, 0.048, 0.028, 'z')
  }
}

function mast(g: T.Group, h: number) {
  cyl(g, steel, 0, h * 0.5 - 0.05, 0, 0.067, h + 0.1)
  cyl(g, ink, 0, 0.04, 0, 0.28, 0.09)
  for (let i = 0; i < 6; i++)
    cyl(g, alloy, 0.224 * Math.cos((i * tau) / 6), 0.095, 0.224 * Math.sin((i * tau) / 6), 0.02, 0.025, 'y', 6)
  for (const y of [0.16, h - 0.06]) cyl(g, alloy, 0, y, 0, 0.088, 0.076)
}

function grille(g: T.Group, [x, y, z]: V, width: number, count: number) {
  for (let i = 0; i < count; i++) box(g, ink, x, y + (i - (count - 1) / 2) * 0.026, z, width, 0.013, 0.014)
}

function runAerial(g: T.Group, x: number, y: number, h: number) {
  cyl(g, ink, x, y, -0.12, 0.035, 0.12)
  cyl(g, steel, x, y + h * 0.5, -0.12, 0.009, h)
  cyl(g, red, x, y + h, -0.12, 0.015, 0.04)
}

/** Story-specific housings share one physical push-to-talk position. */
export function station(k: Kit, id: Site, x: number, z: number) {
  const g = k.add(new T.Group(), [x, grade(id, x, z), z])
  g.name = 'Relay radio'
  const accent = surveys[id].accent
  let pointer: T.Group | undefined
  switch (id) {
    case 'old-gate':
    case 'northern-lights':
    case 'star-deck':
    case 'concert-stage': {
      const camp = id === 'northern-lights'
      const portable = camp || id === 'concert-stage'
      const paint = camp ? red : id === 'star-deck' ? alloy : id === 'old-gate' ? oak : ink
      if (portable) {
        for (const s of sides) for (const t of sides)
          cyl(g, steel, s * 0.272, 0.473, t * 0.172, 0.024, 1.064).rotation.x = t * -0.26
      } else {
        box(g, paint, 0, 0.474, 0, 0.391, 0.984, 0.27, 0.045)
        box(g, ink, 0, 0.037, 0, 0.594, 0.093, 0.49, 0.036)
      }
      box(g, paint, 0, 1.21, 0, 0.7, 0.582, 0.426, 0.032)
      box(g, slate, 0, 1.25, 0.211, 0.643, 0.415, 0.031, 0.014)
      pointer = gauge(g, [0.105, 1.293, 0.227], 0.124)
      grille(g, [-0.17, 1.291, 0.231], 0.19, 6)
      if (portable) runAerial(g, -0.239, 1.49, camp ? 0.74 : 0.51)
      else handset(g, -0.281, 1.19, ink)
      plate(g, camp ? 'BASE' : id === 'star-deck' ? 'HAB  04' : id === 'old-gate' ? 'QUARRY' : 'STAGE  L',
        [0.146, 1.101, 0.229], 0.244, 0.06)
      break
    }
    case 'kitchen':
      // Outdoor telephone under a folded sheet-metal rain hood.
      box(g, green, 0, 0.7, -0.16, 0.34, 1.52, 0.2, 0.034)
      box(g, '#caaa75', 0, 1.22, 0.025, 0.61, 0.74, 0.39, 0.044)
      box(g, green, 0, 1.65, 0, 0.75, 0.046, 0.69, 0.019).rotation.x = 0.14
      handset(g, -0.216, 1.25, red)
      ring(g, ink, 0.067, 1.24, 0.231, 0.111, 0.018)
      for (let i = 0; i < 10; i++)
        cyl(
          g,
          slate,
          0.067 + 0.082 * Math.cos(i * 0.58),
          1.24 + 0.082 * Math.sin(i * 0.58),
          0.231,
          0.016,
          0.018,
          'z',
          10
        )
      plate(g, 'GROWERS   03', [0.036, 1.486, 0.228], 0.415, 0.092, green)
      break
    case 'workshop':
      mast(g, 2.14)
      box(g, '#bd7a2a', 0, 1.13, 0.18, 0.34, 0.51, 0.24, 0.05)
      grille(g, [0, 1.24, 0.306], 0.202, 6)
      for (let i = 0; i < 6; i++)
        for (const s of sides)
          box(g, (i + s * 0.5 + 0.5) % 2 ? ink : ivory, 0.106 * s, 1.47 + i * 0.118, 0, 0.21, 0.12, 0.043)
      plate(g, 'SWEEP', [0, 1.024, 0.306], 0.264, 0.083, ink, '#fbc243')
      break
    case 'observatory': {
      for (let i = 0; i < 3; i++) {
        const a = (tau * i) / 3
        wire(g, alloy, 0.027, [
          [0.45 * Math.sin(a), -0.07, 0.45 * Math.cos(a)],
          [0.15 * Math.sin(a), 1, 0.15 * Math.cos(a)],
          [0, 1.42, 0]
        ])
      }
      box(g, slate, 0, 1.06, 0.084, 0.54, 0.263, 0.438, 0.023)
      const dish = group(g, 0, 1.56, 0)
      dish.rotation.x = -0.66
      dish.rotation.y = -0.34
      for (let i = 1; i < 10; i++) ring(dish, i === 9 ? steel : ivory, 0, 0, 0.0022 * i * i, 0.043 * i, 0.03)
      for (const s of sides)
        wire(dish, ink, 0.009, [
          [s * 0.34, 0, 0.14],
          [s * 0.17, 0.03, 0.241],
          [0, 0.06, 0.352]
        ])
      cyl(dish, brass, 0, 0.06, 0.354, 0.054, 0.08, 'z')
      plate(g, 'LAKE   /   21 CM', [0, 1.127, 0.31], 0.39, 0.07)
      break
    }
    case 'record-shop':
      mast(g, 1.06)
      box(g, oak, 0, 0.96, 0, 0.77, 0.15, 0.56, 0.044)
      for (const s of sides) {
        wire(g, alloy, 0.018, [
          [s * 0.25, 1, 0.06],
          [s * 0.25, 1.36, 0.06],
          [s * 0.13, 1.44, 0.12]
        ])
        box(g, alloy, s * 0.128, 1.45, 0.135, 0.151, 0.219, 0.144, 0.067)
        grille(g, [s * 0.128, 1.451, 0.207], 0.092, 6)
      }
      plate(g, 'ON AIR', [0, 1.005, 0.286], 0.45, 0.111, '#a52415')
      break
    case 'retrofutura':
      mast(g, 2.15)
      for (const s of sides) horn(g, [s * 0.136, 2, 0], s * 1.06, 0.85)
      box(g, green, 0, 1.19, 0.116, 0.48, 0.54, 0.348, 0.056)
      grille(g, [0, 1.23, 0.299], 0.315, 7)
      plate(g, 'BAY    07', [0, 1.382, 0.294], 0.39, 0.106)
      break
    case 'datacenter-1970s':
      box(g, '#67756c', 0, 0.582, 0, 0.73, 1.26, 0.616, 0.037)
      for (const s of sides) cyl(g, steel, s * 0.236, 1.34, 0, 0.19, 0.066, 'z')
      for (const s of sides) cyl(g, ink, s * 0.236, 1.34, 0.036, 0.08, 0.012, 'z')
      box(g, ivory, 0, 1.167, 0.169, 0.73, 0.188, 0.354, 0.025)
      plate(g, 'BRANCH   /   12', [0, 1.179, 0.35], 0.528, 0.107)
      grille(g, [0, 0.681, 0.311], 0.452, 10)
      break
    case 'museum-1960s':
      box(g, oak, 0, 0.898, 0, 0.645, 1.881, 0.45, 0.042)
      box(g, ink, 0, 1.337, 0.228, 0.564, 0.56, 0.028)
      for (const s of sides)
        for (let i = 0; i < 6; i++) cyl(g, brass, s * 0.154, 1.159 + i * 0.071, 0.253, 0.026, 0.025, 'z')
      for (const s of sides)
        wire(g, s < 0 ? red : alloy, 0.012, [
          [s * 0.154, 1.23, 0.266],
          [s * 0.201, 0.801, 0.339],
          [s * 0.089, 0.61, 0.363],
          [0, 1.409, 0.27]
        ])
      plate(g, 'RECORDS', [0, 1.736, 0.23], 0.537, 0.103)
      break
    case 'museum-1970s':
      mast(g, 2.27)
      cyl(g, '#f5b941', 0, 2.016, 0.057, 0.376, 0.058, 'z')
      plate(g, 'BUS', [0, 2.034, 0.099], 0.513, 0.188, '#f5b941', ink)
      box(g, '#d4a43f', 0, 1.113, 0.166, 0.35, 0.375, 0.248, 0.03)
      grille(g, [0, 1.197, 0.292], 0.24, 5)
      break
    case 'museum-1980s':
      mast(g, 1.49)
      box(g, red, 0, 1.243, 0, 0.734, 0.068, 0.246, 0.03)
      for (const s of sides) {
        box(g, '#98aba9', s * 0.266, 1.127, 0.072, 0.219, 0.38, 0.27, 0.044)
        grille(g, [s * 0.266, 1.155, 0.209], 0.15, 9)
        cyl(g, ink, s * 0.266, 0.997, 0.218, 0.03, 0.05, 'z')
        wire(g, ink, 0.008, [
          [s * 0.295, 1, 0.074],
          [s * 0.224, 0.703, 0.213],
          [0, 0.587, 0.136],
          [0, 0.83, 0.027]
        ])
      }
      plate(g, 'A • 14', [0, 1.54, 0], 0.482, 0.222, red)
      break
    case 'museum-1990s':
      mast(g, 2.45)
      for (let i = 0; i < 7; i++) cyl(g, i === 1 ? red : steel, 0, 1.536 + i * 0.134, 0, 0.013, 0.89 - i * 0.045, 'x')
      box(g, '#b8b8ac', 0, 1.057, 0.083, 0.65, 0.34, 0.419, 0.032)
      plate(g, '9600    BAUD', [0, 1.142, 0.298], 0.486, 0.084)
      break
    case 'gaussian-workshop':
      for (const s of sides) box(g, ivory, s * 0.247, 0.548, 0, 0.074, 1.267, 0.48, 0.018)
      box(g, slate, 0, 1.212, 0.071, 0.71, 0.536, 0.447, 0.051)
      box(g, ink, 0, 1.253, 0.298, 0.596, 0.306, 0.015)
      cyl(g, alloy, 0, 1.531, 0, 0.065, 0.16, 'z')
      cyl(g, ink, 0, 1.531, 0.078, 0.04, 0.035, 'z')
      for (let i = 0; i < 7; i++)
        box(g, new T.Color().setScalar((i / 6) ** 2).getStyle(), (i - 3) * 0.071, 1.245, 0.31, 0.069, 0.1, 0.008)
      break
    case 'none':
      mast(g, 1.532)
      horn(g, [0, 1.538, 0], 0.45, 1.34)
      box(g, ink, 0, 1, 0.081, 0.518, 0.31, 0.438, 0.03)
      plate(g, 'QUIET', [0, 1.095, 0.31], 0.384, 0.086, red)
      break
    case 'cinder-gate':
      cyl(g, '#99422f', 0, 0.687, 0, 0.311, 1.483)
      for (const y of [0.051, 0.16, 0.768, 1.363]) cyl(g, brass, 0, y, 0, 0.336, 0.043)
      for (const s of sides)
        wire(g, copper, 0.059, [
          [0, 1.38, 0],
          [s * 0.21, 1.717, 0],
          [s * 0.302, 1.669, 0.15]
        ])
      for (const s of sides) cyl(g, brass, s * 0.302, 1.669, 0.173, 0.094, 0.081, 'z')
      plate(g, 'FAR POST', [0, 1.231, 0.304], 0.466, 0.118)
      break
    case 'tidewatch':
      mast(g, 2)
      ring(g, red, 0, 1.58, 0, 0.295, 0.062)
      for (const s of sides) {
        cyl(g, ivory, s * 0.29, 1.58, 0, 0.064, 0.105)
        cyl(g, ivory, 0, 1.58 + s * 0.29, 0, 0.064, 0.105, 'x')
      }
      box(g, '#798983', 0, 1.067, 0.058, 0.576, 0.431, 0.382, 0.03)
      handset(g, 0.192, 1.067, ink)
      plate(g, 'VHF 16', [-0.086, 1.162, 0.256], 0.29, 0.094)
      break
    case 'aurora-post':
      for (const s of sides) {
        box(g, red, s * 0.305, 0.483, 0, 0.04, 1.18, 0.258)
        runAerial(g, s * 0.3, 1.284, s < 0 ? 1.46 : 1.04)
      }
      box(g, '#da6c31', 0, 1.115, 0, 0.719, 0.539, 0.53, 0.06)
      pointer = gauge(g, [0, 1.181, 0.284], 0.126)
      break
    case 'storm-orchard':
      box(g, oak, 0, 0.701, -0.086, 0.296, 1.58, 0.26, 0.015)
      box(g, '#944927', 0, 1.267, 0.005, 0.548, 0.706, 0.419, 0.023)
      handset(g, -0.182, 1.288, ink)
      for (const s of sides) cyl(g, brass, 0.157 * s, 1.695, 0, 0.109, 0.088, 'z')
      cyl(g, brass, 0.136, 1.286, 0.232, 0.081, 0.061, 'z')
      wire(g, ink, 0.017, [
        [0.139, 1.286, 0.26],
        [0.139, 1.414, 0.289],
        [0.139, 1.414, 0.354]
      ])
      break
    case 'star-ferry':
      cyl(g, steel, 0, 0.462, 0, 0.237, 1.06, 'y', 8)
      for (let i = 0; i < 5; i++) cyl(g, i === 3 ? alloy : ink, 0, 0.44 + i * 0.082, 0, 0.266, 0.036, 'y', 8)
      cyl(g, ivory, 0, 1.037, 0, 0.356, 0.313, 'y', 8)
      for (const s of sides)
        wire(g, alloy, 0.042, [
          [s * 0.18, 1.163, 0],
          [s * 0.382, 1.62, 0],
          [s * 0.237, 1.832, 0]
        ])
      for (let i = 0; i < 3; i++)
        ring(g, i === 1 ? steel : slate, 0, 1.566, 0, 0.182 + i * 0.045, 0.017).rotation.y = i * 0.58
      break
  }
  // Hand target in episodes.ts, centred on the face of the push switch.
  box(g, slate, 0, 1, 0.17, 0.172, 0.147, 0.352, 0.016)
  cyl(g, brass, 0, 1, 0.355, 0.054, 0.023, 'z')
  cyl(g, ink, 0, 1, 0.375, 0.04, 0.031, 'z')
  finish(k, g)
  const led = k.halo([0, 1, 0.414], 0.46, accent, 0.78, g)
  const reply = k.add(new T.PointLight(accent, 0, 1.35), [0, 1.1, 0.44], g)
  contact(k, id, [x, 0, z], 2.54, 2.13)
  led.visible = false
  return (active: boolean, t: number) => {
    led.visible = active
    const pulse = 0.57 + 0.36 * Math.cos(t * 8)
    led.material.opacity = pulse
    reply.intensity = active ? pulse * 0.143 : 0
    if (pointer) pointer.rotation.z = active ? 0.41 + 0.11 * Math.cos(t * 6) : 1.71
  }
}

// Work surfaces end at 0.90 m, and every plunger is centred at the hand
// reach in fieldScene. The working instrument behind it varies with the job.
function base(k: Kit, g: T.Group, style: 'timber' | 'cast' | 'folding' | 'cabinet', paint: string, span = 2.65) {
  const leg = span / 2 - 0.16
  if (style === 'timber') {
    for (let i = 0; i < 5; i++)
      k.box([0, 0.844, (i - 2) * 0.212], [span, 0.112, 0.207], i % 2 ? '#cda579' : '#dfb88d', undefined, g)
    for (const s of sides) {
      for (const d of sides) {
        k.box([s * leg, 0.154, d * 0.37], [0.112, 1.29, 0.108], '#b28961', undefined, g)
        box(g, ink, s * leg, 0.723, d * 0.37, 0.13, 0.11, 0.124)
      }
      k.box([s * leg, 0.226, 0], [0.1, 0.096, 0.794], '#c09865', undefined, g)
    }
    k.box([0, 0.252, 0], [span - 0.24, 0.083, 0.154], '#ab815c', undefined, g)
  } else {
    box(g, paint, 0, 0.831, 0, span, 0.138, 1.062, 0.027)
    for (const s of sides) {
      if (style === 'folding') {
        for (const d of sides)
          wire(g, steel, 0.036, [
            [s * (leg - 0.15), -0.45, d * 0.514],
            [s * leg, 0.314, 0],
            [s * (leg - 0.15), 0.79, -d * 0.415]
          ])
        cyl(g, brass, s * leg, 0.314, 0, 0.071, 0.126, 'x')
      } else if (style === 'cast') {
        box(g, paint, s * leg, 0.158, 0, 0.19, 1.232, 0.717, 0.052)
        for (let i = 0; i < 4; i++) box(g, alloy, s * leg, 0.26 + i * 0.093, 0.365, 0.168, 0.029, 0.028)
      } else {
        const x = s * (leg - 0.208)
        box(g, steel, x, 0.16, 0, 0.663, 1.201, 0.96, 0.02)
        for (let i = 0; i < 3; i++) {
          const y = 0.194 + i * 0.216
          box(g, paint, x, y, 0.479, 0.615, 0.198, 0.056, 0.009)
          box(g, alloy, x, y + 0.013, 0.522, 0.23, 0.027, 0.05)
        }
      }
    }
    box(g, ink, 0, 0.604, -0.266, leg * 2, 0.161, 0.116)
  }
}

function reel(g: T.Group, at: V, r: number, film = false) {
  const [x, y, z] = at
  const wheel = motion(g, 'reel', 'spin', x, y, z)
  if (film) {
    cyl(wheel, ink, 0, 0, 0, r * 0.82, 0.108, 'z', 36)
    cyl(wheel, steel, 0, 0, -0.056, r, 0.019, 'z', 36)
    ring(wheel, alloy, 0, 0, 0.066, r, 0.016)
    for (let i = 0; i < 6; i++) {
      const a = (i * tau) / 6
      box(wheel, alloy, r * 0.514 * Math.sin(a), r * 0.514 * Math.cos(a), 0.065, r * 0.27, r * 0.943, 0.018).rotation.z =
        -a
    }
  } else {
    ring(wheel, ink, 0, 0, 0, r, 0.024)
    ring(wheel, alloy, 0, 0, 0, r - 0.022, 0.012)
    for (let i = 0; i < 12; i++) box(wheel, steel, 0, 0, 0, 0.005, r * 1.88, 0.005).rotation.z = (i * Math.PI) / 12
  }
  cyl(wheel, brass, 0, 0, 0.006, r * 0.144, 0.19, 'z')
  return wheel
}

function books(g: T.Group, [x, y, z]: V, count: number, step = 0.057) {
  const colors = [oak, slate, '#676739', '#843e33', green]
  for (let i = 0; i < count; i++) {
    const h = 0.26 + 0.053 * Math.sin(i * 1.53 + x)
    const cx = x + i * step
    box(g, colors[i % 5], cx, y + h / 2, z, step * 0.973, h, 0.23)
    box(g, brass, cx, y + h * 0.8, z + 0.116, step * 0.86, 0.012, 0.005)
  }
}

function projection(g: T.Group, x: number) {
  box(g, ink, x, 1.246, -0.037, 0.46, 0.68, 0.348, 0.061)
  for (const s of sides) box(g, steel, x + s * 0.165, 1.567, 0, 0.072, 0.48, 0.074).rotation.z = -s * 0.42
  cyl(g, slate, x + 0.358, 1.272, -0.006, 0.119, 0.368, 'x')
  cyl(g, brass, x + 0.546, 1.272, -0.006, 0.13, 0.057, 'x')
  grille(g, [x, 1.149, 0.14], 0.267, 8)
  return sides.map((s) => reel(g, [x + s * 0.315, 1.817, 0.098], 0.282, true))
}

function drawers(g: T.Group, x: number, rows: number, cols: number) {
  box(g, oak, x, 0.904 + rows * 0.085, -0.294, cols * 0.26 + 0.058, rows * 0.17 + 0.034, 0.348, 0.013)
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const cx = x + (col - (cols - 1) / 2) * 0.26,
        cy = 1 + row * 0.17
      box(g, (row + col) % 2 ? '#97644b' : '#996e48', cx, cy, -0.118, 0.254, 0.159, 0.035)
      box(g, brass, cx, cy, -0.091, 0.138, 0.061, 0.017)
      box(g, ivory, cx, cy, -0.081, 0.108, 0.039, 0.009)
      cyl(g, ink, cx, cy - 0.05, -0.074, 0.012, 0.054, 'z', 10)
    }
}

function shade(g: T.Group, color: string, title: string) {
  for (const s of sides) {
    cyl(g, oak, s * 1.34, 1.106, -0.387, 0.054, 2.96)
    wire(g, brass, 0.021, [
      [s * 1.34, 1.742, -0.387],
      [s * 1.34, 2.064, 0.176],
      [s * 1.34, 2.327, 0.443]
    ])
  }
  for (let j = -8; j <= 8; j++) {
    const dye = j % 2 ? color : ivory
    box(g, dye, j * 0.167, 2.451, -0.02, 0.167, 0.049, 1.105).rotation.x = 0.233
    box(g, dye, j * 0.167, 2.234, 0.507, 0.167, 0.179, 0.034)
  }
  plate(g, title, [0, 2.252, 0.54], 1.47, 0.205, color)
}

function fruit(g: T.Group, x: number, skin: string) {
  const vessel = group(g, x, 0.917, 0)
  cyl(vessel, oak, 0, 0.072, 0, 0.253, 0.148, 'y', 18)
  for (let i = 0; i < 5; i++)
    ring(vessel, i % 2 ? brass : '#e6b781', 0, 0.036 * i, 0, 0.249, 0.022).rotation.x = Math.PI / 2
  for (let j = 0; j < 10; j++) {
    const r = j === 9 ? 0 : j % 3 === 0 ? 0.087 : 0.174,
      a = (j * tau) / 9
    const apple = new T.Mesh(
      new T.SphereGeometry(0.073, 12, 8),
      new T.MeshStandardMaterial({ color: j % 2 ? skin : '#dda64f' })
    )
    apple.position.set(r * Math.sin(a), 0.211 - 0.17 * r, r * Math.cos(a))
    apple.userData.batch = 'solid'
    vessel.add(apple)
  }
}

// A second site is a piece of infrastructure, not a copy of the working desk.
// Paired gloves on the rim, measured from the worktop.
function gloves(g: T.Group, x: number, paint: string, size: number) {
  for (const s of sides) {
    const mitten = group(g, x + s * 0.076 * size, 0.922, -0.09)
    mitten.rotation.y = s * 0.19
    mitten.scale.setScalar(size)
    box(mitten, paint, 0, 0, 0, 0.118, 0.038, 0.221, 0.017)
    box(mitten, paint, 0.06 * s, 0, -0.027, 0.052, 0.036, 0.099, 0.018).rotation.y = 0.72 * s
    box(mitten, ivory, 0, 0, 0.081, 0.128, 0.044, 0.055, 0.011)
  }
}

function satellite(k: Kit, g: T.Group, id: Site, [, , z]: V) {
  const near = z > 0
  switch (id) {
    case 'old-gate':
      base(k, g, 'timber', oak)
      for (let i = -2; i <= 2; i++) {
        const h = 0.28 + 0.06 * (i % 2)
        box(g, i % 2 ? ivory : '#b59982', 0.48 * i, 0.9 + h / 2, -0.11, 0.445, h, 0.527, 0.024)
      }
      break
    case 'concert-stage':
      for (const s of sides) {
        box(g, ink, s * 0.56, 0.63, 0, 0.962, 1.26, 0.664, 0.04)
        for (const y of [0.34, 0.92]) {
          cyl(g, slate, s * 0.56, y, 0.32, 0.264, 0.072, 'z')
          cyl(g, ink, s * 0.56, y, 0.356, 0.113, 0.045, 'z')
        }
      }
      break
    case 'kitchen':
      base(k, g, 'timber', oak)
      shade(g, near ? green : '#974a39', near ? 'CUT HERBS' : z < -9 ? 'CITRUS' : 'GARDEN ROW')
      for (let i = -2; i <= 2; i++) fruit(g, i * 0.535, near ? '#71833b' : '#c44927')
      break
    case 'workshop':
      for (let i = 0; i < 3; i++)
        wire(g, steel, 0.033, [
          [i - 1.21, -0.47, 0.27],
          [i - 1.21, 0.694, 0.27],
          [i - 0.79, 0.694, 0.27],
          [i - 0.79, -0.47, 0.27]
        ])
      for (const s of sides) reel(g, [s * 0.63, 0.39, 0], 0.352)
      wire(g, red, 0.037, [
        [-0.63, 0.39, 0],
        [-0.143, 0.77, 0],
        [0.429, 0.76, 0],
        [0.62, 0.394, 0]
      ])
      for (const s of [-0.63, 0.43, -0.14])
        wire(g, red, 0.024, [
          [s, s === -0.63 ? 0.394 : 0.76, 0],
          [0, 0.38, 0]
        ])
      box(g, ink, -0.18, 0.89, 0, 0.252, 0.061, 0.136, 0.03)
      cyl(g, steel, -0.15, 0.823, 0, 0.026, 0.144)
      wire(g, ink, 0.026, [
        [0.398, 0.76, 0],
        [0.377, 0.979, 0],
        [0.421, 0.97, 0.288]
      ])
      break
    case 'record-shop':
      for (const s of sides) {
        box(g, ink, s * 0.568, 0.697, 0, 0.951, 2.273, 0.694, 0.055)
        for (const y of [0.456, 1.24]) {
          cyl(g, slate, s * 0.568, y, 0.343, 0.348, 0.054, 'z')
          ring(g, ink, s * 0.568, y, 0.386, 0.261, 0.042)
          cyl(g, alloy, s * 0.568, y, 0.38, 0.081, 0.052, 'z')
        }
      }
      plate(g, near ? 'STAGE   RIGHT' : 'STAGE   LEFT', [0, 1.729, 0.36], 1.1, 0.138)
      break
    case 'retrofutura':
      for (const s of sides) cyl(g, steel, s * 1.08, 0.729, 0, 0.055, 2.4)
      box(g, green, 0, 1.501, 0, 2.51, 0.96, 0.169, 0.062)
      plate(
        g,
        near ? 'CREW  07' : z < -9 ? 'APRON  02' : 'TAXIWAY   B',
        [0, 1.508, 0.092],
        2.29,
        0.507,
        '#2b383c',
        '#f7c94f'
      )
      break
    case 'datacenter-1970s':
      for (const s of sides) {
        box(g, ivory, s * 0.567, 0.862, 0, 1.1, 2.552, 0.673, 0.062)
        box(g, slate, s * 0.567, 1.363, 0.347, 0.996, 0.836, 0.028)
        for (const d of sides) reel(g, [s * 0.567 + d * 0.24, 1.414, 0.427], 0.21, true)
        grille(g, [s * 0.567, 0.496, 0.34], 0.74, 8)
      }
      break
    case 'museum-1960s':
    case 'cinder-gate':
      base(k, g, 'timber', oak)
      if (near) books(g, [-1.08, 0.9, -0.2], 26, 0.082)
      else drawers(g, 0, z < -9 ? 5 : 7, id === 'museum-1960s' ? 8 : 9)
      break
    case 'museum-1970s':
      for (const s of sides) box(g, oak, s * 1.073, 0.909, 0, 0.075, 2.839, 0.124)
      box(g, oak, 0, 1.55, 0, 2.53, 1.426, 0.105)
      box(g, '#344d43', 0, 1.55, 0.064, 2.44, 1.348, 0.038)
      plate(g, near ? 'ASSEMBLY' : z < -9 ? 'COMPUTER CLUB' : 'ROOM  12', [0, 1.896, 0.093], 1.838, 0.238, '#344d43')
      for (let i = 0; i < 6; i++)
        box(g, ivory, -0.32 + i * 0.041, 1.175 + i * 0.068, 0.0835, 1.39 - 0.221 * (i % 3), 0.009, 0.003)
      break
    case 'museum-1980s':
      base(k, g, 'cabinet', red)
      shade(g, '#95402d', 'ADMIT   ONE')
      box(g, ivory, 0, 1.46, -0.02, 1.657, 1.12, 0.062)
      ring(g, alloy, 0, 1.44, 0.036, 0.289, 0.025)
      plate(g, 'TICKETS', [0, 1.904, 0.032], 1.027, 0.156, red)
      break
    case 'gaussian-workshop':
    case 'none':
      for (const s of sides) {
        const x = 0.779 * s
        cyl(g, steel, x, 0.795, 0, 0.035, 2.496)
        for (const d of sides)
          wire(g, ink, 0.019, [
            [x, 0.371, 0],
            [x + d * 0.256, -0.286, d * 0.495]
          ])
        if (id === 'none') {
          cyl(g, ink, x, 2, 0.093, 0.245, 0.54, 'z')
          cyl(g, ivory, x, 2, 0.38, 0.219, 0.043, 'z')
          for (const d of sides) box(g, ink, x + d * 0.258, 2, 0.437, 0.03, 0.452, 0.224).rotation.y = -d * 0.34
        } else {
          box(g, ink, x, 1.918, 0, 1.076, 1.244, 0.246, 0.065)
          box(g, ivory, x, 1.914, 0.127, 1, 1.17, 0.016)
        }
      }
      break
    case 'storm-orchard':
      for (let i = -1; i <= 1; i++) {
        const cx = 0.831 * i
        const height = near ? 1.18 : i === 0 ? 1.71 : 1.44
        cyl(g, oak, cx, height * 0.5 - 0.46, 0, 0.39, height)
        for (let j = 0; j < 4; j++) cyl(g, ink, cx, ((height - 0.56) * (j + 0.36)) / 3.5, 0, 0.399, 0.048)
        cyl(g, brass, cx, 0.345, 0.42, 0.032, 0.147, 'z')
      }
      break
  }
}

function terminal(g: T.Group, id: Site) {
  const eighties = id === 'museum-1980s'
  if (id === 'museum-1970s') {
    // A teleprinter rather than another CRT.
    box(g, green, 0, 1.064, -0.082, 1.371, 0.327, 0.791, 0.074)
    box(g, ivory, 0, 1.343, -0.244, 1.277, 0.38, 0.431, 0.048)
    cyl(g, ink, 0, 1.464, -0.069, 0.082, 1.036, 'x')
    cyl(g, ivory, 0, 1.577, -0.173, 0.177, 0.76, 'x')
    box(g, ivory, 0, 1.628, -0.056, 0.753, 0.427, 0.017).rotation.x = -0.354
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 11; i++)
        cyl(g, i === 0 ? red : ink, (i - 5) * 0.092, 1.241, 0.061 * j + 0.032, 0.023, 0.055, 'y', 12)
    const print = motion(g, 'paper', 'on', 0, 1.686, -0.019)
    print.rotation.x = -0.354
    plate(print, 'LOGIN    30', [0, 0, 0], 0.599, 0.122, ivory, ink)
    books(g, [-1.119, 0.9, -0.237], 6)
    reel(g, [0.982, 1.128, -0.052], 0.198, true)
    return print
  }
  const paint = eighties ? slate : ivory
  const cabinet = group(g, 0, 1.381, -0.193)
  box(cabinet, paint, 0, 0, 0, 1.085, 0.891, 0.71, 0.082)
  box(cabinet, ink, 0, 0.035, 0.332, 0.947, 0.679, 0.128, 0.064)
  box(cabinet, eighties ? '#574860' : '#164445', 0, 0.035, 0.391, 0.869, 0.609, 0.044, 0.021)
  const status = motion(cabinet, 'screen', 'on', 0, 0.035, 0.419)
  plate(status, eighties ? '00  24  18' : '1 UNSENT', [0, 0, 0], 0.724, 0.162, ink, eighties ? ivory : '#92fac4')
  for (let i = 0; i < 4; i++) cyl(cabinet, ink, 0.223 + i * 0.063, -0.362, 0.356, 0.02, 0.029, 'z')
  box(g, paint, 0.927, 1.206, -0.2, 0.482, 0.624, 0.694, 0.038)
  grille(g, [0.92, 1.08, 0.148], 0.336, 4)
  box(g, ink, 0.93, 1.376, 0.157, 0.341, 0.074, 0.014)
  if (eighties) {
    reel(g, [-0.899, 1.243, 0.052], 0.293, true)
    box(g, ink, -0.9, 1.207, -0.13, 0.559, 0.612, 0.21, 0.029)
  } else {
    box(g, paint, -0.48, 0.934, 0.329, 0.878, 0.063, 0.365, 0.02)
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 12; i++)
        box(g, (i + j) % 6 ? slate : steel, -0.846 + i * 0.066, 0.979, 0.232 + j * 0.061, 0.061, 0.029, 0.054)
    wire(g, ink, 0.009, [
      [-0.932, 0.952, 0.317],
      [-1.196, 0.939, 0.09],
      [-0.525, 0.929, -0.361]
    ])
  }
  return status
}

function spindle(g: T.Group, x: number, y: number, paint: string, r: number) {
  const rotor = motion(g, 'hub', 'spin', x, y, -0.01)
  for (const s of sides) {
    cyl(rotor, steel, s * 0.407, 0, 0, r + 0.056, 0.062, 'x', 36)
    box(g, ink, x + s * 0.469, 1.129, -0.01, 0.085, 0.465, 0.494, 0.034)
  }
  for (let i = -9; i <= 9; i++) ring(rotor, paint, i * 0.039, 0, 0, r, 0.022).rotation.y = Math.PI / 2
  cyl(rotor, ink, 0, 0, 0, r - 0.01, 0.81, 'x')
  box(rotor, brass, 0.449, 0, r * 0.44, 0.034, 0.037, r)
  return rotor
}

function lightTable(g: T.Group, id: Site) {
  const color = id === 'observatory' ? '#8bbaf2' : ivory
  box(g, slate, 0, 1.384, -0.278, 1.557, 0.942, 0.236, 0.037)
  box(g, color, 0, 1.407, -0.151, 1.469, 0.826, 0.025)
  const plate = motion(g, 'plate', 'on', 0, 0.0, 0)
  if (id === 'observatory') {
    box(plate, '#152740', 0, 1.407, -0.129, 1.241, 0.659, 0.026)
    for (let i = 0; i < 53; i++)
      cyl(
        plate,
        color,
        Math.sin(i * 73) * 0.547,
        1.407 + 0.296 * Math.sin(4.667 * i),
        -0.11,
        i % 4 ? 0.005 : 0.013,
        0.014,
        'z',
        7
      )
    cyl(plate, '#dfceaa', 0.245, 1.533, -0.104, 0.083, 0.018, 'z', 28)
  } else {
    for (const s of sides) {
      box(plate, '#a59278', s * 0.246, 1.41, -0.134, 0.483, 0.694, 0.024)
      for (let j = 0; j < 13; j++) box(plate, slate, s * 0.246, 1.687 - j * 0.046, -0.119, 0.37, 0.004, 0.008)
    }
  }
  for (const s of sides) box(g, steel, s * 0.381, 1.738, -0.108, 0.073, 0.112, 0.041, 0.012)
  return plate
}

export function counter(k: Kit, id: Site, at: V, working: boolean) {
  const g = k.add(new T.Group(), at)
  contact(k, id, at, 5.17, 2.95).material.opacity = 0.41
  if (!working) {
    g.name = 'Outbuilding • ' + id
    satellite(k, g, id, at)
    finish(k, g)
    return () => {}
  }
  g.name = 'Work counter'
  for (const side of sides) {
    const offset =
      id === 'none' ? 0.907 : ['retrofutura', 'storm-orchard'].includes(id) ? 1.02 : id === 'tidewatch' ? 0.9 : 1.165
    contact(k, id, [at[0] + side * offset, 0, at[2]], 1.26, 2.7).material.opacity = 0.48
  }
  let pointer: T.Group | undefined
  let screen: T.Group | undefined
  let rollers: T.Group[] = []
  let axis: 'x' | 'z' = 'z'
  const accent = surveys[id].accent
  switch (id) {
    case 'old-gate':
      base(k, g, 'timber', oak)
      box(g, ivory, 0, 0.912, -0.083, 1.61, 0.022, 0.69)
      for (const s of sides) cyl(g, '#d8be97', 0.811 * s, 0.994, -0.083, 0.088, 0.69, 'z')
      screen = motion(g, 'aligned outlines', 'on')
      for (const s of sides) {
        box(screen, ink, 0.237 * s, 0.926, -0.07, 0.54, 0.004, 0.032).rotation.y = s * 0.46
        box(screen, ink, 0.474 * s, 0.926, -0.052, 0.252, 0.004, 0.037).rotation.y = -s * 1.55
      }
      books(g, [-1.16, 0.906, -0.23], 4)
      break
    case 'northern-lights':
      base(k, g, 'folding', slate)
      gloves(g, 0.951, red, 1.13)
      box(g, ink, 0, 0.987, -0.086, 1.14, 0.174, 0.635, 0.017)
      box(g, ivory, 0, 1.079, -0.086, 0.93, 0.012, 0.48)
      screen = motion(g, 'contact print', 'on')
      for (let i = -2; i <= 2; i++) {
        box(screen, green, i * 0.173, 1.086, -0.086, 0.157, 0.004, 0.364)
        for (let j = 0; j < 6; j++)
          box(screen, brass, i * 0.173 + j * 0.023 - 0.057, 1.089, 0.034 - j * 0.013, 0.013, 0.003, 0.021)
      }
      for (const s of sides) cyl(g, steel, s * 0.51, 1.355, -0.256, 0.026, 0.68)
      box(g, ink, 0, 1.712, -0.128, 1.194, 0.151, 0.431, 0.017)
      box(screen, red, 0, 1.63, -0.113, 0.921, 0.024, 0.31)
      break
    case 'star-deck':
      base(k, g, 'cabinet', alloy)
      gloves(g, -0.931, green, 0.81)
      box(g, slate, 0, 1.387, -0.26, 1.362, 0.974, 0.212, 0.042)
      box(g, ink, 0, 1.421, -0.15, 1.241, 0.716, 0.014)
      screen = motion(g, 'growth curve', 'on')
      for (let i = 0; i < 24; i++) {
        const h = 0.08 + 0.00087 * i * i
        box(screen, accent, 0.046 * (i - 11.5), 1.112 + h / 2, -0.133, 0.029, h, 0.025)
      }
      plate(g, 'GROWTH  /  mm', [0, 0.989, -0.146], 0.549, 0.093)
      break
    case 'concert-stage':
      base(k, g, 'cast', ink)
      box(g, slate, 0, 0.984, -0.09, 2.321, 0.169, 0.76, 0.037)
      screen = motion(g, 'channel lights', 'on')
      for (let i = 0; i < 20; i++) {
        const x = (i - 9.5) * 0.106
        box(g, ink, x, 1.069, 0, 0.016, 0.011, 0.404)
        box(g, ivory, x, 1.094, 0.146 * Math.cos(i), 0.072, 0.05, 0.061, 0.007)
        cyl(g, i % 4 ? ink : red, x, 1.098, -0.306, 0.034, 0.068)
        box(screen, i % 4 ? accent : '#6bc9ff', x, 1.075, -0.39, 0.06, 0.013, 0.027)
      }
      break
    case 'kitchen':
      base(k, g, 'timber', oak)
      shade(g, '#8c4228', 'MARKET   SCALES')
      box(g, green, 0, 1.017, 0, 0.551, 0.237, 0.353, 0.046)
      pointer = gauge(g, [0, 1.314, 0.124], 0.255)
      cyl(g, brass, 0, 1.559, -0.088, 0.054, 0.282)
      cyl(g, steel, 0, 1.723, -0.088, 0.287, 0.068)
      ring(g, alloy, 0, 1.774, -0.088, 0.279, 0.037).rotation.x = Math.PI / 2
      fruit(g, -0.788, '#a62f19')
      fruit(g, 0.826, '#81a337')
      break
    case 'workshop':
      base(k, g, 'folding', slate)
      for (const s of sides) {
        cyl(g, steel, s * 0.84, 1.55, -0.33, 0.039, 1.342)
        box(g, ink, s * 0.84, 1.936, -0.33, 0.371, 0.632, 0.146, 0.059)
        for (const i of [-1, 0, 1])
          cyl(g, [green, brass, red][i + 1], s * 0.84, 1.94 + i * 0.178, -0.221, 0.071, 0.089, 'z')
      }
      box(g, slate, 0, 1.703, -0.338, 1.443, 0.771, 0.189, 0.066)
      pointer = gauge(g, [0, 1.709, -0.227], 0.337, true)
      plate(g, 'PAIRED   FINISH', [0, 2.131, -0.289], 1.215, 0.17)
      break
    case 'observatory':
      base(k, g, 'cast', slate)
      screen = lightTable(g, id)
      books(g, [0.859, 0.9, -0.16], 6)
      cyl(g, brass, -0.979, 1.049, -0.034, 0.082, 0.297)
      cyl(g, ink, -0.979, 1.211, -0.034, 0.123, 0.069)
      break
    case 'record-shop':
      base(k, g, 'cabinet', oak)
      box(g, slate, 0, 0.997, -0.072, 2.286, 0.195, 0.866, 0.038)
      for (let i = 0; i < 15; i++) {
        const x = (i - 7) * 0.142
        box(g, ink, x, 1.096, 0.137, 0.013, 0.022, 0.362)
        box(g, i % 3 ? ivory : red, x, 1.119, 0.119 + 0.142 * Math.sin(i * 5), 0.09, 0.045, 0.053, 0.008)
        for (let j = 0; j < 3; j++) cyl(g, [red, alloy, ink][j], x, 1.131, -0.365 + j * 0.106, 0.028, 0.078, 'y', 12)
      }
      box(g, ink, 0, 1.254, -0.44, 2.056, 0.398, 0.175, 0.034)
      for (let i = -2; i <= 2; i++) {
        const v = gauge(g, [0.358 * i, 1.277, -0.342], 0.14)
        if (!i) pointer = v
      }
      plate(g, 'HARBOUR    FM', [0, 1.518, -0.42], 1.047, 0.129, red)
      break
    case 'retrofutura':
      base(k, g, 'timber', oak, 2.36)
      box(g, green, 0, 1.421, -0.23, 0.647, 1.039, 0.414, 0.076)
      pointer = gauge(g, [0, 1.616, -0.005], 0.259, true)
      box(g, ink, 0, 1.209, 0, 0.366, 0.042, 0.232)
      for (const s of sides) {
        const x = s * 0.755
        box(g, slate, x, 1.324, -0.338, 0.486, 0.831, 0.192)
        for (let i = 0; i < 7; i++) {
          box(g, ivory, x, 1.033 + i * 0.102, -0.214, 0.368, 0.148, 0.02)
          box(g, steel, x, 0.998 + i * 0.102, -0.19, 0.444, 0.048, 0.043)
        }
      }
      break
    case 'datacenter-1970s':
      base(k, g, 'cabinet', '#636f61')
      box(g, ivory, 0.38, 1.253, -0.09, 1.431, 0.707, 0.763, 0.072)
      for (let j = 0; j < 6; j++)
        for (let i = 0; i < 12; i++)
          box(g, (i + j) % 3 ? slate : green, -0.172 + i * 0.101, 1.079 + j * 0.048, 0.294, 0.071, 0.027, 0.024)
      box(g, ink, 0.37, 1.444, 0.296, 1.181, 0.144, 0.027)
      plate(g, 'BATCH    416-A', [0.37, 1.444, 0.32], 1, 0.104, ink, '#e6b755')
      reel(g, [-0.783, 1.234, -0.079], 0.303, true)
      box(g, slate, -0.783, 1.193, -0.294, 0.687, 0.581, 0.236, 0.037)
      break
    case 'museum-1960s':
      base(k, g, 'timber', oak)
      screen = lightTable(g, id)
      books(g, [-1.152, 0.9, -0.189], 6)
      books(g, [0.884, 0.9, -0.189], 5)
      break
    case 'museum-1970s':
    case 'museum-1980s':
    case 'museum-1990s':
      base(
        k,
        g,
        id === 'museum-1970s' ? 'timber' : id === 'museum-1980s' ? 'folding' : 'cabinet',
        id === 'museum-1980s' ? ink : steel
      )
      screen = terminal(g, id)
      break
    case 'gaussian-workshop':
      base(k, g, 'folding', alloy)
      wire(g, ink, 0.04, [
        [-0.994, 0.921, -0.386],
        [-1.18, 1.689, -0.386],
        [-0.845, 2.247, -0.36],
        [-0.563, 2.143, -0.179]
      ])
      for (const [x, y] of [
        [-0.994, 0.93],
        [-1.18, 1.689],
        [-0.845, 2.247]
      ])
        cyl(g, steel, x, y, -0.386, 0.077, 0.124, 'z')
      cyl(g, slate, -0.504, 2.064, -0.179, 0.168, 0.246).rotation.z = 0.502
      box(g, '#927450', 0.113, 0.936, 0, 1.541, 0.072, 0.626, 0.017)
      for (let i = 0; i < 34; i++) {
        box(g, ivory, 0.7 + 0.011 * i, 0.982, 0.199, 0.01, 0.019, i % 5 ? 0.047 : 0.102)
      }
      break
    case 'none':
      base(k, g, 'folding', oak, 2.134)
      rollers = projection(g, -0.25)
      for (let i = 0; i < 4; i++) cyl(g, i % 2 ? steel : alloy, 0.713, 0.946 + i * 0.084, -0.029, 0.28, 0.081)
      break
    case 'cinder-gate':
      base(k, g, 'timber', oak)
      drawers(g, -0.393, 5, 6)
      books(g, [0.488, 0.9, -0.086], 9)
      for (let i = 0; i < 4; i++)
        box(g, i % 2 ? ivory : '#c3aa81', -0.533, 0.915 + 0.029 * i, 0.198, 0.618, 0.027, 0.324).rotation.y = i * 0.025
      cyl(g, brass, 0.794, 0.922, 0.242, 0.074, 0.046)
      cyl(g, ink, 0.794, 0.993, 0.242, 0.032, 0.123)
      break
    case 'tidewatch':
      base(k, g, 'cast', red, 2.12)
      rollers = [spindle(g, 0, 1.318, '#dfc895', 0.283)]
      axis = 'x'
      cyl(g, slate, 0.65, 1.343, 0, 0.246, 0.343, 'x')
      ring(g, red, -0.616, 1.331, 0, 0.337, 0.031).rotation.y = Math.PI / 2
      for (let j = 0; j < 4; j++) box(g, red, -0.616, 1.331, 0, 0.035, 0.651, 0.027).rotation.x = (j * Math.PI) / 4
      cyl(g, steel, -0.607, 1.331, 0, 0.052, 0.281, 'x')
      break
    case 'aurora-post':
      base(k, g, 'cast', steel)
      for (const x of [-0.878, 0, 0.878]) {
        cyl(g, ink, x, 1.131, 0, 0.043, 0.476)
        cyl(g, alloy, x, 1.341, 0, 0.183, 0.06)
      }
      cyl(g, '#79c9e4', 0, 1.46, 0, 0.176, 0.18, 'y', 3)
      for (const s of sides) cyl(g, slate, 0.879 * s, 1.464, 0, 0.124, 0.5, 'x')
      for (let i = 0; i < 5; i++) cyl(g, ink, -0.992 + i * 0.063, 1.464, 0, 0.14, 0.029, 'x')
      plate(g, 'POLAR    OPTICS', [0, 0.738, 0.49], 1.086, 0.16, red)
      break
    case 'storm-orchard':
      base(k, g, 'timber', oak, 2.353)
      rollers = [spindle(g, 0, 1.34, copper, 0.254)]
      axis = 'x'
      for (const s of sides) {
        box(g, green, 0.84 * s, 1.176, 0, 0.447, 0.55, 0.418, 0.044)
        for (const j of [-1, 0, 1]) cyl(g, brass, 0.84 * s + j * 0.129, 1.468, 0, 0.04, 0.111)
      }
      pointer = gauge(g, [0.84, 1.232, 0.22], 0.174)
      wire(g, ink, 0.013, [
        [-0.71, 1.471, 0],
        [-0.607, 1.611, 0],
        [-0.38, 1.421, -0.034]
      ])
      break
    case 'star-ferry':
      base(k, g, 'cast', ink)
      for (const s of sides) {
        box(g, alloy, 1.081 * s, 1.285, -0.259, 0.189, 0.893, 0.364, 0.065).rotation.z = -s * 0.24
        for (let i = 0; i < 4; i++) box(g, ink, s * 0.891, 1.217 + 0.135 * i, -0.19, 0.336, 0.074, 0.171)
      }
      box(g, slate, 0, 1.463, -0.316, 1.86, 0.936, 0.178, 0.071)
      box(g, ink, 0, 1.463, -0.23, 1.77, 0.86, 0.138, 0.067)
      screen = motion(g, 'telemetry', 'on', 0, 0, 0)
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 34; j++)
          box(
            screen,
            i ? '#e38949' : '#57d9ec',
            -0.726 + j * 0.044,
            1.345 + i * 0.274 + 0.072 * Math.sin(j * 0.85 + i),
            -0.144,
            0.023,
            0.074,
            0.028
          )
      plate(g, 'DOCK   /   09', [0, 1.112, -0.093], 0.786, 0.099)
      break
  }
  // Switches stay within a palm of the shared animation contact.
  if (['kitchen', 'cinder-gate', 'retrofutura', 'museum-1960s'].includes(id)) {
    cyl(g, brass, 0, 0.939, 0.426, 0.112, 0.078)
    cyl(g, ink, 0, 1.006, 0.426, 0.054, 0.072)
    cyl(g, brass, 0, 1.042, 0.426, 0.083, 0.043)
    cyl(g, red, 0, 1.089, 0.426, 0.024, 0.069)
  } else if (['tidewatch', 'workshop', 'storm-orchard', 'none'].includes(id)) {
    box(g, ink, 0, 0.936, 0.417, 0.202, 0.072, 0.213, 0.021)
    cyl(g, steel, 0, 1.029, 0.433, 0.021, 0.175).rotation.x = 0.493
    cyl(g, red, 0, 1.112, 0.482, 0.036, 0.186, 'x')
  } else {
    box(g, id === 'star-ferry' ? alloy : slate, 0, 0.991, 0.419, 0.257, 0.194, 0.237, 0.024)
    for (const s of sides) cyl(g, steel, s * 0.086, 0.98, 0.544, 0.009, 0.018, 'z')
    box(g, brass, 0, 1.036, 0.535, 0.146, 0.062, 0.034, 0.015)
    box(g, ink, 0, 1.036, 0.556, 0.124, 0.042, 0.022, 0.009)
  }
  finish(k, g)
  const spot = id === 'gaussian-workshop'
  const emitter: V = spot ? [-0.397, 1.904, -0.179] : [0, 1.12, 0.573]
  const light = k.add(new T.PointLight(spot ? '#ffecc7' : accent, 0, spot ? 2.7 : 1.8), emitter, g)
  const glint = k.halo(emitter, spot ? 0.83 : 0.43, accent, 0.59, g)
  let enabled = false
  k.ticks.push((time) => {
    if (pointer) pointer.rotation.z = enabled ? -0.318 + 0.133 * Math.sin(6 * time) : 1.921
    if (enabled) for (const rotor of rollers) rotor.rotation[axis] = time * 1.89
  })
  return (active: boolean) => {
    enabled = active
    light.intensity = active ? (spot ? 2.14 : 0.136) : 0
    glint.visible = active
    if (screen) screen.visible = active
  }
}
