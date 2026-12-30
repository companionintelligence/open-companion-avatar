// Measurements for the existing June (Female Adult 07) bind pose, in metres.
// Shape adjustments are bounded. A loose hair silhouette must not stretch the eyes
// or invert the jaw. Apply the same field to loose geometry, bones and expressions.
import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'

const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi))
export function ramp(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

export function readProfile(directory) {
  function read(path) {
    const info = lstatSync(path)
    if (!info.isFile() || info.size > 1024 * 1024) throw Error('Invalid or oversized turntable metadata')
    return JSON.parse(readFileSync(path, 'utf8'))
  }
  const job = read(join(directory, 'job.json'))
  if (job.format !== 'companion.turntable' || job.version !== 1 || job.consent !== true)
    throw Error('Expected a consented Companion turntable job')
  if (!lstatSync(join(directory, 'fit')).isDirectory()) throw Error('Expected a local fit directory')
  const fit = read(join(directory, 'fit', 'fit.json'))
  if (
    !Number.isFinite(job.heightMeters) ||
    job.heightMeters < 1.2 ||
    job.heightMeters > 2.3 ||
    !Number.isFinite(fit.heightM) ||
    Math.abs(fit.heightM - job.heightMeters) > 0.001
  )
    throw Error('Invalid or mismatched height')
  for (const key of [
    'heightM',
    'headWidthM',
    'headHeightM',
    'shoulderWidthM',
    'waistWidthM',
    'hipWidthM',
    'eyeDistanceRatio',
    'faceDepthRatio',
    'jawWidthRatio',
    'faceAspect'
  ]) {
    if (fit[key] != null && (!Number.isFinite(fit[key]) || fit[key] <= 0)) throw Error('Invalid measurement ' + key)
  }
  if (
    fit.tailLengthRatio != null &&
    (!Number.isFinite(fit.tailLengthRatio) || fit.tailLengthRatio < 0 || fit.tailLengthRatio > 1)
  )
    throw Error('Invalid ponytail measurement')
  const palette = {
    hair: job.hairColor ?? fit.hairColor,
    outfit: job.outfitColor ?? fit.outfitColor ?? fit.shirtColor,
    pants: fit.pantsColor,
    skin: fit.skinColor
  }
  for (const [label, c] of Object.entries(palette)) {
    if (c != null && (typeof c !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(c))) throw Error('Invalid colour for ' + label)
  }
  return { fit, palette, height: job.heightMeters }
}

// The optional GNM fit supplies a face-local displacement field, in head heights.
// Bilinear intersections use the same grid for eyelids, teeth and joints as for
// skin. Fade the outer two samples so the cheeks meet the untouched hairline.
function residual(grid) {
  if (grid == null) return
  const { rows, cols, deltas } = grid
  if (
    rows !== 9 ||
    cols !== 9 ||
    !Array.isArray(deltas) ||
    deltas.length !== 81 ||
    !deltas.every((d) => Array.isArray(d) && d.length === 3 && d.every((v) => Number.isFinite(v)))
  )
    throw Error('Invalid GNM face offsets')
  return (x, y, z) => {
    const u = ((x / 0.222 + 0.34) * 8) / 0.68,
      v = ((0.36 - (y - 1.6121) / 0.222) * 8) / 0.85
    if (u <= 0 || v <= 0 || u >= 8 || v >= 8 || z <= -0.015) return
    const left = Math.floor(u),
      top = Math.floor(v),
      a = top * 9 + left
    const du = u - left,
      dv = v - top
    const weight = ramp(0, 1.7, Math.min(u, v, 8 - u, 8 - v)) * ramp(-0.015, 0.025, z)
    return [0, 1, 2].map((i) => {
      const at = (row) => deltas[row][i] * (1 - du) + deltas[row + 1][i] * du
      return weight * clamp(0.222 * (at(a) * (1 - dv) + at(a + 9) * dv), -0.006, 0.006)
    })
  }
}

export function fitField({ height, fit }) {
  const offsets = residual(fit.faceOffsets)

  const ratio = (m, base, limit) => (m == null ? 0 : clamp(m / base - 1, -limit, limit))
  const shoulder = ratio(fit.shoulderWidthM, height * 0.235, 0.14)
  const waist = ratio(fit.waistWidthM, height * 0.18, 0.11)
  const hip = ratio(fit.hipWidthM, height * 0.193, 0.11)
  const tail = ratio(fit.tailLengthRatio, 0.34, 0.26)
  const headY = ratio(fit.headHeightM, height * 0.13, 0.12)
  const headX = ratio(fit.headWidthM, height * 0.094, 0.12)
  const headZ = clamp(headX + ratio(fit.faceDepthRatio, 1.22, 0.12), -0.14, 0.14)
  const jaw = ratio(fit.jawWidthRatio, 0.71, 0.12)
  const pupils = ratio(fit.eyeDistanceRatio, 0.435, 0.1)
  // The default quick fit has no residual mouth solve. Use the manually
  // registered neutral June reference only here and on the multiview path.
  // The linear GNM fit already solves both of these measurements.
  const marked = fit.method === 'silhouette+manual' || fit.method === 'silhouette+manual+turntable-gnm'
  if (marked && ![fit.eyeRowRatio, fit.lipRowRatio, fit.lipWidthRatio].every(Number.isFinite))
    throw Error('Missing or invalid manual mouth measurements')
  const mouthWidth = marked ? ratio(fit.lipWidthRatio, 0.285, 0.12) : 0
  const mouthLift = marked ? clamp((0.293 - (fit.lipRowRatio - fit.eyeRowRatio)) * 0.222, -0.003, 0.003) : 0
  // Keep the crown and soles at the requested extents after changing head length.
  const scale = height / (1.722 + 0.222 * headY + 0.001)
  return ([x, y, z]) => {
    const a = Math.abs(x)
    const head = ramp(1.445, 1.525, y) * (1 - ramp(0.084, 0.125, a))
    // Fit the centre silhouette around the jacket and belt without pulling the
    // A-pose hands inward. Leave the wrists and finger lengths unchanged.
    const belt = ramp(0.92, 1.05, y)
    const trunk =
      (hip * (1 - belt) + waist * belt) * ramp(0.66, 0.91, y) * (1 - ramp(1.06, 1.25, y)) * (1 - ramp(0.18, 0.288, a))
    const breadth = shoulder * ramp(1.045, 1.31, y) * (1 - head) + trunk
    // Stretch only the detached ponytail and its cutout layers, keeping the
    // scalp attachment fixed. Missing side-profile estimates leave it unchanged.
    const tailDelta = tail * ramp(1.41, 1.49, y) * ramp(-0.138, -0.188, z)
    const face = head * ramp(-0.045, 0.01, z)
    const cheeks = face * ramp(1.488, 1.53, y) * (1 - ramp(1.55, 1.595, y))
    const eyes = face * ramp(1.568, 1.598, y) * (1 - ramp(1.631, 1.665, y)) * (1 - ramp(0.045, 0.069, a))
    const mouth = marked
      ? face * ramp(0.01, 0.04, z) * ramp(1.512, 1.536, y) * (1 - ramp(1.554, 1.581, y)) * (1 - ramp(0.026, 0.05, a))
      : 0
    const width =
      mouth * clamp(x * mouthWidth, -0.003, 0.003) +
      x * (1 + headX * head + jaw * cheeks + pupils * eyes) +
      Math.sign(x) * Math.min(a, 0.178) * breadth
    const up = mouth * mouthLift + y + 0.001 + head * headY * (y - 1.5) + (y - 1.657) * tailDelta
    const forward = z + (z + 0.04) * (headZ * head + 0.38 * breadth) + 0.5 * Math.min(z + 0.149, 0) * tailDelta
    const d = offsets?.(x, y, z)
    return d
      ? [(width + d[0]) * scale, (up + d[1]) * scale, (forward + d[2]) * scale]
      : [width * scale, up * scale, forward * scale]
  }
}
