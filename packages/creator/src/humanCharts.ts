// Resolve a camera for each triangle. Keep the original pixels from one
// photograph so that misregistration does not produce double features.
export function corroborate(scores: Float32Array, views: number, samples: Uint8Array) {
  // A finger or a patch of backdrop can pass the visibility test in one
  // photograph. Prefer sources corroborated by other visible directions.
  // Use pairwise colour distances with bounded influence. A single valid
  // source and a pair of disagreeing sources keep their original ranking.
  const penalty = new Float32Array(views)
  for (let i = 0; i < scores.length; i += views) {
    let count = 0
    penalty.fill(0)
    for (let a = i; a < i + views; a++) {
      if (!samples[4 * a + 3]) continue
      count++
      for (let b = i; b < a; b++) {
        if (!samples[4 * b + 3]) continue
        const gap =
          Math.abs(samples[4 * a] - samples[4 * b]) +
          Math.abs(samples[4 * a + 1] - samples[4 * b + 1]) +
          Math.abs(samples[4 * a + 2] - samples[4 * b + 2])
        const cost = Math.min(0.64, Math.max(0, gap - 42) / 260)
        penalty[a - i] += cost
        penalty[b - i] += cost
      }
    }
    if (count > 2) {
      let least = Infinity
      for (let j = 0; j < views; j++) if (samples[4 * (i + j) + 3]) least = Math.min(least, penalty[j])
      for (let j = 0; j < views; j++) scores[i + j] -= Math.max(0, penalty[j] - least) / (count - 1)
    }
  }
}
export function selectCharts(faces: ArrayLike<number>, scores: Float32Array, views: number) {
  const cameras = new Uint8Array(faces.length / 3)
  // Remove small islands of noisy assignments. Re-evaluate the original
  // visibility score at every pass so a majority cannot cross a silhouette.
  const votes = views >= 6 ? new Uint16Array(scores.length) : undefined
  const strength = 0.035
  for (let pass = 0; pass < (votes ? 4 : 1); pass++) {
    if (pass && votes) {
      votes.fill(0)
      for (let f = 0; f < faces.length; f++) votes[faces[f] * views + cameras[(f / 3) | 0]]++
    }
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f] * views,
        b = faces[f + 1] * views,
        c = faces[f + 2] * views
      let best = -Infinity
      for (let j = 0; j < views; j++) {
        const prior = votes ? (votes[a + j] + votes[b + j] + votes[c + j]) * strength : 0
        const weight = scores[a + j] + scores[b + j] + scores[c + j] + prior
        if (weight > best) {
          best = weight
          cameras[f / 3] = j
        }
      }
    }
  }
  return cameras
}
