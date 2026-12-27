import * as T from 'three'
import type { WorldAssets } from './worldAssets'

export type V = [number, number, number]
export const tau = Math.PI * 2
export const up = new T.Vector3(0, 1, 0)
export const flat: V = [-Math.PI / 2, 0, 0]
export const polar = (angle: number, radius: number, y: number): V =>
  [radius * Math.sin(angle), y, radius * Math.cos(angle)]
export const fade = (t: number, start: number, end: number) => T.MathUtils.smoothstep(t, start, end)
export const pulse = (t: number, a: number, b: number, c: number, d: number) => fade(t, a, b) * (1 - fade(t, c, d))
export const fract = (n: number) => n - Math.floor(n)
type Tick = (seconds: number, phase: number) => void

// Each batch is a shape and finish within one rigid part. For example, the
// lighthouse rail posts are one draw, as are all the individual maple leaves.
type Batch = {
  geometry: T.BufferGeometry
  glow: boolean
  pieces: { matrix: T.Matrix4; color: T.Color }[]
}

export function radialMap() {
  const side = 64
  const pixels = new Uint8Array(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    const r = Math.hypot((i % side) - 31.5, Math.floor(i / side) - 31.5) / 32
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r) ** 3)], i * 4)
  }
  const map = new T.DataTexture(pixels, side, side)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

// Periodic height fields for the colour and relief of the same surface.
function surface(grain: boolean) {
  const side = 128
  const data = new Uint8Array(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    const x = (i % side) * tau / side
    const y = Math.floor(i / side) * tau / side
    const rings = y + 0.13 * Math.sin(x + Math.cos(y * 2)) + 0.08 * Math.sin(x * 2 - y)
    const grit = fract(Math.sin(i * 11.725) * 611.8)
    const value = grain
      ? 211 + 17 * Math.sin(rings * 13) + 11 * Math.sin(31 * rings) + 14 * grit
      : 195 + 11 * Math.sin(7 * x + 8 * Math.sin(y)) * Math.cos(3 * y) + 47 * grit
    data.set([value, value, value, 255], i * 4)
  }
  const map = new T.DataTexture(data, side, side)
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = true
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.needsUpdate = true
  return map
}

export class Kit {
  readonly root = new T.Group()
  readonly ticks: Tick[] = []
  private readonly groups = new Map<T.Group, Map<string, Batch>>()
  private readonly grain = surface(true)
  private readonly stone = surface(false)
  private readonly timber = new T.MeshStandardMaterial({ map: this.grain, roughness: .74, bumpMap: this.grain, bumpScale: .017 })
  private readonly matte = new T.MeshStandardMaterial({ map: this.stone, roughness: .77, metalness: .11,
    bumpMap: this.stone, bumpScale: .012, flatShading: true })
  private readonly lit = new T.MeshBasicMaterial({ toneMapped: false })
  private readonly map = radialMap()
  private seed = 31
  // Scans share GPU buffers and textures with the loader cache. Only the
  // instance transforms and the local lighting/material overrides are ours.
  readonly cleanup: (() => void)[] = []
  readonly borrowed = new Set<T.BufferGeometry>()
  readonly assets?: WorldAssets
  constructor(assets?: WorldAssets) {
    this.assets = assets
    if (!assets) return
    this.timber.map = assets.timber
    this.timber.normalMap = assets.grain
    this.timber.bumpMap = null
    this.timber.color.setScalar(1.85)
    this.matte.flatShading = false
  }

  random = () => {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  pick<T>(palette: T[]) {
    return palette[Math.floor(this.random() * palette.length)]
  }

  add<O extends T.Object3D>(object: O, at: V, parent = this.root) {
    object.position.set(...at)
    parent.add(object)
    return object
  }

  private stamp(key: string, make: () => T.BufferGeometry, at: V, size: V, color: string,
    rotation: V | T.Quaternion = [0, 0, 0], parent = this.root, glow = false) {
    let parts = this.groups.get(parent)
    if (!parts) this.groups.set(parent, parts = new Map())
    const name = glow ? key + '-light' : key
    let batch = parts.get(name)
    if (!batch) {
      batch = { geometry: make(), glow, pieces: [] }
      parts.set(name, batch)
    }
    const q = rotation instanceof T.Quaternion ? rotation : new T.Quaternion().setFromEuler(new T.Euler(...rotation))
    const matrix = new T.Matrix4().compose(new T.Vector3(...at), q, new T.Vector3(...size))
    batch.pieces.push({ matrix, color: new T.Color(color) })
  }

  box(at: V, size: V, color: string, rotation?: V, parent?: T.Group, glow = false) {
    this.stamp('box', () => new T.BoxGeometry(), at, size, color, rotation, parent, glow)
  }

  rock(at: V, radii: V, color: string, rotation?: V, parent?: T.Group) {
    this.stamp('stone', () => new T.DodecahedronGeometry(), at, radii, color, rotation, parent)
  }

  drum(at: V, top: number, bottom: number, height: number, color: string, sides = 32,
    parent?: T.Group, glow = false, rotation?: V | T.Quaternion) {
    const taper = top / bottom
    this.stamp('drum' + sides + '/' + taper, () => new T.CylinderGeometry(taper, 1, 1, sides),
      at, [bottom, height, bottom], color, rotation, parent, glow)
  }

  beam(from: V, to: V, radius: number, color: string, parent?: T.Group, taper = 1, glow = false) {
    const a = new T.Vector3(...from)
    const d = new T.Vector3(...to).sub(a)
    const at = a.addScaledVector(d, 0.5).toArray()
    const length = d.length()
    const rotation = new T.Quaternion().setFromUnitVectors(up, d.normalize())
    this.drum(at, radius * taper, radius, length, color, 7, parent, glow, rotation)
  }

  ring(at: V, radius: number, width: number, color: string, rotation = flat, parent?: T.Group, glow = false) {
    const ratio = width / radius
    this.stamp('ring' + ratio, () => new T.TorusGeometry(1, ratio, 7, 96),
      at, [radius, radius, radius], color, rotation, parent, glow)
  }

  halo(at: V, size: number, color: string, opacity = 0.65, parent?: T.Group) {
    const sprite = new T.Sprite(new T.SpriteMaterial({
      map: this.map, color, transparent: true, blending: T.AdditiveBlending,
      depthWrite: false, opacity, toneMapped: false
    }))
    // Halo billboards have no volume. The camera-clearance probe is a world ray
    // with no camera, so Three cannot orient a Sprite for that ray.
    sprite.raycast = () => {}
    sprite.scale.setScalar(size)
    return this.add(sprite, at, parent)
  }

  shadow(at: V, width: number, depth: number) {
    const material = new T.MeshBasicMaterial({ map: this.map, color: '#070516', opacity: 0.89, transparent: true, depthWrite: false })
    const shadow = this.add(new T.Mesh(new T.PlaneGeometry(width, depth), material), at)
    shadow.rotation.x = flat[0]
    return shadow
  }

  /** Animate many independent particles without making a node or material per particle. */
  particles(count: number, colors: string[], move: (p: T.Object3D, i: number, t: number, phase: number) => void,
    parent = this.root, glowing = true) {
    const mesh = new T.InstancedMesh(new T.OctahedronGeometry(), glowing ? this.lit : this.matte, count)
    mesh.raycast = () => {}
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    parent.add(mesh)
    for (let i = 0; i < count; i++) mesh.setColorAt(i, new T.Color(this.pick(colors)))
    const particle = new T.Object3D()
    this.ticks.push((t, phase) => {
      for (let i = 0; i < count; i++) {
        move(particle, i, t, phase)
        particle.updateMatrix()
        mesh.setMatrixAt(i, particle.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    })
  }

  finish() {
    for (const [parent, batches] of this.groups) {
      for (const [name, { geometry, glow, pieces }] of batches) {
        const mesh = new T.InstancedMesh(geometry, glow ? this.lit : name === 'box' ? this.timber : this.matte, pieces.length)
        pieces.forEach(({ matrix, color }, i) => {
          mesh.setMatrixAt(i, matrix)
          mesh.setColorAt(i, color)
        })
        mesh.receiveShadow = !glow
        mesh.castShadow = !glow
        parent.add(mesh)
      }
    }
    this.groups.clear()
  }

  dispose() {
    const materials = new Set<T.Material>([this.lit, this.matte, this.timber])
    this.root.traverse((node) => {
      if (node instanceof T.Mesh && !this.borrowed.has(node.geometry)) node.geometry.dispose()
      if (node instanceof T.DirectionalLight) node.shadow.dispose()
      if (node instanceof T.InstancedMesh) node.dispose()
      if (node instanceof T.Mesh || node instanceof T.Sprite) materials.add(node.material)
    })
    for (const material of materials) material.dispose()
    for (const release of this.cleanup.splice(0)) release()
    this.grain.dispose()
    this.stone.dispose()
    this.map.dispose()
    this.borrowed.clear()
    this.root.clear()
    this.ticks.length = 0
  }
}
