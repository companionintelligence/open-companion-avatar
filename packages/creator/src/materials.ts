import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  Scene,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector3,
  LinearMipmapLinearFilter,
  LinearFilter,
  SRGBColorSpace,
  DoubleSide
} from 'three'
import { combinedPack, type PackPart, type WorkshopPack } from './packs'
import type { Recipe } from './types'

function geometry(part: PackPart) {
  switch (part.shape) {
    case 'box':
      return new BoxGeometry()
    case 'cone':
      return new CylinderGeometry(0, 0.5, 1, 24)
    case 'cylinder':
      return new CylinderGeometry(0.5, 0.5, 1, 32)
    case 'orb':
      return new SphereGeometry(0.5, 28, 18)
    case 'ring':
      return new TorusGeometry(0.46, 0.04, 12, 48)
    case 'mesh': {
      const surface = new BufferGeometry()
      // Authoring uses indexed triangles. Expand them for flat facets, removing
      // unused vertices and avoiding a zero normal where two faces meet.
      const points = part.triangles!.flatMap((t) => t.flatMap((i) => part.vertices![i]))
      surface.setAttribute('position', new Float32BufferAttribute(points, 3))
      surface.setIndex(Array.from({ length: points.length / 3 }, (_, i) => i))
      surface.computeVertexNormals()
      return surface
    }
  }
}

export function wardrobe(scene: Scene, r: Recipe, skeleton: Skeleton, pack: WorkshopPack) {
  const depth = 1 + r.build * 0.0016
  const head = 1 + r.headSize * 0.0014
  const width = 1 + r.build * 0.0026
  const anchors = {
    head: ['Head', 1.59, 0],
    neck: ['Neck', 1.313, 0],
    chest: ['Spine2', 1.176, 0.135 * depth],
    back: ['Spine2', 1.133, -0.122 * depth],
    torso: ['Spine', 1.08, 0],
    waist: ['Hips', 0.882, 0],
    leftHand: ['LeftHand', 1.267, 0],
    rightHand: ['RightHand', 1.267, 0]
  } as const
  pack.parts.forEach((p, index) => {
    const [name, y, z] = anchors[p.slot],
      bone = skeleton.getBoneByName(name)!
    const mesh = geometry(p)
    const resize =
      p.slot === 'head'
        ? new Vector3(head, head, head)
        : p.slot.endsWith('Hand')
          ? new Vector3(1, 1, 1)
          : new Vector3(width * (1 + (p.slot === 'waist' ? (r.hips ?? 0) : (r.shoulders ?? 0)) * 0.0012), 1, depth)
    const base = new Vector3(0, y, z)
    if (p.slot.endsWith('Hand')) bone.getWorldPosition(base)
    const rot = new Quaternion().setFromEuler(
      new Euler(...(p.rotate.map((x) => (x * Math.PI) / 180) as [number, number, number]))
    )
    const center = base.add(new Vector3(...p.offset).multiply(resize))
    mesh.applyMatrix4(new Matrix4().compose(center, rot, new Vector3(...p.size).multiply(resize)))
    mesh.deleteAttribute('uv')
    const n = mesh.attributes.position.count
    const joints = new Uint16Array(n * 4),
      weights = new Float32Array(n * 4),
      colors = new Float32Array(n * 3)
    const tint = new Color(p.color.startsWith('#') ? p.color : r[p.color as 'accent' | 'top' | 'bottom' | 'shoes'])
    const id = skeleton.bones.indexOf(bone)
    // Custom jacket and dress panels follow the same spine as the base
    // outfit. Interpolate by bind height, with no user-controlled bone IDs.
    const spine = ['Hips', 'Spine', 'Spine1', 'Spine2'].map((name) =>
      skeleton.bones.indexOf(skeleton.getBoneByName(name)!)
    )
    const pos = mesh.attributes.position
    for (let i = 0; i < n; i++) {
      joints[i * 4] = id
      weights[i * 4] = 1
      if (p.slot === 'torso') {
        const y = pos.getY(i)
        const t = Math.max(0, Math.min(3, (y - 0.855) * 8.65))
        const j = Math.floor(t)
        joints[i * 4] = spine[j]
        if (t > j) {
          joints[i * 4 + 1] = spine[j + 1]
          weights[i * 4 + 1] = t - j
          weights[i * 4] = 1 - weights[i * 4 + 1]
        }
        const blend = Math.max(0, Math.min(1, (1.25 - y) / 0.38))
        const hip = (r.hips ?? 0) * 0.0012,
          shoulder = (r.shoulders ?? 0) * 0.0012
        pos.setX(i, pos.getX(i) * (1 + (blend * (hip - shoulder)) / (1 + shoulder)))
      }
      tint.toArray(colors, i * 3)
    }
    if (p.slot === 'torso') mesh.computeVertexNormals()
    mesh.setAttribute('color', new Float32BufferAttribute(colors, 3))
    mesh.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
    mesh.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
    const skin = new SkinnedMesh(mesh, new MeshStandardMaterial({ vertexColors: true }))
    skin.name = 'Pack_' + index
    skin.bind(skeleton, new Matrix4())
    skin.frustumCulled = false
    scene.add(skin)
  })
}

// The two crossing sets of yarn alternate which lies on top. Bake the tile
// into the browser GLB so a new viewer needs no shader or external resources.
function weave() {
  const n = 128,
    colors = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / 8,
        v = y / 8
      const high = (Math.floor(u) + Math.floor(v)) & 1 ? u : v
      const shade = 220 + 32 * Math.sin(Math.PI * (high % 1)) + 3 * Math.sin(12 * high)
      const i = (x + y * n) * 4
      colors.set([shade, shade, shade, 255], i)
    }
  const map = new DataTexture(colors, n, n)
  map.wrapS = map.wrapT = RepeatWrapping
  map.colorSpace = SRGBColorSpace
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}
const finishes = {
  matte: { roughness: 0.85, metalness: 0 },
  woven: { roughness: 0.81, metalness: 0, sheen: 0.44, sheenColor: 0x877362, sheenRoughness: 0.86 },
  satin: { roughness: 0.32, metalness: 0.04, sheen: 0.67, sheenColor: 0xb8abcc, sheenRoughness: 0.32 },
  metal: { roughness: 0.34, metalness: 0.68, clearcoat: 0.48, clearcoatRoughness: 0.24 }
}
export function finishMaterials(scene: Scene, r: Recipe) {
  const pack = combinedPack(r)
  let tile: DataTexture | undefined
  for (const mesh of scene.children) {
    if (!(mesh instanceof SkinnedMesh)) continue
    const name = mesh.name
    const accessory = name.startsWith('Pack_') ? pack?.parts[Number(name.slice(5))] : undefined
    const cloth = ['Top', 'Bottom', 'Regalia'].includes(name)
    const shell = r.family === 'robot' && ['Face', 'Body'].includes(name)
    const fabric = accessory?.material ?? (accessory || cloth ? (r.material ?? 'woven') : undefined)
    const previous = mesh.material as MeshStandardMaterial
    const properties = fabric
      ? finishes[fabric]
      : name === 'Eyes'
        ? { clearcoat: 0.83, clearcoatRoughness: 0.17, roughness: 0.32 }
        : name === 'Hairstyle' || name === 'Wings'
          ? { roughness: 0.46, sheen: 0.53, sheenColor: 0x9e8075, sheenRoughness: 0.47 }
          : shell
            ? { roughness: 0.26, metalness: 0.21, clearcoat: 0.84, clearcoatRoughness: 0.18 }
            : name === 'Footwear'
              ? { roughness: 0.48, clearcoat: 0.18, clearcoatRoughness: 0.46 }
              : name === 'Face' || name === 'Body'
                ? { roughness: 0.72, specularIntensity: 0.43 }
                : undefined
    if (!properties) continue
    const mat = new MeshPhysicalMaterial({ vertexColors: true, ...properties })
    mat.name = name + '_' + (fabric ?? 'surface')
    if (accessory?.shape === 'mesh') mat.side = DoubleSide
    if (fabric === 'woven' && typeof document !== 'undefined' && typeof ImageData !== 'undefined') {
      tile ??= weave()
      const position = mesh.geometry.attributes.position,
        uv = new Float32Array(position.count * 2)
      for (let i = 0; i < position.count; i++) {
        uv[2 * i] = (position.getX(i) + position.getZ(i) * 0.64) * 8.5
        uv[2 * i + 1] = (position.getY(i) + position.getZ(i) * 0.25) * 8.5
      }
      mesh.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
      mat.map = tile
    }
    previous.dispose()
    mesh.material = mat
  }
}
