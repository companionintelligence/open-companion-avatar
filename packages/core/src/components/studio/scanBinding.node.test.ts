import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { buildClothData, readClothData } from './clothData'
import { calibrate, carve } from './scanSurface'
import { paint } from './scanTexture'
import { rigScan } from './scanRig'

// Simulate a circular camera move with perspective, a fixed pose and
// opaque silhouettes. The geometry used for fitting comes only from the masks.
it('recovers a rig and pins the shared garment borders from a complete camera orbit', () => {
  const width = 306,
    height = 510,
    s = 245,
    d = 6
  const truth = Array.from({ length: 33 }, () => new Vector3())
  truth[0].set(0, 1.64, 0.105)
  for (const i of [0, 1]) {
    const side = i ? -1 : 1
    truth[7 + i].set(side * 0.07, 1.65, 0.01)
    truth[11 + i].set(side * 0.18, 1.47, 0)
    truth[13 + i].set(side * 0.3, 1.2, -0.03)
    truth[15 + i].set(side * 0.4, 0.98, 0.04)
    truth[17 + i].set(side * 0.45, 0.85, 0.054)
    truth[19 + i].set(side * 0.45, 0.864, 0.09)
    truth[23 + i].set(side * 0.095, 0.968, 0.017)
    truth[25 + i].set(side * 0.13, 0.55, 0.041)
    truth[27 + i].set(side * 0.156, 0.093, -0.023)
    truth[31 + i].set(side * 0.16, 0.028, 0.16)
  }
  const frames = Array.from({ length: 16 }, (_, i) => {
    const th = (i * 2 * Math.PI) / 16,
      cs = Math.cos(th),
      sn = Math.sin(th)
    const project = ({ x, y, z }: Vector3) => {
      const depth = x * sn + z * cs,
        k = s / (1 - depth / d)
      return { x: width * 0.5 + k * (x * cs - z * sn), y: height * 0.5 + k * (0.89 - y), z: -depth * k, visibility: 1 }
    }
    const mask = new Uint8Array(width * height),
      pixels = new Uint8ClampedArray(width * height * 4).fill(200)
    const sphere = (center: Vector3, radius: number) => {
      const { x, y } = project(center),
        r = radius * s
      for (let v = Math.round(y - r); v <= y + r; v++)
        for (let u = Math.round(x - r); u <= x + r; u++)
          if ((u - x) ** 2 + (v - y) ** 2 < r * r) mask[v * width + u] = 1
    }
    const capsule = (a: Vector3, b: Vector3, r: number, R = r) => {
      for (let j = 0; j <= 50; j++) sphere(a.clone().lerp(b, j / 50), r + ((R - r) * j) / 50)
    }
    capsule(new Vector3(0, 0.98, 0), new Vector3(0, 1.37, 0), 0.153, 0.146)
    capsule(new Vector3(0, 1.4, 0), new Vector3(0, 1.68, 0), 0.069, 0.096)
    sphere(new Vector3(0, 1.64, 0), 0.096)
    capsule(truth[11], truth[12], 0.069)
    for (const j of [0, 1]) {
      capsule(truth[11 + j], truth[13 + j], 0.06, 0.05)
      capsule(truth[13 + j], truth[15 + j], 0.05, 0.04)
      capsule(truth[15 + j], truth[17 + j], 0.04)
      capsule(truth[23 + j], truth[25 + j], 0.097, 0.06)
      capsule(truth[25 + j], truth[27 + j], 0.06, 0.05)
      capsule(truth[27 + j], truth[31 + j], 0.055, 0.038)
    }
    return { width, height, mask, pixels, pose: truth.map(project) }
  })

  const { cameras, joints } = calibrate(frames, d)
  const surface = carve(cameras, 0.014)
  const tex = paint(surface, cameras, 1024)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(tex.positions, 3))
  g.setAttribute('normal', new Float32BufferAttribute(tex.normals, 3))
  g.setAttribute('uv', new Float32BufferAttribute(tex.uv, 2))
  g.setIndex([...tex.indices])
  const scene = rigScan(
    g,
    new MeshStandardMaterial(),
    joints.map((v) => new Vector3().fromArray(v))
  )
  const arm = scene.getObjectByName('LeftForeArm')!.getWorldPosition(new Vector3())
  expect(arm.distanceTo(truth[13])).toBeLessThan(0.035)
  const garments = scene.children.filter((o): o is SkinnedMesh => o instanceof SkinnedMesh && o.userData.scanPins)
  expect(garments).toHaveLength(2)
  const data = buildClothData(scene, 'Greg')
  scene.userData.companionClothSolver = data
  expect(readClothData(scene, garments)).toBe(data)
  for (const mesh of garments) {
    const panel = data.panels.find((p) => p.node === mesh.name)!
    const pins = mesh.userData.scanPins as number[]
    expect(pins.length).toBeGreaterThan(24)
    expect(pins.every((i) => panel.inverseMass[panel.particleByVertex[i]] === 0)).toBe(true)
    expect(panel.inverseMass.some((m) => m > 0.5)).toBe(true)
  }
}, 15000)
