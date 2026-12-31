import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { inventory, position, total } from './story'

export function contact(width: number, depth: number, alpha = 0.72) {
  const image = document.createElement('canvas')
  image.width = image.height = 96
  const c = image.getContext('2d')!
  const gradient = c.createRadialGradient(48, 48, 0, 48, 48, 48)
  gradient.addColorStop(0, '#170e0c')
  gradient.addColorStop(1, '#170e0c00')
  c.fillStyle = gradient
  c.fillRect(0, 0, 96, 96)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(width, depth),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(image), transparent: true, opacity: alpha, depthWrite: false })
  )
  shadow.rotation.x = -Math.PI / 2
  return shadow
}

export function lounge() {
  const group = new T.Group()
  const dark = 0x39281d,
    oak = 0x98613f,
    cream = 0xf1d8ae,
    olive = 0x567267,
    orange = 0xcc603b
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, r = 0.002) {
    const m = new T.Mesh(
      r > 0.005 ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color })
    )
    m.position.set(x, y, z)
    group.add(m)
    return m
  }
  function rod(x: number, y: number, z: number, r: number, h: number, color: number, b = r) {
    const m = new T.Mesh(new T.CylinderGeometry(r, b, h, 48), new T.MeshStandardMaterial({ color }))
    group.add(m)
    m.position.set(x, y, z)
    return m
  }
  function shade(x: number, z: number, w: number, d: number) {
    const m = contact(w, d)
    group.add(m)
    m.position.set(x, 0.015, z)
  }
  // Walnut walls, picture window, warm diffuse morning light.
  box(0, 1.5, -2.54, 12, 3, 0.12, 0xdcc9af)
  box(0, 3, -0.24, 12, 0.08, 5, cream)
  for (let i = 0; i < 42; i++) box(-5.1 + i * 0.25, -0.04, 0, 0.248, 0.08, 9, [0xab7b56, 0xa27451, 0xb98966][i % 3])
  for (let i = 0; i < 26; i++) box(1.85 + i * 0.114, 1.5, -2.44, 0.087, 3, 0.115, oak, 0.009)
  box(-2.97, 1.5, -2.43, 3.9, 2.84, 0.09, dark)
  const sky = document.createElement('canvas')
  sky.width = 1024
  sky.height = 768
  const g = sky.getContext('2d')!
  const fill = g.createLinearGradient(0, 0, 0, 720)
  fill.addColorStop(0, '#6bb1bb')
  fill.addColorStop(0.66, '#ffe2ad')
  fill.addColorStop(1, '#fea164')
  g.fillStyle = fill
  g.fillRect(0, 0, 1024, 768)
  g.fillStyle = '#fff4d6'
  g.beginPath()
  g.arc(555, 268, 89, 0, Math.PI * 2)
  g.fill()
  for (let i = 0; i < 6; i++) {
    g.fillStyle = ['#eca57d', '#d88f68', '#aa7360', '#745953', '#505150', '#304346'][i]
    g.beginPath()
    for (let u = 0; u < 1025; u++)
      g.lineTo(
        u,
        386 + i * 70 - 48 * Math.cos(0.008 * u + i * 1.5) - 27 * Math.sin(u * 0.014 + i) - 3 * Math.sin(u * 0.396)
      )
    g.lineTo(1024, 768)
    g.lineTo(0, 768)
    g.fill()
  }
  const tex = new T.CanvasTexture(sky)
  tex.colorSpace = T.SRGBColorSpace
  const glass = new T.Mesh(new T.PlaneGeometry(3.78, 2.7), new T.MeshBasicMaterial({ map: tex }))
  group.add(glass)
  glass.position.set(-2.97, 1.5, -2.378)
  for (let i = 0; i < 3; i++) box(-4 + i, 1.5, -2.34, 0.034, 2.75, 0.08, dark)
  for (let i = 0; i < 10; i++)
    box(-1.04 + i * 0.042, 1.5, -2.27 + Math.sin(i * 1.2) * 0.03, 0.07, 3, 0.06, cream, 0.035)
  box(0.5, 1.86, -2.392, 1.42, 1.32, 0.069, dark)
  box(0.5, 1.86, -2.35, 1.34, 1.24, 0.03, cream)
  rod(0.39, 1.99, -2.325, 0.37, 0.008, orange).rotation.x = Math.PI / 2
  for (let i = 0; i < 7; i++) box(0.6, 1.77 - 0.063 * i, -2.308, 1 - 0.06 * i, 0.05, 0.02, i < 4 ? olive : dark)
  box(0.1, 0.004, 0, 4.3, 0.009, 3.08, 0xcbb69a)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) box(0.1, 0.01, side * (1.36 + i * 0.044), 4.25, 0.002, 0.014, 0x7c543a)
  }
  const [sofa, table, lamp, chair] = inventory
  for (const item of [sofa, chair]) {
    const { x, z, w, d } = item
    const color = item === sofa ? olive : orange
    shade(x, z, w * 1.43, d * 1.65)
    box(x, 0.24, z, w, 0.21, d, color, 0.065)
    for (const dir of [-1, 1]) {
      box(x + dir * (w / 2 - 0.09), 0.45, z, 0.18, 0.4, d, color, 0.066)
      for (const depth of [-1, 1]) rod(x + dir * (w / 2 - 0.14), 0.087, z + depth * 0.29, 0.049, 0.15, dark, 0.03)
    }
    const n = item === sofa ? 3 : 1
    const size = (w - 0.33) / n
    for (let i = 0; i < n; i++) {
      const xx = x + (i - (n - 1) / 2) * size
      box(xx, 0.388, z + 0.05, size - 0.012, 0.16, d - 0.12, color, 0.062)
      box(xx, 0.61, z - 0.3, size - 0.002, 0.66, 0.21, color, 0.075).rotation.x = -0.16
    }
  }
  for (const dir of [-1, 1]) {
    const pillow = box(dir * 0.91, 0.632, sofa.z - 0.005, 0.42, 0.42, 0.18, dir > 0 ? cream : 0xc69155, 0.09)
    pillow.rotation.set(-0.32, dir * -0.28, dir * -0.184)
  }
  const { x, z, w, d } = table
  shade(x, z, w * 1.5, d * 1.55)
  box(x, 0.381, z, w, 0.088, d, oak, 0.043)
  for (const side of [-1, 1]) box(x + side * 0.35, 0.182, z, 0.074, 0.35, d - 0.18, dark, 0.019)
  box(-0.12, 0.444, 0.02, 0.32, 0.032, 0.22, cream, 0.009).rotation.y = 0.12
  box(-0.12, 0.47, 0.02, 0.29, 0.027, 0.19, olive, 0.009).rotation.y = -0.055
  rod(0.26, 0.486, 0.05, 0.056, 0.12, cream, 0.046)
  rod(0.26, 0.547, 0.05, 0.045, 0.004, dark)
  const handle = new T.Mesh(new T.TorusGeometry(0.033, 0.007, 12, 24), new T.MeshStandardMaterial({ color: cream }))
  group.add(handle)
  handle.position.set(0.319, 0.49, 0.05)
  const lx = lamp.x,
    lz = lamp.z
  shade(lx, lz, 0.79, 0.79)
  rod(lx, 0.039, lz, 0.164, 0.065, dark, 0.19)
  rod(lx, 0.85, lz, 0.014, 1.64, dark)
  const lampshade = rod(lx, 1.63, lz, 0.169, 0.35, cream, 0.23)
  lampshade.material.emissive.setHex(0xf7b357)
  const light = new T.PointLight(0xffad5d, 1.62, 2.54)
  light.position.set(lx, 1.41, lz)
  group.add(light)
  // The ceramic planter is scenery outside the four-object fixture.
  rod(-1.88, 0.244, -1.59, 0.22, 0.45, 0xb96542, 0.15)
  shade(-1.88, -1.59, 0.64, 0.64)
  for (let i = 0; i < 16; i++) {
    const m = new T.Mesh(
      new T.SphereGeometry(0.12, 16, 10),
      new T.MeshStandardMaterial({ color: i % 2 ? 0x356443 : 0x61763c })
    )
    const angle = i * 2.4
    m.scale.set(0.8, 2.7, 0.43)
    m.rotation.set(Math.sin(angle) * 0.64, angle, Math.cos(angle))
    m.position.set(-1.88 + 0.21 * Math.sin(angle), 0.61 + i * 0.046, -1.59 + 0.18 * Math.cos(angle))
    group.add(m)
  }
  const trail = new T.Group()
  for (let i = 0; i <= 23; i++) {
    const [tx, tz] = position((total * i) / 23)
    const point = new T.Mesh(new T.RingGeometry(0.013, 0.024, 24), new T.MeshBasicMaterial({ color: 0xffffd8 }))
    point.position.set(tx, 0.02, tz)
    point.rotation.x = -Math.PI / 2
    trail.add(point)
  }
  group.add(trail)
  return { group, trail }
}
