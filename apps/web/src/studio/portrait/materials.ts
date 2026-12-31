import {
  AdditiveBlending,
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
