import { MathUtils } from 'three'
import type { FaceFit } from './humanFaceFit'

export type Shift = [number, number, number]
type Motion = Record<string, Shift>
const ramp = MathUtils.smoothstep
const fall = (d: number, from: number, to: number) => 1 - ramp(Math.abs(d), from, to)
const bell = (u: number, v: number) => Math.exp(-(u * u + v * v))

// Shape coefficients in interocular units. The lip opening and the movement
// of the lower jaw are separate to allow consonants with a lowered jaw.
const speech: Record<string, Shift> = {
  viseme_PP: [0.92, -0.032, 0.018],
  viseme_FF: [0.98, 0.068, 0.001],
  viseme_TH: [0.93, 0.11, 0.024],
  viseme_DD: [1.02, 0.095, 0],
  viseme_kk: [0.99, 0.145, 0.005],
  viseme_CH: [0.79, 0.105, 0.042],
  viseme_SS: [1.1, 0.042, 0.005],
  viseme_nn: [1, 0.054, 0],
  viseme_RR: [0.83, 0.106, 0.053],
  viseme_aa: [1.04, 0.275, 0],
  viseme_E: [1.15, 0.14, 0],
  viseme_I: [1.17, 0.065, 0],
  viseme_O: [0.68, 0.3, 0.064],
  viseme_U: [0.53, 0.14, 0.09]
}

export function displace(fit: FaceFit, x: number, y: number, lower: boolean) {
  const { eyes, scale, mouth, lipRadius, lipY } = fit
  const d: Motion = {}
  const cx = (x - eyes.x) / scale,
    cy = (y - eyes.y) / scale
  const gap = y - lipY(x)
  const u = (x - mouth.x) / lipRadius,
    v = gap / scale
  const rim = fall(u, 0.58, 1.7) * fall(v, 0.078, 0.32)
  const cut = Math.pow(Math.max(0, 1 - u * u), 0.78)
  // Both sides share the same displacement at the commissures. A finite
  // split across the centre line separates the two lips when the jaw opens.
  const aperture = cut * fall(v, 0.05, 0.29)
  const bottom = ramp(-v, 0, 0.145) * fall(u, 0.39, 2.55) * fall(v, 0.3, 0.96)
  const chin = bottom * 0.69 + (lower ? 0.31 * aperture : 0)
  const press = rim * (lower ? -1 : 1) * ramp(Math.abs(v), 0, 0.046)
  function vowel(width: number, opening: number, forward: number): Shift {
    const shift = (width - 1) * u * (lipRadius / scale) * rim
    const up =
      opening > 0
        ? (lower ? -0.89 : 0.11) * aperture * opening - bottom * (1 - aperture) * opening * 0.65
        : press * opening * 0.64
    return [shift, up, forward * rim - Math.max(0, opening) * bottom * 0.13]
  }
  for (const [key, params] of Object.entries(speech)) d[key] = vowel(...params)
  d.jawOpen = vowel(0.965, 0.365, 0)
  d.jawLeft = [0.11 * chin, 0, 0]
  d.jawRight = [-0.11 * chin, 0, 0]
  d.jawForward = [0, 0, 0.09 * chin]
  d.mouthLeft = [0.121 * rim, 0, 0]
  d.mouthRight = [-0.121 * rim, 0, 0]
  d.mouthClose = vowel(1, -0.054, -0.009)
  d.mouthFunnel = vowel(0.72, 0.184, 0.087)
  d.mouthPucker = vowel(0.51, 0.052, 0.112)
  d.tongueOut = vowel(0.95, 0.198, 0.01)
  const upperLip = lower ? 0 : aperture,
    lowerLip = lower ? aperture : 0
  d.mouthShrugUpper = [0, 0.082 * upperLip, 0.037 * upperLip]
  d.mouthShrugLower = [0, -0.026 * lowerLip + 0.064 * rim, 0.038 * lowerLip]
  d.mouthRollUpper = [0, -0.043 * upperLip * ramp(v, 0, 0.059), -0.045 * upperLip]
  d.mouthRollLower = [0, 0.04 * lowerLip * ramp(-v, 0, 0.06), -0.045 * lowerLip]
  const puff = bell((Math.abs(cx) - 0.625) / 0.28, (cy + 0.65) / 0.34)
  d.cheekPuff = [0.069 * Math.sign(cx) * puff, -0.018 * puff, 0.11 * puff]
  const inner = bell(cx / 0.37, (cy - 0.25) / 0.19)
  d.browInnerUp = [0, 0.121 * inner, 0.013 * inner]
  for (const lid of fit.lids) {
    const { sign, side, h, w } = lid
    const ex = (x - lid.x) / w
    const ey = (y - lid.y - eyes.slope * (x - lid.x)) / h
    const lidWeight = fall(ex, 0.95, 1.41) * fall(ey, 1.12, 2.49)
    const shut = 0.27 - 0.23 * ex * ex
    const close = ((-MathUtils.clamp(ey + shut, -1.28, 1.53) * h) / scale) * lidWeight
    d['eyeBlink' + side] = [0, close * 0.929, -0.004 * lidWeight]
    d['eyeSquint' + side] = [0, 0.52 * close, 0.006 * lidWeight]
    d['eyeWide' + side] = [0, 0.036 * Math.tanh(ey) * lidWeight, 0.01 * lidWeight]
    const iris = fall((x - lid.irisX) / w, 0.38, 1.39) * fall((y - lid.irisY) / h, 0.56, 1.72)
    d['eyeLookIn' + side] = [-sign * 0.084 * iris, 0, 0.012 * iris]
    d['eyeLookOut' + side] = [sign * 0.084 * iris, 0, -0.012 * iris]
    d['eyeLookUp' + side] = [0, 0.039 * iris, 0.004 * iris]
    d['eyeLookDown' + side] = [0, -0.042 * iris, 0.005 * iris]
    const brow = bell(ex / 1.29, (y - lid.browY) / (scale * 0.147)) * ramp(sign * cx, 0, 0.22)
    d['browDown' + side] = [-sign * 0.021 * brow, -0.087 * brow, 0.017 * brow]
    d['browOuterUp' + side] = [0, 0.14 * brow * ramp(ex * sign, -1, 0.54), 0.005 * brow]
    const cheek = bell((cx - sign * 0.61) / 0.29, (cy + 0.32) / 0.206)
    d['cheekSquint' + side] = [0, 0.087 * cheek, 0.04 * cheek]
    const nose = bell((cx - sign * 0.17) / 0.128, (cy + 0.566) / 0.19)
    d['noseSneer' + side] = [0, 0.064 * nose, 0.026 * nose]
    const edge = bell((u - sign * 0.89) / 0.56, v / 0.197)
    const half = ramp(sign * u, -0.36, 0.36)
    d['mouthSmile' + side] = [sign * 0.083 * edge, 0.086 * edge, -0.033 * edge]
    d['mouthFrown' + side] = [0, -0.098 * edge, 0.012 * edge]
    d['mouthDimple' + side] = [sign * 0.058 * edge, 0.031 * edge, -0.056 * edge]
    d['mouthStretch' + side] = [sign * 0.142 * edge, 0, -0.036 * edge]
    d['mouthUpperUp' + side] = [0, 0.112 * upperLip * half, 0.026 * upperLip * half]
    d['mouthLowerDown' + side] = [0, -0.156 * lowerLip * half, 0.012 * lowerLip * half]
    d['mouthPress' + side] = [0, -0.026 * press * half, 0.021 * rim * half]
  }
  return d
}
