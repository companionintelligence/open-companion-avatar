import type { Recipe } from './types'

// hm08 unwraps the face sideways. In these coordinates the nasal bridge is x=0,
// the eyes sit at y=205 and the two lip boundaries turn inward at y=347 and 357.
// The makeup follows the same UVs through all shape keys, including speech.
const originX = 1510
const originY = 1058.5

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const bell = (n: number) => Math.exp(-n * n)
const pigment = (hex?: string) => hex && [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

function coverage(x: number, y: number, moustache: boolean) {
  if (moustache) {
    // Sweep away from the philtrum and down beside the mouth.
    const arch = 28 * (x / 54) ** 2
    const edge = Math.min(y - 295 - arch - 7 * bell(x / 9), 321 + arch - y, 65 - x)
    return clamp(edge / 9) * (0.28 + 0.72 * clamp(x / 7))
  }
  // Follow the chin, jaw and sideburns, leaving the lips clear.
  const cheek = 345 - 131 * (x / 175) ** 3
  const chin = 389 - 38 * (x / 52) ** 2 + 16 * bell((x - 24) / 12)
  return clamp(Math.min(y - cheek, y - chin, 497 - 0.0035 * x * x - y, 180 - x) / 30)
}

function cosmetics(ctx: CanvasRenderingContext2D, r: Recipe) {
  const lips = pigment(r.lipstick)
  const blush = pigment(r.blush)
  const shadow = pigment(r.shadow)
  const hair = r.facialHair && r.facialHair !== 'none' && pigment(r.hairColor)
  if (!lips && !blush && !shadow && !r.eyeliner && !hair) return
  const start = originX + 150
  const top = 873
  const patch = ctx.getImageData(start, top, hair ? 350 : 240, 371)
  const rgb = patch.data

  // Blend the underlying luminosity into the pigment so pores, fine creases
  // and skin variation carry through even under dark lipstick.
  const mix = (i: number, color: number[], opacity: number, light = 1) => {
    for (let c = 0; c < 3; c++) rgb[i + c] += (color[c] * light - rgb[i + c]) * opacity
  }
  const ink = [29, 19, 28]
  for (let row = 0; row < patch.height; row++) {
    const x = Math.abs(originY - top - row - 0.5)
    for (let col = 0; col < patch.width; col++) {
      const y = 150.5 + col
      const i = 4 * (row * patch.width + col)
      const lum = (rgb[i] * 0.4 + rgb[i + 1] * 0.5 + rgb[i + 2] * 0.1) / 170
      if (hair && y > 205) {
        const amount = Math.max(
          coverage(x, y, true),
          r.facialHair === 'beard' ? coverage(x, y, false) : 0,
        )
        mix(i, hair, 0.49 * amount, 0.5 + lum * 0.28)
      }
      if (blush && y > 210 && x > 30) {
        const cheek = bell((x - 102) / 49) * bell((y - 271 + (x - 102) * 0.28) / 35)
        mix(i, blush, 0.32 * cheek * clamp((x - 30) / 30), 0.45 + lum * 0.53)
      }
      if (x > 28 && x < 135 && y < 225) {
        // Fit the upper lid rim, with a short upswept extension past the canthus.
        const lid = x < 95 ? 197 + (x - 71) ** 2 * 0.014 : 205 - 0.64 * (x - 95)
        if (shadow) {
          const shade = bell((x - 79) / 31) * bell((y - 188 + 0.16 * (x - 79)) / 14)
          mix(i, shadow, 0.55 * shade * clamp((lid + 4 - y) / 6), 0.48 + lum * 0.56)
        }
        if (r.eyeliner) {
          const fade = clamp((x - 43) / 17) * clamp((111 - x) / 16)
          const width = 1.2 + 1.7 * clamp((x - 52) / 40)
          mix(i, ink, 0.97 * fade * bell((y - lid) / width))
        }
      }
      if (lips && x < 49 && y > 316) {
        const edge = x / 46
        const bow = 325 - 4 * bell((x - 13) / 9) + 26 * edge ** 2.6
        const bottom = 383 - 32 * edge ** 2.1
        const boundary = Math.min(y - bow, bottom - y, 46 - x)
        const highlight = bell((y - 374) / 5) * bell(x / 20)
        const fold = bell((y - 351) / 10)
        const light = (0.54 + lum * 0.49 + highlight * 0.12) * (1 - 0.56 * fold)
        mix(i, lips, 0.72 * clamp((boundary + 2) / 5), light)
      }
    }
  }
  ctx.putImageData(patch, start, top)
}

function whiskers(ctx: CanvasRenderingContext2D, recipe: Recipe, random: () => number) {
  const beard = recipe.facialHair === 'beard'
  const grey = clamp((recipe.age ?? 0) / 100) ** 2 * 0.55
  ctx.lineCap = 'round'
  for (let i = 0; i < (beard ? 39000 : 5100); i++) {
    const sign = random() > 0.5 ? 1 : -1
    const moustache = i < 5100
    const x = random() * (moustache ? 65 : 180)
    const y = moustache ? 295 + 72 * random() : 209 + 287 * random()
    const density = coverage(x, y, moustache)
    if (!density) continue
    const length = 1 + 6 * random()
    const dx = sign * length * (moustache ? 0.51 : (-0.43 * x) / 175) + 3.9 * (random() - 0.5)
    const dy = length * (moustache ? 0.74 : 1)
    const tone = random()
    ctx.fillStyle = tone < grey ? '#c6c0b6' : tone > 0.85 ? '#211824' : recipe.hairColor
    ctx.globalAlpha = (0.26 + random() * 0.55) * density
    const width = 0.29 + random() * 0.43
    const bend = sign * x + 0.5 * dx + random() - 0.5
    ctx.beginPath()
    ctx.moveTo(sign * x - width, y)
    ctx.quadraticCurveTo(bend - width * 0.62, y + 0.45 * dy, sign * x + dx, y + dy)
    ctx.quadraticCurveTo(bend + width * 0.62, y + 0.45 * dy, sign * x + width, y)
    ctx.fill()
  }
}

export function paintMakeup(ctx: CanvasRenderingContext2D, recipe: Recipe): void {
  cosmetics(ctx, recipe)
  if (!recipe.freckles && (!recipe.facialHair || recipe.facialHair === 'none')) return
  // Keep every follicle and freckle in place as other recipe settings change.
  let seed = 23951
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  ctx.save()
  ctx.setTransform(0, -1, 1, 0, originX, originY)
  if (recipe.freckles) {
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = '#773d22'
    for (let i = 0; i < 240; i++) {
      const x = (random() - 0.5) * 285
      const y = 255 + 11 * Math.sin(Math.abs(x) / 41) + (random() + random() - 1) * 31
      const size = 0.4 + random() ** 2 * 1.6
      ctx.globalAlpha = (0.1 + random() * 0.32) * clamp((143 - Math.abs(x)) / 32)
      ctx.beginPath()
      ctx.ellipse(x, y, size, 0.8 * size, random() * Math.PI, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
  }
  seed = 24001
  if (recipe.facialHair && recipe.facialHair !== 'none') whiskers(ctx, recipe, random)
  ctx.restore()
}
