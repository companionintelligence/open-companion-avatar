import {
  AdditiveBlending,
  Color,
  SRGBColorSpace,
  Vector2,
  type Bone,
  MathUtils,
  MeshStandardMaterial,
  NoColorSpace,
  type SkinnedMesh,
  type Texture
} from 'three'

export interface PortraitOptions {
  skinGain?: [number, number, number]
  orm?: Texture
  quality?: 'full' | 'light'
}

/** Keep the loader's materials intact in case another actor shares the GLB. */
export function portraitMaterials(surfaces: SkinnedMesh[], options: PortraitOptions) {
  const restore: (() => void)[] = []
  const folds: MeshStandardMaterial[] = []
  const orm = options.quality === 'light' ? undefined : options.orm?.clone()
  if (orm) {
    orm.flipY = false
    orm.colorSpace = NoColorSpace
    orm.needsUpdate = true
  }
  const gain = options.skinGain ?? [1, 1, 1]
  const channel = (n: number) => (Number.isFinite(n) ? MathUtils.clamp(n, 0.5, 2) : 1)
  for (const mesh of surfaces) {
    const source = mesh.material
    if (!(source instanceof MeshStandardMaterial)) continue
    const material = source.clone()
    const frustum = mesh.frustumCulled
    mesh.frustumCulled = false
    mesh.material = material
    restore.push(() => {
      mesh.material = source
      mesh.frustumCulled = frustum
      material.dispose()
    })
    if (source.name.startsWith('cornea')) {
      // In the file the covers are opaque black. Keep additive highlights
      // without covering the iris or writing an opaque surface into depth.
      material.transparent = true
      material.depthWrite = false
      material.blending = AdditiveBlending
    } else if (source.name === 'gums' || source.name === 'teeth' || source.name === 'tongue') {
      // The mouth interior receives the same unoccluded room light as the face.
      // Soften specular flashes inside the mouth, especially on wide vowels.
      material.roughness = source.name === 'teeth' ? 0.6 : 0.74
      material.color.multiplyScalar(source.name === 'teeth' ? 0.86 : source.name === 'tongue' ? 0.51 : 0.16)
    } else if (source.name === 'smile_folds') {
      material.transparent = true
      material.depthWrite = false
      material.opacity = 0
      folds.push(material)
    } else if (source.name === 'skin') {
      material.color.setRGB(channel(gain[0]), channel(gain[1]), channel(gain[2]))
      if (orm) {
        material.roughnessMap = orm
        material.roughness = 1
      }
    }
  }
  return {
    setSmile(value: number) {
      for (const material of folds) material.opacity = value
    },
    dispose() {
      for (const undo of restore) undo()
      orm?.dispose()
    }
  }
}

// Sample the local neck UVs after the V4 skin gain has been applied. Atlas
// backgrounds, hair and makeup should have no influence on the body tint.
function neckTone(mesh: SkinnedMesh, bone: Bone) {
  const material = mesh.material
  const { uv, skinIndex, skinWeight, color } = mesh.geometry.attributes
  const indices = mesh.geometry.index
  if (!(material instanceof MeshStandardMaterial) || !material.map || !indices || !uv) return
  const map = material.map
  const image = map.image as ImageBitmap | { width: number; height: number; data: Uint8Array } | undefined
  if (!image?.width || !image.height) return
  let pixels: Uint8Array | Uint8ClampedArray
  let width = image.width,
    height = image.height
  if ('data' in image) {
    if (!(image.data instanceof Uint8Array) || image.data.length !== 4 * width * height) return
    pixels = image.data
  } else {
    if (typeof document === 'undefined') return
    try {
      const canvas = document.createElement('canvas')
      width = height = canvas.width = canvas.height = 256
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(image, 0, 0, width, height)
      pixels = ctx.getImageData(0, 0, width, height).data
    } catch {
      // A disposed bitmap or disabled canvas must not prevent attachment.
      return
    }
  }
  const slot = mesh.skeleton.bones.indexOf(bone)
  const at = new Vector2()
  const value = new Color()
  const sum = new Color(0)
  let count = 0
  for (const i of indices.array) {
    if (skinIndex.getX(i) !== slot || skinWeight.getX(i) !== 1) continue
    map.transformUv(at.set(uv.getX(i), uv.getY(i)))
    const x = MathUtils.clamp(Math.floor(at.x * width), 0, width - 1)
    const y = MathUtils.clamp(Math.floor(at.y * height), 0, height - 1)
    const offset = 4 * (x + y * width)
    if (!(pixels[offset + 3] > 128 && pixels[offset] > 8)) continue
    value.setRGB(pixels[offset] / 255, pixels[offset + 1] / 255, pixels[offset + 2] / 255)
    if (map.colorSpace === SRGBColorSpace) value.convertSRGBToLinear()
    if (material.vertexColors && color) {
      value.r *= color.getX(i)
      value.g *= color.getY(i)
      value.b *= color.getZ(i)
    }
    sum.add(value)
    count++
  }
  if (count >= 12) return sum.multiplyScalar(1 / count).multiply(material.color)
}

export function balanceWorkshopSkin(body: SkinnedMesh, neck: Bone, skin: SkinnedMesh, collar: Bone) {
  const original = body.material
  if (!(original instanceof MeshStandardMaterial)) return
  const from = neckTone(body, neck)
  const to = neckTone(skin, collar)
  if (!from || !to) return
  const material = original.clone()
  for (const key of ['r', 'g', 'b'] as const) {
    const gain = to[key] / Math.max(0.01, from[key])
    if (Number.isFinite(gain)) material.color[key] *= MathUtils.clamp(gain, 0.5, 2)
  }
  body.material = material
  return () => {
    body.material = original
    material.dispose()
  }
}
