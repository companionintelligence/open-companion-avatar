/** Per-frame metadata only. Never hold decoded frames while searching a clip. */
export type Frame = {
  time: number
  angle: number
  expression: number
  focus: number
  /** Median reprojection error as a percentage of projected face width. */
  error: number
}

// Compare local curvature with edge strength on a fixed-size facial crop.
// Exclude the edges of the crop, where hair and background dominate. A
// constant exposure offset cancels, and the floor dampens flat, noisy areas.
export function focusScore({ data, width, height }: Pick<ImageData, 'width' | 'height' | 'data'>) {
  const luma = (i: number) => (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
  let contrast = 0,
    detail = 0
  const dy = 4 * width
  for (let y = Math.ceil(height * 0.15); y < Math.floor(height * 0.85); y++) {
    for (let x = Math.ceil(width * 0.2); x < Math.floor(width * 0.8); x++) {
      const i = (y * width + x) * 4
      const center = luma(i)
      const a = luma(i - 4) - center,
        b = luma(i + 4) - center
      const c = luma(i - dy) - center,
        d = luma(i + dy) - center
      contrast += Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(d) + 2
      detail += Math.abs(a + b) + Math.abs(c + d)
    }
  }
  return detail / Math.max(1, contrast)
}

/** Choose one relaxed front view, then add angles that reveal new surface.
 * Sort the result by timestamp so decoding only needs one backward seek. */
export function portraitFrames(frames: Frame[]): Frame[] {
  const candidates = frames.filter(
    (f) =>
      Number.isFinite(f.angle + f.time + f.focus + f.expression + f.error) &&
      Math.abs(f.angle) <= 60 &&
      f.error <= 6 &&
      f.expression < 0.72 &&
      f.focus > 0,
  )
  if (!candidates.length) throw Error('Keep one well-lit, relaxed face close to the camera.')
  const quality = (f: Frame) => f.focus - 0.8 * f.expression - 0.09 * f.error
  const selected: Frame[] = []
  while (selected.length < 6) {
    let best: Frame | undefined
    let score = -Infinity
    for (const f of candidates) {
      const distance = Math.min(...selected.map((other) => Math.abs(other.angle - f.angle)))
      if (selected.length ? distance < 8 : Math.abs(f.angle) > 22) continue
      const diversity = selected.length ? Math.min(distance, 36) : -Math.abs(f.angle)
      const rank = quality(f) + 0.03 * diversity
      if (rank > score || (rank === score && best && f.time < best.time)) {
        best = f
        score = rank
      }
    }
    if (!best) break
    selected.push(best)
  }
  if (!selected.length) throw Error('Include a clear front view before turning to either side.')
  return selected.sort((a, b) => a.time - b.time)
}
