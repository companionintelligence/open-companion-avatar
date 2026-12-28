import { MathUtils } from 'three'

// The face map already uses a common skin reference. Estimate only the
// broad lighting field in that space. Blur luminance and confidence
// separately to prevent empty eyes or a cropped border bleeding into skin.
export function balanceLighting(pixels: Uint8ClampedArray, width: number, height: number) {
  const step = 8,
    w = Math.ceil(width / step),
    h = Math.ceil(height / step)
  const luminance = new Float32Array(w * h)
  const weight = new Float32Array(w * h)
  for (let i = 0; i < width * height; i++) {
    const p = i * 4
    const alpha = pixels[p + 3] / 255
    if (!alpha) continue
    const j = Math.floor(i / (width * step)) * w + Math.floor((i % width) / step)
    const value = 0.3 * pixels[p] + 0.59 * pixels[p + 1] + 0.11 * pixels[p + 2]
    weight[j] += alpha
    luminance[j] += value * alpha
  }
  const blur = (input: Float32Array) => {
    const temp = new Float32Array(input.length)
    for (let i = 0; i < input.length; i++) {
      const x = i % w
      for (let d = Math.max(-9, -x); d <= Math.min(9, w - 1 - x); d++) temp[i] += input[i + d] * (10 - Math.abs(d))
    }
    const result = new Float32Array(input.length)
    for (let i = 0; i < input.length; i++) {
      const y = Math.floor(i / w)
      for (let d = Math.max(-9, -y); d <= Math.min(9, h - 1 - y); d++) result[i] += temp[i + d * w] * (10 - Math.abs(d))
    }
    return result
  }
  const light = blur(luminance),
    confidence = blur(weight)
  const gain = light.map((v, i) =>
    confidence[i] ? MathUtils.clamp((141 / (v / confidence[i] + 1)) ** 0.46, 0.86, 1.29) : 1
  )
  for (let i = 0; i < width * height; i++) {
    const p = i * 4
    if (!pixels[p + 3]) continue
    const u = MathUtils.clamp(((i % width) + 0.5) / step - 0.5, 0, w - 1),
      v = MathUtils.clamp((Math.floor(i / width) + 0.5) / step - 0.5, 0, h - 1)
    const at = (y: number) => MathUtils.lerp(gain[y * w + Math.floor(u)], gain[y * w + Math.ceil(u)], u % 1)
    const factor = MathUtils.lerp(at(Math.floor(v)), at(Math.ceil(v)), v % 1)
    for (let c = 0; c < 3; c++) pixels[p + c] *= factor
  }
}
