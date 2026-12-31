type Point = { x: number; y: number }

// Some speakers have clear lip motion but almost no measured jawOpen. Use a
// modest floor only when the inner lip contours agree on an actual opening.
export function jawWithAperture(
  channels: Record<string, number>,
  points: readonly Point[] | undefined,
  { width, height }: { width: number; height: number },
  pose: Point,
) {
  const jaw = channels.jawOpen ?? 0
  if (!points || jaw >= 0.22 || !(width > 0 && height > 0)) return jaw
  // Absolute camera tilt/turn, before the recording's initial pose is removed.
  // Foreshortening or rounding the lips makes mouth width a poor reference.
  const risk = Math.max(
    Math.abs(pose.x) / 0.5,
    Math.abs(pose.y) / 0.7,
    (channels.mouthClose ?? 0) / 0.35,
    (channels.mouthPucker ?? 0) / 0.65,
    (channels.mouthFunnel ?? 0) / 0.65,
  )
  if (!(risk < 1)) return jaw
  for (const i of [61, 291, 13, 14, 82, 87, 312, 317]) {
    const p = points[i]
    if (!p || !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) return jaw
  }
  // Signed separation perpendicular to the mouth, in units of mouth width.
  // Use pixels so camera roll and non-square frames don't scale the signal.
  const dx = (points[291].x - points[61].x) * width
  const dy = (points[291].y - points[61].y) * height
  const span = dx * dx + dy * dy
  if (span < 16 * 16) return jaw
  const gap = (top: number, bottom: number) =>
    (dx * (points[bottom].y - points[top].y) * height -
      dy * (points[bottom].x - points[top].x) * width) /
    span
  const center = gap(13, 14)
  if (!(center > 0.04 && center < 0.65)) return jaw
  const opening = Math.min(center, 2 * gap(82, 87), 2 * gap(312, 317))
  const confidence = Math.min(1, 2 * (1 - risk))
  return Math.max(jaw, confidence * Math.min(0.22, 1.2 * (opening - 0.04)))
}
