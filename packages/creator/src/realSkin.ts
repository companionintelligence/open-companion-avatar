import { type BufferGeometry, CanvasTexture, MathUtils } from 'three'

// The face occupies a sideways island of the 2K MakeHuman atlas. Keep texture
// detail in UV space so it follows deformation, including animated eyelids.
const left = 1480,
  top = 840,
  width = 524,
  height = 436
const { smoothstep: smooth, clamp } = MathUtils
const bell = (v: number) => Math.exp(-v * v)
const size = width * height

// Blended pigment fields at different scales avoid imprinting a periodic
// pattern on the two cheeks. Use the original UV chart across morphs.
function field(step: number, random: () => number) {
  const stride = Math.ceil(width / step) + 1
  const grid = Float32Array.from(
    { length: stride * (Math.ceil(height / step) + 1) },
    () => random() * 2 - 1,
  )
  return (x: number, y: number) => {
    const col = Math.floor(x / step),
      row = Math.floor(y / step)
    const u = smooth(x / step - col, 0, 1),
      v = smooth(y / step - row, 0, 1)
    const j = col + row * stride
    const a = grid[j] * (1 - u) + grid[j + 1] * u
    const b = grid[j + stride] * (1 - u) + grid[j + stride + 1] * u
    return a * (1 - v) + b * v
  }
}

// Resting folds are stored with the skin, independently of the geometry
// channels that deepen them in motion. Evaluate on the actual HM08 chart.
// A broad shoulder on both sides preserves a rounded profile in raking light.
const fold = (d: number) => 0.33 * bell(d * 0.5) - bell(d)
function restingFolds(u: number, v: number, fine: number, mottling: number, flush: number) {
  const wobble = 0.33 * fine + 0.7 * mottling + 1.16 * flush
  let h = 0
  if (u < 172) {
    const arch = u + 0.0026 * (v - 39) ** 2 + wobble
    const forehead =
      0.48 * fold((arch - 112) / 1.35) +
      0.37 * fold((arch - 94 - 0.04 * v) / 1.21) +
      0.23 * fold((arch - 82) / 1.09)
    h += forehead * (1 - smooth(v, 43, 108))
    h += fold((v - 10 + 0.012 * (u - 146) ** 2 + wobble) / 1.8) * bell((u - 149) / 15) * 0.49
  }
  if (u > 161 && u < 274) {
    const x = v - 94
    if (x > 0) {
      const y = u - 205 + wobble
      const fan =
        0.47 * fold((y - 0.38 * x) / 1.16) +
        0.35 * fold((y + 0.09 * x - 1) / 1.04) +
        0.31 * fold((y - 0.79 * x) / 1.36)
      h += fan * smooth(x, 2, 13) * (1 - smooth(x, 20, 44))
    }
    const trough = u + 0.009 * (v - 64) ** 2 + wobble
    h +=
      (0.43 * fold((trough - 231) / 2.1) + 0.24 * fold((trough - 224) / 1.25)) * bell((v - 68) / 32)
  }
  if (u > 274 && u < 400) {
    const cheek = v - 55 + 0.0049 * (u - 355) ** 2 + wobble
    h +=
      (0.64 * fold(cheek / 2.9) + 0.18 * fold((cheek - 6) / 1.52)) *
      smooth(u, 275, 306) *
      (1 - smooth(u, 343, 400))
  }
  return h * (0.89 + 0.31 * mottling + 0.2 * flush)
}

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
  const folds = new Float32Array(size)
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
  const small = field(3, random),
    middle = field(9, random),
    broad = field(24, random)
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
      const fine = small(col, row),
        mottling = middle(col, row),
        flush = broad(col, row)
      const tint = 0.32 * fine + 0.51 * mottling + 0.58 * flush
      folds[i] = fade * restingFolds(u, v, fine, mottling, flush)
      const grooves =
        lip *
        Math.sin(
          1.41 * row +
            1.37 * mottling +
            0.17 * u +
            0.92 * Math.sin(0.69 * v + 0.11 * u) +
            0.69 * fine +
            0.32 * grain,
        )
      const tear = bell((u - 216 + 0.006 * (v - 70) ** 2) / 3.2) * bell((v - 70) / 34)
      const underEye = bell((u - 229 + 0.006 * (v - 70) ** 2) / 13) * bell((v - 70) / 32)
      const dry = (1 - lip) * (1 - 0.7 * orbit)
      // Soft transitions along the philtrum and lip margin. These cues
      // should stay on the UV island when rounding the mouth for speech.
      const philtrum = bell((u - 309) / 12) * (0.24 * bell((v - 8) / 3.7) - 0.29 * bell(v / 6))
      const chinFold = bell((u - 393 + 0.008 * v * v + mottling) / 4.5) * bell(v / 24)
      const lid = bell((u - 197 - 0.013 * (v - 71) ** 2) / 1.62) * bell((v - 70) / 24)

      const pore =
        (pores[i] + 0.27) * (0.48 + 0.54 * cheek + 0.78 * nose + 0.39 * forehead) * (1 - 0.8 * lip)
      const t =
        fade *
        (dry * (0.385 * pore + 0.105 * grain + 0.04 * fine) -
          0.67 * crease +
          0.32 * ridge +
          0.216 * grooves +
          philtrum -
          0.18 * chinFold -
          0.16 * lid)
      relief[i] = t
      pigment[i] =
        fade *
        (dry * (0.039 * pore + 0.013 * grain + 0.018 * fine + 0.024 * tint) -
          0.056 * underEye -
          0.036 * tear -
          0.14 * crease +
          0.044 * ridge -
          0.14 * corner +
          0.033 * grooves +
          0.216 * philtrum -
          0.067 * chinFold -
          0.179 * lid)
      warm[i] =
        fade *
        (0.053 * cheek +
          0.051 * nose +
          0.026 * orbit +
          0.068 * tear +
          0.024 * lip +
          dry * tint * (0.018 + cheek * 0.012))
      // Perceptual roughness. Preserve the dry skin around the eye and make
      // the nasal ridge and lower lip noticeably more reflective.
      const wet = lip * (0.17 + 0.097 * bell((u - 372) / 6)) + 0.22 * tear
      const seam = bell((u - 351) / 8) * bell(v / 39)
      const oil = 0.158 * nose + 0.118 * forehead + 0.071 * chin + 0.083 * cheek
      roughness[i] =
        255 *
        clamp(
          0.62 +
            fade *
              (0.025 * grain +
                0.041 * tint -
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
  return { pigment, warm, roughness, relief, folds }
}
let cache: ReturnType<typeof surface> | undefined
export function skinField() {
  return (cache ??= surface())
}

// Estimate low-amplitude relief from local, achromatic contrast only. The
// three-pixel band rejects broad shadows. Drop edges of the measured region,
// colour transitions (e.g. lipstick) and very dark or clipped image areas.
// This is a bump cue, not depth recovered by photometric stereo.
export function portraitSurface(pixels: Uint8ClampedArray) {
  const relief = skinField().relief.slice()
  const roughness = skinField().roughness.slice()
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
      const light = (pixels[k] + 2 * pixels[k + 1] + pixels[k + 2]) / 4
      const variation =
        confidence *
        smooth(light, 10, 30) *
        (1 - smooth(light, 219, 248)) *
        (1 - smooth(chroma, 0.026, 0.11)) *
        (1 - smooth(Math.abs(value), 0.105, 0.22))
      const detail = variation * clamp(value * 1.34, -0.12, 0.12)
      relief[i] = relief[i] * (1 - 0.32 * confidence) + detail
      // Treat small recesses as slightly more matte. Limit this visual
      // approximation to ±5 percentage points even with harsh illumination.
      roughness[i] -= detail * 104
    }
  return { pixels, relief, roughness }
}
export function portraitRelief(pixels: Uint8ClampedArray) {
  return portraitSurface(pixels).relief
}
// A sparse second pigment layer across the bridge and upper cheeks. Keep
// the pattern anchored when the head moves or is sculpted. The seed is a
// built-in skin source index, never a hash of a personal photo or recipe.
function melanin(source: number) {
  let seed = (source + 1) * 28411
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const marks = new Float32Array(size)
  for (let i = 0; i < 590; i++) {
    const v = (random() * 2 - 1) * 149
    const u = 248 + (random() + random() - 1) * 68 + 6 * Math.cos(v * 0.079)
    const strength =
      (0.021 + 0.128 * random() ** 2) *
      (1 - smooth(Math.abs(v), 94, 147)) *
      smooth(u, 217, 235) *
      (1 - smooth(u, 271, 312))
    if (!strength) continue
    const x = u + 1510 - left,
      y = v + 1058 - top
    const rx = 0.7 + random() ** 2 * 1.82,
      ry = rx * (0.73 + random() * 0.63)
    for (let j = Math.floor(y - 3 * ry); j <= y + 3 * ry; j++) {
      for (let k = Math.floor(x - 3 * rx); k <= x + 3 * rx; k++) {
        const a = j * width + k
        marks[a] = Math.max(marks[a], strength * bell((j - y) / ry) * bell((k - x) / rx))
      }
    }
  }
  return marks
}

export function refineSkin(
  ctx: CanvasRenderingContext2D,
  normal: boolean,
  photo?: ReturnType<typeof portraitSurface>,
  age = 0,
  source = 0,
) {
  const patch = ctx.getImageData(left, top, width, height)
  const p = patch.data
  const { pigment, warm, folds } = skinField()
  const strength = smooth(age, 4, 96)
  const spots = normal ? null : melanin(source)
  const relief = photo?.relief ?? skinField().relief
  for (let i = width; i < size - width; i++) {
    const k = i * 4
    const captured = photo ? photo.pixels[k + 3] / 255 : 0
    // Never write an individual's age or captured texture back into the
    // shared chart. Trust the photo over synthetic lines in covered areas.
    const line = strength * (1 - 0.82 * captured)
    if (normal) {
      // The template normal map also encodes the donor's facial marks.
      // Suppress them under observed skin and keep them in uncovered areas.
      const base = (1 - 0.76 * captured) / 127
      const x =
        (p[k] - 128) * base +
        (relief[i - 1] - relief[i + 1]) * 0.39 +
        (folds[i - 1] - folds[i + 1]) * line * 0.78
      const y =
        (p[k + 1] - 128) * base +
        (relief[i + width] - relief[i - width]) * 0.39 +
        (folds[i + width] - folds[i - width]) * line * 0.78
      const z = Math.max(0.65, (p[k + 2] - 128) / 127)
      const scale = 127 / Math.hypot(x, y, z)
      p[k] = 128 + scale * x
      p[k + 1] = 128 + scale * y
      p[k + 2] = 128 + scale * z
    } else {
      const value = 1 + pigment[i] * (1 - 0.65 * captured) + 0.32 * line * folds[i]
      const flush = warm[i] * (1 - 0.55 * captured)
      const spot = spots![i] * (1 - captured) * (0.84 + 0.36 * strength)
      p[k] *= value + flush * 0.47 - spot * 0.72
      p[k + 1] *= value - flush * 0.5 - spot
      p[k + 2] *= value - flush - spot * 1.13
    }
  }
  ctx.putImageData(patch, left, top)
}

let atlas: HTMLCanvasElement | undefined
export function skinRoughness(personal?: Uint8ClampedArray) {
  if (typeof document === 'undefined') return null
  // Only the generic chart is shared. Captured roughness belongs to one
  // avatar and is released with the rest of its maps.
  let image = personal ? undefined : atlas
  if (!image) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1024
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'rgb(255,158,0)'
    ctx.fillRect(0, 0, 1024, 1024)
    const roughness = personal ?? skinField().roughness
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
    image = canvas
    if (!personal) atlas = canvas
  }
  const texture = new CanvasTexture(image)
  texture.anisotropy = 4
  return texture
}

// A narrow groove and a pair of softer ridges, parameterized in millimetres.
// Fold the actual surface before computing animated normals and attaching
// brows and lashes, so standard morph-target playback carries the detail.
export function expressionRelief(geometry: BufferGeometry, points: Float32Array, age: number) {
  const { position, normal } = geometry.attributes
  const targets = new Map(geometry.morphAttributes.position!.map((t) => [t.name, t]))
  const strength = 0.00055 + 0.00083 * smooth(age, 0, 100)
  for (const [side, eye] of [
    ['Left', 6805],
    ['Right', 21],
  ] as const) {
    // Register each half of the face against its outer canthus and mouth
    // corner after fitting. A skewed smile need not move the other cheek.
    const sign = side === 'Left' ? 1 : -1
    const scale = clamp(Math.abs(points[3 * eye]) / 0.046, 0.8, 1.25)
    const lip = sign * points[3 * 3732] > 0 ? 3732 : 10400
    for (let i = 0; i < position.count; i++) {
      // A single central brow channel spans both sides. Visit the midline once.
      if ((position.getX(i) >= 0) !== (sign > 0)) continue
      const x = position.getX(i) * sign
      const y = position.getY(i)
      if (position.getZ(i) < points[3 * eye + 2] - 0.014 || normal.getZ(i) < 0.08) continue
      const u = (x * 1000) / scale,
        v = ((y - points[3 * eye + 1]) * 1000) / scale
      if (v < -86 || v > 58) continue
      function move(name: string, amount: number) {
        if (Math.abs(amount) < 0.001) return
        const t = targets.get(name)
        if (t)
          for (let k = 0; k < 3; k++)
            t.setComponent(
              i,
              k,
              t.getComponent(i, k) + strength * amount * normal.getComponent(i, k),
            )
      }
      if (v > 17) {
        const h = v + 0.005 * (u - 14) ** 2 + 0.44 * Math.sin(u * 0.22)
        const forehead =
          (fold((h - 32) / 2.6) + 0.64 * fold((h - 42) / 2.9)) *
          smooth(v, 17, 30) *
          (1 - smooth(u, 27, 48))
        const outer = smooth(u, 7, 34)
        move('browInnerUp', forehead * (1 - outer))
        move('browOuterUp' + side, forehead * outer)
      }
      if (v > 1 && v < 34 && u < 22) {
        const frown =
          fold((u - 5 - 0.01 * (v - 9) ** 2) / 2.3) * smooth(u, 0, 3) * bell((v - 17) / 11)
        move('browDown' + side, frown)
      }
      const d = ((x - Math.abs(points[3 * eye])) * 1000) / scale
      if (d > 1 && Math.abs(v) < 20) {
        const fan =
          (fold((v + 0.42 * d + 1) / 1.75) + 0.62 * fold((v - 0.18 * d) / 1.6)) *
          smooth(d, 1, 7) *
          (1 - smooth(d, 11, 20))
        move('eyeSquint' + side, 0.67 * fan)
        move('cheekSquint' + side, 0.32 * fan)
      }
      const h = ((y - points[3 * lip + 1]) * 1000) / scale
      if (h > -10 && h < 35) {
        const dx = ((x - Math.abs(points[3 * lip])) * 1000) / scale
        const smile =
          fold((dx - 7 + 0.016 * (h + 3) ** 2) / 2.55) *
          smooth(h, -10, 3) *
          (1 - smooth(h, 17, 35)) *
          smooth(u, 9, 17)
        move('mouthSmile' + side, 0.95 * smile)
        move('noseSneer' + side, 0.44 * smile)
      }
    }
  }
}
