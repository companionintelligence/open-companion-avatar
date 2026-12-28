import { CanvasTexture, MathUtils } from 'three'

// The face occupies a sideways island of the 2K MakeHuman atlas. Keep texture
// detail in UV space so it follows deformation, including animated eyelids.
const left = 1480,
  top = 840,
  width = 524,
  height = 436
const { smoothstep: smooth, clamp } = MathUtils
const bell = (v: number) => Math.exp(-v * v)
const size = width * height

// Seed an irregular distribution of pores. Use the same relief for highlights
// and albedo. Independent noise in the two maps looks like crawling dust.
function surface() {
  let seed = 73889
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pores = new Float32Array(size)
  const pigment = new Float32Array(size)
  const warm = new Float32Array(size)
  const roughness = new Uint8ClampedArray(size)
  const relief = new Float32Array(size)
  for (let i = 0; i < 44000; i++) {
    const x = 2 + Math.floor(random() * (width - 4))
    const y = 2 + Math.floor(random() * (height - 4))
    const j = y * width + x
    const r = random() ** 2
    const spread = 0.05 + 0.27 * r
    const depth = 0.36 + 0.62 * r
    pores[j] -= depth
    for (const k of [-1, 1, width, -width]) {
      pores[j + k] -= spread * depth
      pores[j + 2 * k] += 0.055 * depth
    }
  }
  for (let row = 0, i = 0; row < height; row++)
    for (let col = 0; col < width; col++, i++) {
      const u = col + left - 1510 + 0.5
      const v = Math.abs(row + top - 1058)
      const fade =
        smooth(col, 0, 32) * (1 - smooth(((u - 213) / 274) ** 2 + (v / 210) ** 2, 0.69, 1))
      const grain = random() + random() + random() - 1.5
      const cheek = bell((u - 258) / 39) * bell((v - 79) / 55)
      const nose = bell((u - 250) / 53) * bell(v / 26)
      const forehead = bell((u - 120) / 58) * bell(v / 92)
      const chin = bell((u - 414) / 27) * bell(v / 49)
      const orbit = bell((u - 200) / 25) * bell((v - 70) / 39)
      const corner = bell((u - 351) / 8) * bell((v - 36) / 8)
      const crease = bell((u - 189 - 0.014 * (v - 70) ** 2) / 2.1) * bell((v - 70) / 29)
      const ridge = bell((u - 185 - 0.014 * (v - 70) ** 2) / 3) * bell((v - 70) / 30)
      const lip = 1 - smooth(((u - 351) / 33) ** 2 + (v / 47) ** 2, 0.72, 1)
      const grooves =
        lip * Math.sin(1.41 * v + 0.17 * u + 0.92 * Math.sin(0.69 * v + 0.11 * u) + 0.4 * grain)
      const pore =
        (pores[i] + 0.27) * (0.48 + 0.54 * cheek + 0.78 * nose + 0.39 * forehead) * (1 - 0.8 * lip)
      const t = fade * (0.42 * pore + 0.15 * grain - 0.68 * crease + 0.32 * ridge + 0.22 * grooves)
      relief[i] = t
      pigment[i] =
        fade *
        (0.048 * pore +
          0.016 * grain -
          0.14 * crease +
          0.044 * ridge -
          0.14 * corner +
          0.028 * grooves)
      warm[i] = fade * (0.037 * cheek + 0.04 * nose + 0.026 * orbit + 0.015 * lip)
      // Perceptual roughness. Preserve the dry skin around the eye and make
      // the nasal ridge and lower lip noticeably more reflective.
      const wet = lip * (0.188 + 0.089 * bell((u - 372) / 6))
      const seam = bell((u - 351) / 8) * bell(v / 39)
      const oil = 0.13 * nose + 0.075 * forehead + 0.06 * chin + 0.048 * cheek
      roughness[i] =
        255 *
        clamp(
          0.62 +
            fade *
              (0.03 * grain -
                0.065 * pore +
                0.061 * orbit +
                0.37 * seam +
                0.265 * corner -
                wet -
                oil),
          0.33,
          0.88,
        )
    }
  return { pigment, warm, roughness, relief }
}
let cache: ReturnType<typeof surface> | undefined
export function skinField() {
  return (cache ??= surface())
}

// Estimate low-amplitude relief from local, achromatic contrast only. The
// three-pixel band rejects broad shadows. Drop edges of the measured region,
// colour transitions (e.g. lipstick) and very dark or clipped image areas.
// This is a bump cue, not depth recovered by photometric stereo.
export function portraitRelief(pixels: Uint8ClampedArray) {
  const result = skinField().relief.slice()
  const dirs = [
    -3,
    3,
    -3 * width,
    3 * width,
    -2 * width - 2,
    2 * width + 2,
    2 * width - 2,
    -2 * width + 2,
  ]
  for (let y = 3; y < height - 3; y++)
    for (let x = 3; x < width - 3; x++) {
      const i = y * width + x,
        k = 4 * i
      let confidence = pixels[k + 3] / 255
      if (!confidence) continue
      let r = 0,
        g = 0,
        b = 0
      for (const d of dirs) {
        const p = k + 4 * d
        confidence = Math.min(confidence, pixels[p + 3] / 255)
        r += pixels[p]
        g += pixels[p + 1]
        b += pixels[p + 2]
      }
      const dr = (pixels[k] - r / 8) / (48 + pixels[k])
      const dg = (pixels[k + 1] - g / 8) / (48 + pixels[k + 1])
      const db = (pixels[k + 2] - b / 8) / (48 + pixels[k + 2])
      const value = (dr + 2 * dg + db) / 4
      const chroma = Math.max(dr, dg, db) - Math.min(dr, dg, db)
      const variation =
        confidence * (1 - smooth(chroma, 0.026, 0.11)) * (1 - smooth(Math.abs(value), 0.105, 0.22))
      result[i] = result[i] * (1 - 0.32 * confidence) + variation * clamp(value * 1.24, -0.12, 0.12)
    }
  return result
}
export function refineSkin(
  ctx: CanvasRenderingContext2D,
  normal: boolean,
  photo?: Uint8ClampedArray,
) {
  const patch = ctx.getImageData(left, top, width, height)
  const p = patch.data
  const { pigment, warm } = skinField()
  const relief = normal && photo ? portraitRelief(photo) : skinField().relief
  for (let i = width; i < size - width; i++) {
    const k = i * 4
    if (normal) {
      const x = (p[k] - 128) / 127 + (relief[i - 1] - relief[i + 1]) * 0.41
      const y = (p[k + 1] - 128) / 127 + (relief[i + width] - relief[i - width]) * 0.41
      const z = Math.max(0.65, (p[k + 2] - 128) / 127)
      const scale = 127 / Math.hypot(x, y, z)
      p[k] = 128 + scale * x
      p[k + 1] = 128 + scale * y
      p[k + 2] = 128 + scale * z
    } else {
      const value = 1 + pigment[i] * (photo ? 1 - (0.58 * photo[k + 3]) / 255 : 1)
      p[k] *= value + warm[i] * 0.41
      p[k + 1] *= value - warm[i] * 0.5
      p[k + 2] *= value - warm[i]
    }
  }
  ctx.putImageData(patch, left, top)
}

let atlas: HTMLCanvasElement | undefined
export function skinRoughness() {
  if (typeof document === 'undefined') return null
  if (!atlas) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1024
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'rgb(255,158,0)'
    ctx.fillRect(0, 0, 1024, 1024)
    const { roughness } = skinField()
    const patch = ctx.createImageData(width / 2, height / 2)
    for (let y = 0, i = 0; y < height; y += 2)
      for (let x = 0; x < width; x += 2) {
        const j = y * width + x
        const r =
          (roughness[j] + roughness[j + 1] + roughness[j + width] + roughness[j + width + 1]) / 4
        patch.data[i++] = 255
        patch.data[i++] = r
        patch.data[i++] = 0
        patch.data[i++] = 255
      }
    ctx.putImageData(patch, left / 2, top / 2)
    atlas = canvas
  }
  const texture = new CanvasTexture(atlas)
  texture.anisotropy = 4
  return texture
}
