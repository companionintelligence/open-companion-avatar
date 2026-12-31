import { MathUtils, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { frameOf, mapHeight, mapWidth, detailWidth, detailHeight, type Design } from './design'
import { anchors } from './anchors'

// Both eyes share an RPM atlas. Tint its iris ring from the original luminance
// each time, leaving highlights, pupil, limbal ring and whites intact.
export function eyes(material: MeshStandardMaterial) {
  const map = material.map
  const image = map?.image as ImageBitmap | undefined
  if (!map || !image?.width) return
  const canvas = document.createElement('canvas')
  const w = (canvas.width = image.width),
    h = (canvas.height = image.height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  image.close?.()
  map.image = canvas
  const source = ctx.getImageData(0, 0, w, h)
  const output = ctx.createImageData(w, h)
  return (color?: string) => {
    output.data.set(source.data)
    if (color) {
      const rgb = [0, 1, 2].map((k) => parseInt(color.slice(1 + k * 2, 3 + k * 2), 16))
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const radius = Math.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5)
          if (radius > 0.2 || radius < 0.074) continue
          const i = 4 * (y * w + x)
          const light = source.data[i] * 0.3 + source.data[i + 1] * 0.59 + source.data[i + 2] * 0.11
          const t =
            MathUtils.smoothstep(radius, 0.074, 0.094) *
            (1 - MathUtils.smoothstep(radius, 0.17, 0.2)) *
            (1 - MathUtils.smoothstep(light, 145, 185))
          for (let k = 0; k < 3; k++) output.data[i + k] = MathUtils.lerp(source.data[i + k], (rgb[k] * light) / 83, t)
        }
    }
    ctx.putImageData(output, 0, 0)
    map.needsUpdate = true
  }
}

// Rasterize the neutral head's UV triangles, projecting the aligned, masked face map
// onto exposed skin. A baked base color follows all existing morphs and exports to GLB.
export function paintFace(
  geometry: BufferGeometry,
  material: MeshStandardMaterial,
  design: Design,
  base: string,
  detail?: Uint8Array
) {
  const map = material.map
  const image = map?.image as ImageBitmap | undefined
  if (!design.fit || !map || !image?.width || !geometry.index) return
  const canvas = document.createElement('canvas')
  const w = (canvas.width = detail ? 2048 : Math.min(1024, image.width))
  const h = (canvas.height = detail ? Math.round((2048 * image.height) / image.width) : Math.min(1024, image.height))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, w, h)
  const rgba = ctx.getImageData(0, 0, w, h)
  const pixels = rgba.data
  const atlas = detail ? '' : atob(design.fit.pixels)
  const gain = [178, 128, 106].map((n, k) => parseInt(base.slice(1 + k * 2, 3 + k * 2), 16) / n)
  const eye = frameOf(design.face).eyes
  const ref = anchors(design.face)
  const iris = ref[473]
  const { position, uv } = geometry.attributes
  const vertices = Array.from({ length: position.count }, (_, i) => ({
    x: position.getX(i) * 1000,
    y: (eye - position.getY(i)) * 1000,
    z: position.getZ(i),
    u: uv.getX(i) * w - 0.5,
    v: uv.getY(i) * h - 0.5
  }))
  const triangles = geometry.index.array
  for (let i = 0; i < triangles.length; i += 3) {
    const a = vertices[triangles[i]],
      b = vertices[triangles[i + 1]],
      c = vertices[triangles[i + 2]]
    if (Math.max(a.z, b.z, c.z) < 0.035 || Math.min(a.y, b.y, c.y) > 120 || Math.max(a.y, b.y, c.y) < -80) continue
    const det = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v)
    if (Math.abs(det) < 1e-7) continue
    const left = Math.max(0, Math.ceil(Math.min(a.u, b.u, c.u))),
      right = Math.min(w - 1, Math.max(a.u, b.u, c.u))
    const top = Math.max(0, Math.ceil(Math.min(a.v, b.v, c.v))),
      bottom = Math.min(h - 1, Math.max(a.v, b.v, c.v))
    for (let v = top; v <= bottom; v++)
      for (let u = left; u <= right; u++) {
        const l = ((b.v - c.v) * (u - c.u) + (c.u - b.u) * (v - c.v)) / det
        const m = ((c.v - a.v) * (u - c.u) + (a.u - c.u) * (v - c.v)) / det
        const n = 1 - l - m
        if (l < 0 || m < 0 || n < 0) continue
        const x = l * a.x + m * b.x + n * c.x,
          y = l * a.y + m * b.y + n * c.y
        if (detail) {
          const tx = ((x + 80) * detailWidth) / 160 - 0.5,
            ty = ((y + 80) * detailHeight) / 200 - 0.5
          if (tx < 0 || ty < 0 || tx >= detailWidth - 1 || ty >= detailHeight - 1) continue
          const index = 4 * (Math.floor(ty) * detailWidth + Math.floor(tx))
          const channel = (k: number) => {
            const at = (i: number) => MathUtils.lerp(detail[i], detail[i + 4], tx % 1)
            return MathUtils.lerp(at(index + k), at(index + detailWidth * 4 + k), ty % 1)
          }
          const blend = ((0.96 * channel(3)) / 255) * MathUtils.smoothstep(l * a.z + m * b.z + n * c.z, 0.04, 0.083)
          if (!blend) continue
          const dest = (v * w + u) * 4
          for (let k = 0; k < 3; k++) pixels[dest + k] = MathUtils.lerp(pixels[dest + k], channel(k) * gain[k], blend)
          continue
        }
        const edge = (x / 70) ** 2 + ((y - 30) / 82) ** 2
        if (edge >= 1) continue
        const lid = ((Math.abs(x) - iris.x) / 19) ** 2 + ((y - iris.y) / 9) ** 2
        const lips = (x / (ref[291].x + 1)) ** 4 + ((y - (ref[13].y + ref[14].y) / 2) / 7) ** 2
        const blend =
          0.82 *
          MathUtils.smoothstep(lips, 1, 2.25) *
          (1 - MathUtils.smoothstep(edge, 0.52, 1)) *
          MathUtils.smoothstep(lid, 1, 1.65) *
          MathUtils.smoothstep(l * a.z + m * b.z + n * c.z, 0.052, 0.095)
        if (blend === 0) continue
        const tx = ((x + 80) * mapWidth) / 160 - 0.5,
          ty = ((y + 80) * mapHeight) / 200 - 0.5
        const index = 3 * (Math.floor(ty) * mapWidth + Math.floor(tx))
        const dest = (v * w + u) * 4
        for (let k = 0; k < 3; k++) {
          const read = (p: number) => MathUtils.lerp(atlas.charCodeAt(p + k), atlas.charCodeAt(p + k + 3), tx % 1)
          const value = MathUtils.lerp(read(index), read(index + 3 * mapWidth), ty % 1) * gain[k]
          pixels[dest + k] = MathUtils.lerp(pixels[dest + k], value, blend)
        }
      }
  }
  ctx.putImageData(rgba, 0, 0)
  if (detail) {
    material.roughness = 0.74
    material.metalness = 0
    material.normalScale.multiplyScalar(0.45)
    map.anisotropy = 4
  }
  map.image = canvas
  map.needsUpdate = true
  image.close?.()
}
