// For dense scans there is room for fewer full morphs than simulation steps.
// Allocate shapes to the worst approximated folds, then fit a sparse convex
// blend at each tick. No extrapolation or runtime extension is needed.
export function clothTrack(frames: Float32Array[], count: number) {
  const last = frames.length - 1
  // Keep the key search independent of render mesh density. Sample whole
  // particles uniformly, including the last row of the panel.
  const particles = frames[0].length / 3
  const width = Math.min(particles, 256)
  const samples =
    particles <= width
      ? frames
      : frames.map((frame) => {
          const sample = new Float32Array(width * 3)
          for (let p = 0; p < width; p++) {
            const start = Math.round((p * (particles - 1)) / (width - 1)) * 3
            for (let axis = 0; axis < 3; axis++) sample[p * 3 + axis] = frame[start + axis]
          }
          return sample
        })
  function interval(a: number, b: number) {
    let error = -1,
      index = 0
    for (let i = a + 1; i < b; i++) {
      const u = (i - a) / (b - a)
      let sum = 0
      for (let d = 0; d < samples[i].length; d++) {
        const delta = samples[i][d] - samples[a][d] * (1 - u) - samples[b][d] * u
        sum += delta * delta
      }
      if (sum > error) {
        error = sum
        index = i
      }
    }
    return { a, b, index, error }
  }
  const keys = [0, last]
  const gaps = [interval(0, last)]
  while (keys.length < count) {
    let best = 0
    for (let j = 1; j < gaps.length; j++) if (gaps[j].error > gaps[best].error) best = j
    const { a, b, index } = gaps[best]
    keys.push(index)
    gaps[best] = interval(a, index)
    gaps.push(interval(index, b))
  }
  keys.sort((a, b) => a - b)
  const values = new Float32Array(frames.length * count)
  const blend = new Float32Array(width * 3)
  let hi = 1
  for (let i = 0; i <= last; i++) {
    const row = i * count
    if (i > keys[hi]) hi++
    const a = keys[hi - 1],
      b = keys[hi]
    if (i === a || i === b) {
      values[row + (i === a ? hi - 1 : hi)] = 1
      continue
    }
    const u = (i - a) / (b - a)
    values[row + hi - 1] = 1 - u
    values[row + hi] = u
    for (let d = 0; d < blend.length; d++) blend[d] = samples[a][d] * (1 - u) + samples[b][d] * u
    // A line search towards any other snapshot can recover a repeated
    // fold (or a rapid return to rest) between adjacent selected frames.
    for (let pass = 0; pass < 2; pass++) {
      let gain = 0,
        alpha = 0,
        target = 0
      for (let j = 0; j < count; j++) {
        const shape = samples[keys[j]]
        let dot = 0,
          norm = 0
        for (let d = 0; d < blend.length; d++) {
          const step = shape[d] - blend[d]
          dot += step * (samples[i][d] - blend[d])
          norm += step * step
        }
        if (dot <= 0) continue
        const t = Math.min(1, dot / norm)
        const improvement = t * (2 * dot - t * norm)
        if (improvement > gain) {
          gain = improvement
          alpha = t
          target = j
        }
      }
      if (gain === 0) break
      for (let j = 0; j < count; j++) values[row + j] *= 1 - alpha
      values[row + target] += alpha
      const shape = samples[keys[target]]
      for (let d = 0; d < blend.length; d++) blend[d] += alpha * (shape[d] - blend[d])
    }
  }
  return { keys, values }
}
