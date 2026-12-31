import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { sharp } from '../sharp.mjs'
import { ramp } from './profile.mjs'

const clamp = (x) => Math.max(0, Math.min(255, Math.round(x)))
const rgb = (hex) => (hex ? [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) : null)

// Transfer restrained detail to forehead, nose and cheeks only. Leave the donor
// mouth, ears, eyes and brows animatable. A missing/uncertain pupil pair disables
// projection, even if there is a crop in the folder.
export async function faceDetail(folder, fit) {
  const p = fit.pupils
  if (
    !Array.isArray(p) ||
    p.length !== 2 ||
    !p.every(
      (row) => Array.isArray(row) && row.length === 2 && row.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)
    )
  )
    return
  const [[x, y], [r, h]] = p
  if (r - x < 0.2 || r - x > 0.56 || Math.abs(y - h) > 0.04 || y < 0.25 || y > 0.68) return
  const path = join(folder, 'fit', 'face.jpg')
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw Error('Expected a local portrait crop')
  const im = sharp(path, { limitInputPixels: 4096 ** 2 })
    .resize(512, 512)
    .toColourspace('srgb')
    .removeAlpha()
  const texture = await im.clone().raw().toBuffer(),
    smooth = await im.blur(8).raw().toBuffer()
  return (u, v) => {
    const dx = (u - 0.5) / 0.146,
      dy = (v - 0.283) / 0.146
    const tx = Math.round((x + (r - x) * (dx + 0.5)) * 511),
      ty = Math.round(((y + h) * 0.5 + (r - x) * dy) * 511)
    if (tx < 0 || tx >= 512 || ty < 0 || ty >= 512) return 0
    const strength =
      (1 - ramp(0.54, 1, Math.hypot(dx, dy * 1.06))) *
      ramp(0.28, 0.41, Math.hypot(Math.abs(dx) - 0.5, 1.35 * (dy + 0.09))) *
      ramp(0.38, 0.56, Math.hypot(dx, 2 * (dy - 0.85)))
    const i = (ty * 512 + tx) * 3
    const detail =
      0.25 * (texture[i] - smooth[i]) + 0.6 * (texture[i + 1] - smooth[i + 1]) + 0.15 * (texture[i + 2] - smooth[i + 2])
    return Math.max(-20, Math.min(20, detail)) * strength
  }
}

// prepare.py samples a lit cheek, not a diffuse texture. These are the median
// sRGB values at the same patch on an unmodified June turn from views.mjs.
// Apply the difference as a gain on the original albedo. Painting the camera
// RGB directly into the atlas would apply the preview lighting a second time.
const juneCheek = [191, 133, 103]

function paint(data, size, kind, colors, detail) {
  const { hair, outfit, pants, skin } = colors
  const skinGain = skin?.map((value, i) => Math.max(0.2, Math.min(1.55, value / juneCheek[i])))
  for (let k = 0; k < data.length; k += 4) {
    if (!data[k + 3]) continue
    const i = k / 4,
      u = ((i % size) + 0.5) / size,
      v = (Math.floor(i / size) + 0.5) / size,
      x = Math.abs(u - 0.5)
    const r = data[k],
      g = data[k + 1],
      b = data[k + 2]
    const y = 0.26 * r + 0.62 * g + 0.12 * b
    let color,
      mask = 0,
      reference = 0,
      amount = 0
    if (kind === 'body') {
      // June's atlas places the two front/back jean panels along the lower edges
      // and hands in the upper corners. Preserve belt, zip, cuffs and shoes.
      if (x > 0.184 && v > 0.54 && v < 0.88 && b > r && g >= r) {
        color = pants
        mask = ramp(4, 14, b - r)
        reference = 78
      } else if ((x > 0.308 && v < 0.27) || (v > 0.44 && v < 0.539 && x < 0.06)) {
        color = skin
        mask = ramp(60, 125, y) * ramp(7, 28, r - b)
      } else if (v < 0.814 && r > b && !(v < 0.267 && x > 0.194)) {
        color = outfit
        mask = ramp(3, 16, y) * (1 - ramp(68, 108, y)) * ramp(2, 12, r - b)
        reference = 39
        if (x < 0.048 && v > 0.61 && v < 0.69 && r > g * 1.23) mask = 0
      }
    } else if (kind === 'head') {
      if ((v < 0.48 && y < 114) || (v > 0.57 && u > 0.462 && y < 100)) {
        color = hair
        reference = 54
        mask = ramp(4, 22, y) * (1 - ramp(77, 114, y)) * (v < 0.48 ? ramp(0.167, 0.21, x) + ramp(0.14, 0.08, v) : 1)
      } else if (v < 0.84 && !(v > 0.585 && u < 0.077 + 0.475 * (v - 0.585))) {
        color = skin
        mask = ramp(100, 152, y) * ramp(5, 30, r - b)
        if (v < 0.5 && x < 0.154 && detail) amount = detail(u, v) * mask
      }
    } else if (kind === 'opacity') {
      color = hair
      mask = ramp(10, 32, y)
      reference = 53
    }
    const w = color ? Math.min(1, mask) * 0.91 : 0
    if (w === 0 && amount === 0) continue
    if (color === skin && skinGain) {
      // Use the same correction across the neck seam, hands and head.
      for (let c = 0; c < 3; c++) data[k + c] = clamp(data[k + c] * (1 + w * (skinGain[c] - 1)) + amount)
      continue
    }
    for (let c = 0; c < 3; c++) {
      // Preserve weave and strand detail, avoiding flat colour overlays.
      const shaded = color ? color[c] * Math.pow(y / reference, 0.79) + 0.17 * (data[k + c] - y) : 0
      data[k + c] = clamp((1 - w) * data[k + c] + w * shaded + amount)
    }
  }
}

export async function paintAtlas(source, profile, detail) {
  const colors = Object.fromEntries(Object.entries(profile.palette).map(([k, c]) => [k, rgb(c)]))
  return Promise.all(
    source.json.images.map(async (im) => {
      const raw = sharp(source.views[im.bufferView])
      const layer = /^f007_(body|head|opacity)_color$/.exec(im.name)
      if (!layer) return raw
      const { data, info } = await raw.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      if (info.width !== info.height || info.channels !== 4) throw Error('Unexpected June atlas layout')
      paint(data, info.width, layer[1], colors, detail)
      return sharp(data, { raw: info })
    })
  )
}

export async function atlasBytes(tiles, images, { portable, low }) {
  return Promise.all(
    images.map(async ({ name }, i) => {
      const cap = low ? 512 : name.endsWith('normal') ? 1024 : 2048
      const texture = tiles[i].clone().resize({ width: cap, withoutEnlargement: true })
      const png = name.endsWith('mask') || (portable && (name.includes('opacity') || name.endsWith('normal')))
      const mimeType = png ? 'image/png' : portable ? 'image/jpeg' : 'image/webp'
      const bytes = await (
        png
          ? texture.png()
          : portable
            ? texture.jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
            : texture.webp({ quality: low ? 80 : 92, alphaQuality: 96 })
      ).toBuffer()
      return { name, mimeType, bytes }
    })
  )
}
