import { proportions, type Proportions } from './portraits'
import { neutralPoints } from './realBody'
import type { Recipe } from './types'

// Fit the coarse MakeHuman dimensions before moving individual landmarks.
// Differences in camera distance and head pose are nuisance variables, so
// the caller re-registers each trial shape against the same accepted views.
// Keep both halves of each slider: positive and negative morphs are distinct.
export function fitProportions(
  recipe: Recipe,
  residuals: (points: Float32Array) => Float64Array,
): Proportions {
  const error = residuals(neutralPoints(recipe))
  const settings = { ...recipe, ...recipe.portrait }
  const trials = proportions.map((key) => {
    const initial = settings[key] ?? 0
    return [-1, 1].map((sign) => {
      const delta = sign * Math.min(100, 100 - sign * initial)
      const effect = new Float64Array(error.length)
      let energy = 0
      if (delta) {
        const atLimit = residuals(neutralPoints(recipe, { [key]: delta }))
        for (let i = 0; i < error.length; i++) {
          effect[i] = atLimit[i] - error[i]
          energy += effect[i] ** 2
        }
      }
      // Normalize penalty to the full range. A single unstable landmark
      // should not move a whole feature by several millimeters.
      energy += ((0.008 * delta) / 100) ** 2
      return { delta, effect, energy }
    })
  })
  const values = {} as Proportions
  const previous = trials.map(() => new Float64Array(error.length))
  // Projected coordinate descent on a nine-dimensional piecewise linear
  // model. Each pass updates the residual for the next slider.
  for (let step = 0; step < 5; step++) {
    for (const [k, key] of proportions.entries()) {
      const prior = previous[k]
      for (let i = 0; i < error.length; i++) error[i] -= prior[i]
      let best = 0
      values[key] = 0
      prior.fill(0)
      for (const { delta, effect, energy } of trials[k]) {
        if (!delta) continue
        let dot = 0
        for (let i = 0; i < error.length; i++) dot += error[i] * effect[i]
        const t = Math.max(0, Math.min(1, -dot / energy))
        const cost = t * (2 * dot + t * energy)
        if (cost >= best) continue
        best = cost
        values[key] = Math.round(delta * t)
        for (let i = 0; i < error.length; i++) prior[i] = (effect[i] * values[key]) / delta
      }
      for (let i = 0; i < error.length; i++) error[i] += prior[i]
    }
  }
  return values
}
