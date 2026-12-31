import { Color } from 'three'
import { Fabric, type Profile } from './tailor'

// The paired antlers belong to the skull. The independently weighted ears
// can flick toward a sound without bending the branches.
export function antler(face: Fabric, head: number, s: number, mane: Color, cream: Color) {
  const tip = mane.clone().lerp(cream, 0.55)
  const tine = (keys: [y: number, x: number, z: number, radius: number][]) => {
    const rows: Profile[] = keys.map(([y, x, z, w], i) => [
      y,
      w,
      w * 0.96,
      z,
      s * x,
      i === keys.length - 1 ? tip : i === keys.length - 2 ? mane.clone().lerp(tip, 0.6) : mane
    ])
    face.loft(mane, head, rows, { count: 14 })
  }
  tine([
    [0.179, 0.119, -0.024, 0.046],
    [0.253, 0.141, -0.056, 0.043],
    [0.295, 0.164, -0.07, 0.039],
    [0.335, 0.216, -0.091, 0.044],
    [0.395, 0.318, -0.119, 0.049],
    [0.441, 0.371, -0.143, 0.034],
    [0.493, 0.396, -0.175, 0.022],
    [0.545, 0.405, -0.195, 0.013],
    [0.56, 0.405, -0.194, 0.002]
  ])
  tine([
    [0.27, 0.155, -0.063, 0.029],
    [0.333, 0.139, -0.033, 0.028],
    [0.38, 0.105, 0.006, 0.018],
    [0.439, 0.102, 0.031, 0.009],
    [0.46, 0.105, 0.034, 0.002]
  ])
  tine([
    [0.347, 0.244, -0.11, 0.041],
    [0.408, 0.281, -0.1, 0.033],
    [0.45, 0.286, -0.091, 0.026],
    [0.506, 0.275, -0.06, 0.021],
    [0.568, 0.241, -0.021, 0.013],
    [0.611, 0.223, -0.003, 0.008],
    [0.617, 0.223, -0.003, 0.001]
  ])
  tine([
    [0.419, 0.343, -0.137, 0.029],
    [0.451, 0.402, -0.134, 0.027],
    [0.478, 0.45, -0.124, 0.018],
    [0.515, 0.481, -0.099, 0.01],
    [0.537, 0.488, -0.082, 0.002]
  ])
  face.ellipsoid(mane, head, [s * 0.138, 0.237, -0.052], [0.055, 0.034, 0.052], 16)
}

export function horns(face: Fabric, head: number, s: number, base: Color, gold: Color, cream: Color) {
  const dark = gold.clone().lerp(base, 0.42)
  const profile: Profile[] = []
  for (let i = 0; i <= 30; i++) {
    const t = i / 30
    const ring = i % 6 === 0
    const radius = (0.003 + 0.067 * (1 - t) ** 0.76) * (ring ? 1.09 : 1)
    const tint = ring && i < 26 ? dark : gold.clone().lerp(cream, t * t)
    profile.push([
      0.145 + 0.331 * t,
      radius,
      radius * 1.25,
      -0.06 - 0.254 * t ** 1.46,
      s * (0.142 + 0.088 * Math.sin(t * 2.09)),
      tint
    ])
  }
  face.loft(gold, head, profile, { count: 20 })
  for (let i = 0; i < 2; i++) {
    const y = 0.008 - 0.072 * i
    face.loft(
      base,
      head,
      [
        [0, 0.044, 0.031],
        [0.04, 0.052, 0.033],
        [0.135, 0.031, 0.018],
        [0.18, 0.003, 0.004]
      ],
      {
        origin: [s * 0.212, y, 0.064],
        along: [s, -0.415 * i, -0.76],
        count: 14
      }
    )
  }
}

export function leafEar(
  face: Fabric,
  ear: number,
  s: number,
  length: number,
  outer: Color,
  inner: Color,
  fin: boolean
) {
  const shape = (n: number, w: number, d: number, z: number): Profile => [length * n, w, d, z]
  const axis: [number, number, number] = [s, fin ? 0.24 : 0.4, fin ? -0.55 : -0.044]
  const base: [number, number, number] = [0.183 * s, 0.11, -0.035]
  face.loft(
    outer,
    ear,
    [
      shape(0, 0.042, 0.034, 0),
      shape(0.06, 0.064, 0.041, 0),
      shape(0.128, 0.083, 0.05, 0),
      shape(0.183, 0.072, 0.046, 0),
      shape(0.23, 0.048, 0.026, 0),
      shape(0.269, 0.012, 0.01, 0),
      shape(0.273, 0.003, 0.004, 0)
    ],
    { origin: base, along: axis, count: 18 }
  )
  face.loft(
    inner,
    ear,
    [
      shape(0.037, 0.024, 0.012, 0.033),
      shape(0.112, 0.061, 0.017, 0.038),
      shape(0.172, 0.052, 0.015, 0.04),
      shape(0.206, 0.031, 0.011, 0.035),
      shape(0.245, 0.004, 0.006, 0.023)
    ],
    { origin: base, along: axis, count: 18 }
  )
}

export function tabbyMask(face: Fabric, h: number, s: number, cream: Color, mane: Color, ink: Color) {
  // A short muzzle and cheek tufts keep the whisker roots close to the eyes.
  face.ellipsoid(cream, h, [s * 0.101, -0.087, 0.174], [0.129, 0.109, 0.088], 22)
  face.ellipsoid(cream, h, [s * 0.051, -0.087, 0.239], [0.079, 0.061, 0.064], 22)
  for (let i = -1; i <= 1; i++) {
    const whisker = ink.clone().lerp(cream, 0.22)
    const length = 0.284 - i * i * 0.029
    face.loft(
      whisker,
      h,
      [
        [0, 0.005],
        [length * 0.4, 0.0039],
        [length * 0.76, 0.0028],
        [length, 0.00048]
      ],
      {
        origin: [s * 0.087, -0.099 + i * 0.013, 0.288],
        along: [s, 0.211 * i, -0.37],
        count: 8
      }
    )
    face.ellipsoid(mane, h, [s * (0.142 + 0.033 * i), -0.075 + 0.013 * i, 0.256 - 0.013 * i], [0.008, 0.006, 0.007])
  }
}
