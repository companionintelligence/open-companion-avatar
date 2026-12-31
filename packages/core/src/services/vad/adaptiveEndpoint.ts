// Silero v5 runs at 16 kHz in 512-sample (32 ms) frames. Let the detector
// own the pre-roll. No PCM is copied or retained in this timing policy.
export const handsFreeTiming = {
  preSpeechPadMs: 8 * 32,
  minSpeechMs: 300,
  redemptionMs: 24 * 32
}

/** Use the shorter window only after sustained speech followed by a clear drop
 * in both voice probability and power. A speaker who pauses gets the original
 * inter-clause allowance for the rest of that utterance. */
export function createAdaptiveEndpoint(threshold: number, setTiming: (update: Partial<typeof handsFreeTiming>) => void, offline: () => boolean = () => false) {
  let voiced = 0
  let power = 0
  let gap = 0
  let quiet = 0
  let paused = false
  let shortened = false
  let likelyRun = 0
  let peak = 0
  let word = false
  let shortWord = false

  function reset() {
    voiced = power = gap = quiet = likelyRun = peak = 0
    paused = word = shortWord = false
    if (shortened) setTiming(handsFreeTiming)
    shortened = false
  }

  function frame(probability: number, samples: Float32Array) {
    // A monosyllable may have only four frames above the configured threshold.
    // Require a longer continuous speech region with a strong peak as well.
    if (probability >= Math.max(0.75, threshold - 0.05)) {
      peak = Math.max(peak, probability)
      if (++likelyRun >= 6 && peak >= 0.9) word = true
    } else {
      likelyRun = peak = 0
      if (!voiced) word = false
    }
    const speaking = probability >= threshold
    if (!speaking && !voiced) return
    let energy = 0
    for (let i = 0; i < samples.length; i++) energy += samples[i] * samples[i]
    energy /= samples.length
    if (speaking) {
      if (gap >= 6) paused = true
      gap = quiet = 0
      voiced++
      power += (energy - power) / voiced
      return
    }
    gap++
    // A quiet tail is at least 20 dB below this turn's speech. Uncertain
    // scores or renewed sound restart this count, even on a noisy device.
    quiet = probability < 0.1 && energy < power * 0.01 ? quiet + 1 : 0
    // Shorten only clear endings after sustained speech for streaming offline ASR.
    const clearTailFrames = offline() && voiced >= 12 ? 10 : 15
    if (paused || quiet !== clearTailFrames) return
    // vad-web applies setOptions before it checks the current frame. Only
    // lower the minimum on the terminal frame. Never barge in on this weaker
    // evidence alone. A real transcript still interrupts via the usual route.
    shortWord = word && voiced >= 4 && voiced < Math.floor(handsFreeTiming.minSpeechMs / 32)
    if (shortWord || voiced >= 12) {
      shortened = true
      setTiming({ redemptionMs: clearTailFrames * 32, ...(shortWord && { minSpeechMs: 4 * 32 }) })
    }
  }

  return { frame, reset, get shortWord() { return shortWord } }
}
