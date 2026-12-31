import { prepare, res, type Photo, type View } from './humanMask'
import { neutralPoints, torsoVertices } from './realBody'
import type { Recipe } from './types'

const bands = [0.51, 0.55, 0.59, 0.64, 0.7, 0.75, 0.79]
const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]

// Measure the connected central run in each row so detached arms, loose
// strands and background islands do not inflate the silhouette.
function width(view: View, level: number) {
  const samples: number[] = []
  for (let row = -4; row <= 4; row++) {
    const offset = (Math.round(level * res) + row) * view.stride
    const middle = res / 2
    if (view.field[offset + middle] < 0) continue
    let lo = middle,
      hi = middle
    while (lo > 0 && view.field[offset + lo - 1] >= 0) lo--
    while (hi < res && view.field[offset + hi + 1] >= 0) hi++
    const span = (hi - lo + 1) / res
    if (span >= 0.075 && span < 0.31) samples.push(span)
  }
  return samples.length >= 5 ? median(samples) : undefined
}

type Sample = { c: number; s: number; level: number; span: number }

// Score a turn independently. A second, interleaved camera ring starts half a
// step later, so its silhouettes never participate in the fitted measurements.
export function bodyMeasurements(photos: Photo[], yaw = 0) {
  const samples: Sample[] = []
  let views = 0
  for (const view of prepare(photos)) {
    const usable: Sample[] = []
    const angle = Math.atan2(view.s, view.c) + yaw
    for (const level of bands) {
      const span = width(view, level)
      if (span) usable.push({ c: Math.cos(angle), s: Math.sin(angle), level, span })
    }
    if (usable.length < 5) continue
    views++
    samples.push(...usable)
  }
  if (views < Math.ceil(photos.length * 0.7))
    throw Error('Show the entire body with arms apart in each view. Try a plain background.')
  const torso = torsoVertices()
  function loss(recipe: Recipe, absolute = false) {
    const pts = neutralPoints(recipe)
    let top = -Infinity,
      bottom = Infinity
    for (let i = 1; i < 13380 * 3; i += 3) {
      top = Math.max(top, pts[i])
      bottom = Math.min(bottom, pts[i])
    }
    const height = top - bottom
    const layers = new Map(
      bands.map((level) => [
        level,
        torso.filter((i) => Math.abs((pts[3 * i + 1] - bottom) / height - level) <= 0.016),
      ]),
    )
    let error = 0
    for (const { s, c, level, span } of samples) {
      let lo = Infinity,
        hi = -Infinity
      for (const i of layers.get(level)!) {
        const u = c * pts[3 * i] - s * pts[3 * i + 2]
        lo = Math.min(lo, u)
        hi = Math.max(hi, u)
      }
      // Width residual in percentage points of standing height. Smooth
      // absolute loss limits the influence of arms crossing the torso.
      const d = 100 * ((hi - lo) / height - span)
      error += absolute ? Math.abs(d) : Math.hypot(d, 0.7) - 0.7
    }
    return error / samples.length
  }
  return { views, loss }
}

// Reuse the full-turn mask convention but retain an editable, clothed
// portrait rig. Only three bounded controls survive this operation.
export function fitBuild(source: Recipe, photos: Photo[]) {
  if (!source.portrait) throw Error('Select a detailed human first.')
  const { views, loss } = bodyMeasurements(photos)
  const controls = ['build', 'hips', 'shoulders'] as const
  const before = loss(source)
  if (!Number.isFinite(before) || before > 7)
    throw Error('Body proportions could not be estimated. Check the full-length framing.')
  let recipe = structuredClone(source)
  let best = before
  for (const step of [36, 18, 9, 4]) {
    for (const key of controls) {
      const current = recipe[key] ?? 0
      for (const direction of [-1, 1]) {
        const value = Math.max(-100, Math.min(100, current + direction * step))
        const trial = { ...recipe, [key]: value }
        const penalty = controls.reduce(
          (cost, k) => cost + ((trial[k] ?? 0) - (source[k] ?? 0)) ** 2,
          0,
        )
        const score = loss(trial) + 0.000018 * penalty
        if (score < best) {
          best = score
          recipe = trial
        }
      }
    }
  }
  return { recipe, views, before, after: loss(recipe) }
}
