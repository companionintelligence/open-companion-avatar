// Measure a single voiced syllable near a phrase's semantic focus. The search
// window and cost are fixed even when a worker sends a long paragraph. Only
// the chosen time and strength survive the call. No microphone input here.
export function speechStress(raw: Int16Array, focus: number, earliest: number, latest: number) {
  const first = Math.round(focus * 24000) - 3360
  if (first < 0 || first + 6720 > raw.length || earliest > latest) return

  // 280 ms at 3 kHz. Integrating groups of eight samples reduces the effect
  // of hiss. A 40 ms window can resolve multiple cycles of a low voice.
  const low = new Float32Array(840)
  for (let i = 0; i < low.length; i++) {
    let sum = 0
    for (let j = 0; j < 8; j++) sum += raw[first + 8 * i + j]
    low[i] = sum / (8 * 32768)
  }
  let strongest = 0
  let peak = focus
  for (let step = -12; step <= 12; step++) {
    const at = focus + step / 100
    if (at < earliest || at > latest) continue
    const start = (step + 12) * 30
    let mean = 0
    for (let j = start; j < start + 120; j++) mean += low[j]
    mean /= 120
    let energy = 0
    for (let j = start; j < start + 120; j++) energy += (low[j] - mean) ** 2
    const rms = Math.sqrt(energy / 120)
    const score = rms * (1 - Math.abs(step) / 32)
    if (rms < 0.009 || score <= strongest) continue

    // Normalized autocorrelation rejects short transients and consonants.
    // Search plausible periods at 83–333 Hz without storing pitch contours.
    for (let lag = 9; lag <= 36; lag++) {
      let left = 0
      let right = 0
      let cross = 0
      for (let j = start + lag; j < start + 120; j++) {
        const a = low[j] - mean
        const b = low[j - lag] - mean
        left += a * a
        right += b * b
        cross += a * b
      }
      if (cross > 0.72 * Math.sqrt(left * right)) {
        strongest = score
        peak = at
        break
      }
    }
  }
  if (strongest) return { at: peak, strength: Math.min(1, Math.sqrt(strongest / 0.16)) }
}
