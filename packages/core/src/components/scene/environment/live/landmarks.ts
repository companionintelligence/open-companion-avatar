import * as T from 'three'
import { Kit, tau, type V } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'
import { surveys } from './places'

const iron = '#303d44',
  ivory = '#d5c7aa',
  bronze = '#a47743',
  copper = '#547975',
  brick = '#a6654a',
  glass = '#182e39'
const upright: V = [0, 0, 0]

// The front edge of each building is beyond the playable parapet. Keep the
// silhouette visible on arrival and leave gaps for the mountain and sea views.
export function landmark(k: Kit, id: JourneyId) {
  const p = surveys[id]
  const g = k.add(new T.Group(), [p.summit * 0.48, p.crest, -24])
  g.name = p.structure
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c = iron, angle = 0, light = false) =>
    k.box([x, y, z], [w, h, d], c, [0, 0, angle], g, light)
  const post = (x: number, z: number, h: number, r = 0.15, c = iron) => k.drum([x, h / 2 - 1, z], r, r, h + 2, c, 16, g)
  const brace = (a: V, b: V, r = 0.055, c = iron) => k.beam(a, b, r, c, g)
  const wall = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) => {
    const geo = new T.BoxGeometry(w, h, d)
    const { uv, normal } = geo.attributes
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, (uv.getX(i) * (normal.getX(i) ? d : w)) / 2.8, (uv.getY(i) * (normal.getY(i) ? d : h)) / 2.8)
    const block = k.add(
      new T.Mesh(
        geo,
        new T.MeshStandardMaterial({ color, map: k.assets?.stone, normalMap: k.assets?.relief, roughness: 0.81 })
      ),
      [x, y, z],
      g
    )
    block.castShadow = block.receiveShadow = true
  }
  function glazing(cx: number, y: number, z: number, n: number, w: number, h: number) {
    box(cx, y, z, w, h, 0.2, glass)
    for (let i = 0; i < n; i++) {
      const x = cx + w * ((i + 0.5) / n - 0.5)
      if (k.random() > 0.48)
        box(x, y, z + 0.11, w / n - 0.16, h - 0.13, 0.03, k.pick(['#ce975f', '#795441', '#f4bd7a']), 0, true)
      box(x - (w / n) * 0.5, y, z + 0.16, 0.071, h + 0.1, 0.19)
      box(x, y + h * 0.13, z + 0.15, w / n, 0.05, 0.12)
      box(x, y - h * 0.5, z + 0.19, w / n, 0.12, 0.42, ivory)
    }
    box(cx + w / 2, y, z + 0.16, 0.08, h + 0.15, 0.17)
    box(cx, y + h * 0.5, z + 0.2, w + 0.22, 0.12, 0.65)
  }
  function truss(x: number, y: number, z: number, w: number, c = iron) {
    for (const h of [y, y + 0.72]) box(x, h, z, w, 0.12, 0.22, c)
    for (let i = 0; i < 16; i++)
      brace(
        [x - w / 2 + (w * i) / 16, y + (i % 2) * 0.72, z],
        [x - w / 2 + (w * (i + 1)) / 16, y + ((i + 1) % 2) * 0.72, z],
        0.058,
        c
      )
  }
  function arch(cx: number, y: number, z: number, r: number, w: number, depth: number, c: string) {
    for (let j = 0; j < 32; j++) {
      const a = (Math.PI * (j + 0.5)) / 32
      box(cx + Math.cos(a) * r, y + Math.sin(a) * r, z, w, (r + w / 2) * 0.098, depth, j % 5 === 0 ? ivory : c, a)
    }
  }
  function mast(x: number, z: number, h: number) {
    for (let j = 0; j < 3; j++) {
      const a = (j * tau) / 3,
        b = a + tau / 3
      const at = (a: number, t: number): V => [x + Math.cos(a) * (1.2 - t), h * t, z + Math.sin(a) * (1.2 - t)]
      brace(at(a, 0), at(a, 1), 0.088)
      for (let i = 0; i < 14; i++) {
        brace(at(a, i / 14), at(b, (i + 1) / 14), 0.044, i % 4 < 2 ? ivory : brick)
        brace(at(a, i / 14), at(b, i / 14), 0.049)
      }
    }
    k.halo([x, h, z], 1.65, '#ff674a', 0.85, g)
    k.drum([x, h, z], 0.1, 0.14, 0.33, '#ff573b', 12, g, true)
  }
  function dish(x: number, h: number, z: number, r: number) {
    post(x, z, h, 0.37, ivory)
    const head = k.add(new T.Group(), [x, h, z], g)
    head.rotation.set(0.89, 0, 0.47)
    const bowl = new T.Mesh(
      new T.SphereGeometry(r * 1.46, 48, 18, 0, tau, Math.PI - 0.75, 0.75),
      new T.MeshStandardMaterial({ color: '#c3cccb', side: T.DoubleSide, roughness: 0.54, metalness: 0.34 })
    )
    k.add(bowl, [0, r * 1.46, 0], head)
    k.ring([0, 0.39 * r, 0], r, 0.065, iron, undefined, head)
    for (let j = 0; j < 12; j++) {
      const a = (j * tau) / 12,
        edge: V = [r * Math.cos(a), 0.39 * r, r * Math.sin(a)]
      k.beam([0, 0, 0], edge, 0.035, iron, head)
      if (j % 4 === 0) k.beam(edge, [0, r * 1.23, 0], 0.04, iron, head)
    }
    k.drum([0, 1.24 * r, 0], 0.24, 0.22, 0.56, brick, 16, head)
    k.ticks.push((t, phase) => {
      head.rotation.y = 0.2 * Math.sin(t * 0.14) + phase * 0.11
    })
  }
  // Keep glass reveals, trusses, stone courses and roof seams at human scale.
  switch (id) {
    case 'old-gate':
      // Radial voussoirs meet the spring line above the two surviving buttresses.
      for (const s of [-1, 1]) {
        wall(s * 6.83, 0.18, -0.28, 6, 7.22, 2.62, '#907660')
        for (let i = 0; i < 7; i++) {
          box(s * 3.44, 0.274 + i * 0.545, 0.89, 0.95, 0.531, 1.46, i % 2 ? '#c3a582' : '#b79879')
          box(s * (5.3 + i * 0.14), 0.3 + i * 0.6, 1, 1.35, 0.582, 2.5 - i * 0.23, '#957b5f')
        }
        box(s * 3.44, 3.8, 0.89, 1.25, 0.21, 1.7, ivory)
        for (let i = 0; i < 4; i++) box(s * (5 + 1.36 * i), 4.13, -0.28, 0.82, 0.73, 2.59, '#8e7663')
      }
      for (let i = 0; i <= 20; i++) {
        const a = (i + 0.5) * Math.PI / 21
        box(3.4 * Math.cos(a), 3.8 + 3.4 * Math.sin(a), 0.89, i === 10 ? 1.36 : 0.94, 0.51, 1.46,
          i === 10 ? ivory : i % 2 ? '#b2906e' : '#c6a989', a)
      }
      break
    case 'northern-lights':
      // Elevated hut on piles, snow guards and a tiny amber light trap.
      for (const x of [-4.92, 0, 4.92]) for (const z of [-2.4, 2.4]) post(x, z, 1.25, 0.19)
      wall(0, 2.46, 0, 10.6, 3.17, 5.34, '#7c352a')
      for (let i = 0; i < 43; i++) box(i * 0.247 - 5.18, 2.43, 2.68, 0.04, 3.08, 0.039, '#9a5241')
      for (const s of [-1, 1]) {
        box(s * 2.87, 5, 0, 6.23, 0.44, 6.4, '#c3d9e3', -s * 0.37)
        glazing(3.18 * s, 2.6, 2.74, 4, 2.7, 1.24)
      }
      box(0, 2.07, 2.78, 1.44, 2.38, 0.22, iron)
      box(0, 3.46, 2.84, 1.35, 0.17, 0.43, '#ff9b53', 0, true)
      for (let i = 0; i < 5; i++) box(0, 0.79 - i * 0.18, 3 + 0.24 * i, 1.97, 0.18, 0.31, copper)
      mast(-7.8, 0, 10)
      break
    case 'star-deck': {
      const hub = k.add(new T.Group(), [0, 7.1, 0], g)
      k.ring([0, 0, 0], 5, 0.46, ivory, upright, hub)
      for (let i = 0; i < 12; i++) {
        const a = i * tau / 12
        const panel = k.add(new T.Group(), [0, 0, 0], hub)
        panel.rotation.z = a
        k.box([2.4, 0, 0], [4.81, 0.18, 0.27], iron, upright, panel)
        k.box([5.78, 0, 0], [1.3, 2.59, 0.14], '#314773', upright, panel)
        for (let j = -2; j <= 2; j++) k.box([5.78, j * 0.5, 0.09], [1.31, 0.034, 0.025], ivory, upright, panel)
      }
      k.ticks.push((t) => { hub.rotation.z = t * 0.0325 })
      for (const s of [-1, 1]) brace([s * 4.4, -1, -2], [0, 7.1, -1], 0.49, copper)
      k.drum([0, 7.1, 0], 1.25, 1.25, 3, iron, 36, g, false, [Math.PI / 2, 0, 0])
      break
    }
    case 'concert-stage':
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI * (i + 0.5) / 13
        box(9 * Math.cos(a), 9 * Math.sin(a), -1, 0.46, 2.19, 6, '#a87356', a)
        box(9 * Math.cos(a), 9 * Math.sin(a), 2.05, 0.49, 2.15, 0.09, ivory, a)
      }
      for (const s of [-1, 1]) {
        post(s * 7.26, 2.73, 8.25, 0.17)
        for (let j = 0; j < 7; j++) box(s * 6.82, 5.89 - j * 0.49, 2.88, 1.19, 0.45, 0.81, '#181d26')
      }
      for (const y of [8.1, 8.65]) box(0, y, 2.73, 14.62, 0.17, 0.17)
      for (let i = 0; i < 24; i++) box((i - 11.5) * 0.59, 8.38, 2.73, 0.75, 0.083, 0.12, iron, i % 2 ? 0.72 : -0.72)
      for (let i = -1.5; i <= 1.5; i++) {
        box(3.4 * i, 7.86, 2.73, 0.55, 0.6, 0.48)
        box(3.4 * i, 7.86, 3, 0.43, 0.39, 0.08, i < 0 ? '#81baf0' : p.accent, 0, true)
      }
      break
    case 'kitchen':
      for (const side of [-1, 1]) {
        const roof = k.add(new T.Group(), [side * 5.2, 6, 0], g)
        roof.rotation.z = side * 0.29
        k.box([0, 0, 0], [11, 0.19, 8], copper, undefined, roof)
        for (let i = -10; i <= 10; i++) k.box([i * 0.51, 0.11, 0], [0.047, 0.09, 8], iron, undefined, roof)
        for (let i = 1; i <= 4; i++) {
          const x = i * side * 2.4
          post(x, 3, 4.24 + 0.28 * Math.abs(x), 0.12, brick)
          brace([x, 3, 3], [x - side * 2, 4.1 + 0.28 * Math.abs(x), 3], 0.072, brick)
          const y = 4 + 0.17 * Math.abs(x)
          k.drum([x - side * 1.15, y, 3], 0.38, 0.38, 0.94, '#ffc07d', 22, g, true)
          for (const v of [-0.48, -0.32, 0.32, 0.48])
            k.drum([x - side * 1.15, y + v, 3], 0.394, 0.394, 0.038, brick, 24, g)
          k.halo([x - side * 1.15, y, 3], 2.3, p.accent, 0.66, g)
        }
        box(side * 5.3, 0.44, 2.8, 9.1, 1.06, 1.4, brick)
      }
      glazing(0, 2, -2, 19, 21, 4)
      break
    case 'workshop':
      for (let i = -15; i <= 15; i++) {
        const a = i * 0.078
        const sector = k.add(new T.Group(), [Math.sin(a) * 25, 0, 20 - Math.cos(a) * 25], g)
        sector.rotation.y = -a
        for (let j = 0; j < 10; j++)
          k.box(
            [0, 2 + j * 0.45, -j * 0.67],
            [2.03 + j * 0.053, 0.21, 0.81],
            j === 1 || j === 8 ? '#b95036' : j === 4 ? ivory : '#9a846d',
            [0.58, 0, 0],
            sector
          )
        for (let j = 0; j < 3; j++) k.box([0, 1.87 + j * 0.32, 0.7], [2.12, 0.042, 0.05], iron, undefined, sector)
        k.box([0, 0.3, 0], [0.12, 5, 0.16], iron, undefined, sector)
      }
      truss(0, 6, 1, 16, ivory)
      for (const x of [-7, 7]) post(x, 1, 6, 0.17)
      for (let i = -6; i <= 6; i++) box(i * 0.47, 5.59, 1, 0.47, 0.75, 0.2, i % 2 ? iron : ivory)
      break
    case 'observatory': {
      k.drum([0, 1.61, 0], 5.8, 6.05, 6.15, '#878e88', 64, g)
      for (const y of [0.4, 3.6, 4.55]) k.drum([0, y, 0], 6.14, 6.14, 0.21, iron, 64, g)
      const dome = k.add(new T.Group(), [0, 4.6, 0], g)
      for (const a of [0.2, Math.PI + 0.2]) {
        const shell = new T.Mesh(
          new T.SphereGeometry(6, 48, 24, a, Math.PI - 0.4, 0, Math.PI / 2),
          new T.MeshStandardMaterial({ color: copper, metalness: 0.57, roughness: 0.42, side: T.DoubleSide })
        )
        k.add(shell, [0, 0, 0], dome).castShadow = true
      }
      dome.rotation.y = Math.PI * 0.5
      for (let i = 0; i < 12; i++) {
        const a = (i * 2 * Math.PI) / 12
        k.drum([0, Math.sin(a / 4) * 5.96, 0], 6.01 * Math.cos(a / 4), 6.01 * Math.cos(a / 4), 0.04, iron, 64, dome)
      }
      k.drum([0, 3, 3], 0.67, 0.93, 10, ivory, 24, g, false, [0.86, 0, 0])
      k.drum([0, 6.3, 6.83], 0.69, 0.69, 0.8, iron, 24, g, false, [0.86, 0, 0])
      for (const s of [-1, 1]) glazing(8 * s, 1.6, 1, 5, 6, 2.5)
      break
    }
    case 'record-shop':
      for (let j = 0; j < 3; j++) arch(0, 1.1, 2 - j * 2, 6 + j * 0.42, 0.29, 1.3, j === 1 ? copper : iron)
      wall(0, 0.2, -2, 14, 3, 5, '#baa599')
      glazing(0, 2.7, 1, 9, 10, 2.3)
      mast(-9, -1, 14)
      for (const x of [-4, 4])
        for (let j = 0; j < 4; j++) {
          box(x, 1 + j * 0.89, 3, 1.17, 0.88, 1.2, iron)
          k.drum([x, 1 + j * 0.89, 3.62], 0.33, 0.36, 0.13, glass, 24, g, false, [Math.PI / 2, 0, 0])
          k.ring([x, 1 + j * 0.89, 3.73], 0.35, 0.025, bronze, upright, g)
        }
      break
    case 'retrofutura':
      wall(0, 3, -1, 4.8, 9, 5, '#c6bbab')
      for (let i = 0; i < 3; i++) box(0, 5 + i * 0.66, 0, 6 + i * 1.7, 0.69, 6 + i * 0.8, iron)
      glazing(0, 7.7, 3.5, 14, 10.86, 2.3)
      box(0, 9, 0, 12, 0.3, 8, copper)
      mast(2, -1, 13)
      for (const s of [-1, 1]) {
        box(s * 9, 0.7, 0, 12, 4, 5, ivory)
        glazing(s * 9, 2, 2.65, 9, 11, 1.2)
      }
      break
    case 'datacenter-1970s':
      wall(0, 1.1, -2, 25, 6, 10, '#b1856e')
      for (let i = -2; i <= 2; i++) {
        box(i * 5, 5.06, -2, 5.67, 0.22, 11, iron, 0.43)
        box(i * 5 + 2.45, 5, -1, 0.17, 2.2, 11, ivory)
        glazing(i * 5, 2, 3.1, 4, 4.46, 2.86)
        for (let j = 0; j < 3; j++) box(i * 5 + 1.6, 4.41 + j * 0.39, 3.04, 1.5, 0.29, 0.16, copper)
      }
      for (const x of [-11, -9]) {
        post(x, -4, 13, 0.61, brick)
        for (const y of [8, 9, 10, 11, 12]) k.drum([x, y, -4], 0.64, 0.64, 0.27, ivory, 20, g)
      }
      break
    case 'museum-1960s':
      wall(0, 2, -2, 28, 7, 5, '#cbc3aa')
      glazing(0, 2.65, 0.62, 24, 26, 4.8)
      for (let i = -3; i <= 3; i++) {
        arch(i * 4, 3.26, 3.1, 1.99, 0.41, 1.3, ivory)
        post(i * 4 - 2, 3.1, 3.4, 0.25, ivory)
        box(i * 4 - 2, 0.46, 3.1, 0.76, 1.05, 0.84, iron)
      }
      post(14, 3.1, 3.4, 0.25, ivory)
      box(0, 5.55, 1, 29, 0.37, 6, ivory)
      break
    case 'museum-1970s':
      for (const x of [-8, 8]) {
        wall(x, 2, -0.7, 11, 7.6, 7, '#bc7257')
        for (const y of [1.6, 4.3]) glazing(x, y, 2.95, 9, 10, 1.87)
        box(x, 6, 0, 11.3, 0.29, 7.7, ivory)
      }
      wall(0, 3, 0, 4.7, 9, 5, '#bd7353')
      for (const s of [-1, 1]) post(s * 1.72, 1, 10, 0.19, brick)
      box(0, 10, 0, 5, 0.37, 5, copper)
      k.drum([0, 8.45, 1], 0.4, 1, 1.4, bronze, 32, g)
      k.drum([0, 5, 2.64], 1.56, 1.56, 0.21, ivory, 48, g, false, [Math.PI / 2, 0, 0])
      for (let j = 0; j < 12; j++)
        box(
          Math.sin((j * tau) / 12) * 1.28,
          5 + Math.cos((j * tau) / 12) * 1.28,
          2.79,
          0.08,
          0.26,
          0.06,
          iron,
          (-j * tau) / 12
        )
      brace([0, 5, 2.81], [0.97, 5.51, 2.81])
      brace([0, 5, 2.81], [-0.44, 5.64, 2.81])
      break

    case 'museum-1980s':
      box(0, 5.6, 0, 18, 8.9, 1, iron)
      box(0, 5.6, 0.51, 17.5, 8.25, 0.05, '#746782', 0, true)
      for (const s of [-1, 1]) {
        post(s * 8, 0, 10, 0.23)
        brace([s * 8, 0, -6], [s * 8, 9, 0], 0.17)
        for (let i = 0; i < 7; i++)
          box(s * (9.2 + i * 0.46), 5, 0, 0.27, 9 - i, 1, i % 2 ? '#68d5da' : p.accent, 0, true)
      }
      for (const y of [1.35, 9.87])
        for (let x = -40; x <= 40; x++) box(x * 0.22, y, 0.61, 0.12, 0.13, 0.13, '#fbc797', 0, true)
      break
    case 'museum-1990s':
      for (const s of [-1, 1]) dish(8 * s, s === 1 ? 5 : 8, 0, s === 1 ? 4.1 : 5.8)
      mast(0, -5, 17)
      box(0, 0.51, 0, 10, 5.1, 6, ivory)
      glazing(0, 2, 3.1, 7, 8, 1.25)
      break
    case 'gaussian-workshop':
      for (let j = -1; j <= 1; j++) {
        const x = j * 7
        for (const s of [-1, 1]) {
          box(x + s * 1.9, 6.2, -1, 4.59, 0.19, 9, '#a6bdc8', -s * 0.53)
          box(x + s * 1.94, 6.2, 3.61, 4.65, 0.32, 0.32, ivory, -s * 0.53)
          post(x + s * 3.44, 3.6, 5.22, 0.094, ivory)
        }
        glazing(x, 2.7, 2.4, 6, 6.95, 5.1)
        truss(x, 4.6, 3.47, 6.9, ivory)
      }
      break
    case 'none':
      for (let i = -8; i <= 8; i++) {
        const a = i * 0.136
        const rib = k.add(new T.Group(), [Math.sin(a) * 11, 0, 8 - 11 * Math.cos(a)], g)
        rib.rotation.y = -a
        const h = 7.5 + 1.7 * Math.cos(a * 6)
        for (let j = 0; j < 6; j++)
          k.box([0, j * 0.37, -j * 0.87], [1.54 + j * 0.118, 0.39, 1], j % 2 ? bronze : '#84533c', undefined, rib)
        k.box([0, h * 0.5, -5], [0.32, h + 2, 0.32], brick, undefined, rib)
        k.box([0, h, -2.35], [2.3, 0.19, 6], copper, [-0.25, 0, 0], rib)
        k.beam([0, h - 3, -5], [0, h - 0.32, 0], 0.13, bronze, rib)
      }
      box(0, 4.4, -3, 11, 5.4, 0.18, '#d4bc95')
      break
    case 'cinder-gate':
      for (let i = -2; i <= 2; i++) {
        const x = i * 8.7
        arch(x, 4, 0, 4.35, 0.85, 4, '#996e51')
        wall(x - 4.35, 0.5, 0, 1.5, 7, 4.3, '#b7a286')
        box(x, 8.92, 0, 8.72, 0.96, 4.53, brick)
        for (let j = 0; j < 9; j++) box(x + j * 0.966 - 4.36, 10, 1.98, 0.13, 1.39, 0.15, iron)
        box(x, 10.65, 1.98, 8.8, 0.15, 0.18, bronze)
      }
      k.ring([0, 4.16, 2.1], 3.96, 0.062, p.accent, upright, g, true)
      break
    case 'tidewatch':
      k.drum([0, 5.25, 0], 1.65, 2.88, 16, ivory, 48, g)
      for (const y of [4, 9]) k.drum([0, y, 0], 2.58 - y * 0.077, 2.77 - y * 0.077, 2.2, '#92382d', 48, g)
      for (const y of [12.3, 13, 15.41]) k.drum([0, y, 0], 2.38, 2.31, 0.28, iron, 48, g)
      for (let j = 0; j < 16; j++) {
        const a = (tau * j) / 16
        brace([1.62 * Math.cos(a), 13, 1.62 * Math.sin(a)], [1.62 * Math.cos(a), 15.5, 1.62 * Math.sin(a)], 0.07)
      }
      k.drum([0, 16, 0], 0.14, 2.36, 1.26, brick, 48, g)
      k.drum([0, 14.2, 0], 0.84, 0.84, 1.59, p.accent, 32, g, true)
      k.halo([0, 14.2, 1.41], 8, p.accent, 0.8, g)
      for (let j = 0; j < 21; j++)
        k.rock(
          [k.random() * 20 - 10, -0.9, k.random() * 5 - 2],
          [2.3, 1 + k.random() * 2, 1.5],
          k.pick([iron, '#5d6468', '#6e706a']),
          [j, 0.54, 1.3],
          g
        )
      break
    case 'aurora-post':
      for (let i = -1; i <= 1; i++) {
        const x = i * 8.8
        for (let j = 0; j < 8; j++) arch(x, 0, 3 - j * 1.27, 4.15, 0.24, 1.31, j % 2 ? '#8495ab' : '#c6dce2')
        box(x, 0.4, 3, 7, 3.8, 0.6, brick)
        glazing(x, 1.32, 3.34, 6, 6.65, 1.39)
        for (const h of [2.71, 3.25]) box(x, h, 3, 5.7, 0.54, 0.45, ivory)
      }
      mast(-11, -2, 11)
      break
    case 'storm-orchard': {
      k.drum([0, 3.54, -1], 2, 3.6, 11, '#bf9873', 32, g)
      k.drum([0, 10.4, -1], 0.49, 2.69, 3.04, copper, 32, g)
      const rot = k.add(new T.Group(), [0, 7.43, 2.76], g)
      k.beam([0, 7.43, -1], [0, 7.43, 2.84], 0.24, iron, g)
      for (let i = 0; i < 4; i++) {
        const blade = k.add(new T.Group(), [0, 0, 0], rot)
        blade.rotation.z = (i * Math.PI) / 2
        k.box([0, 3.44, 0], [0.2, 6.8, 0.25], bronze, undefined, blade)
        k.box([0.74, 4.54, -0.1], [1.31, 4.54, 0.08], ivory, undefined, blade)
        for (let j = 0; j < 10; j++) k.box([0.68, 2.35 + j * 0.48, 0], [1.55, 0.064, 0.1], iron, undefined, blade)
      }
      k.ticks.push((t, phase) => {
        rot.rotation.z = t * 0.32 + 0.22 * phase
      })
      break
    }
    case 'star-ferry':
      for (let i = 0; i < 5; i++) {
        const r = 11 - i * 0.5
        k.ring([0, 5, -i * 6], r, 0.63, '#556474', upright, g)
        k.ring([0, 5, -i * 6], r - 0.62, 0.074, p.accent, upright, g, true)
        for (let j = 0; j < 16; j++) {
          const a = (j * tau) / 16
          box(r * Math.cos(a), 5 + r * Math.sin(a), -i * 6, 2.05, 2.6, 2.37, ivory, a)
          box((r - 0.22) * Math.cos(a), 5 + (r - 0.22) * Math.sin(a), -i * 6 + 1.2, 1.2, 1.25, 0.16, iron, a)
          box(
            (r - 0.26) * Math.cos(a),
            5 + (r - 0.26) * Math.sin(a),
            -i * 6 + 1.29,
            0.89,
            0.16,
            0.06,
            p.accent,
            a,
            true
          )
        }
      }
      break
  }
  // Foundations conceal the seam where the playable platform meets the skyline.
  wall(0, -2.59, 0.32, 33, 5, 7.28, '#938979')
}
