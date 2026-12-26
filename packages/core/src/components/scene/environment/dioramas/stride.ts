import type { AnimationClip } from 'three'

/** The walker owns horizontal travel. Subtract just the linear part of the
 * fitted Rocketbox cycle so the feet keep their timing and the hips still
 * rise and sway. Called on a private, retargeted clip, never the GLB cache. */
export function strideInPlace(clip: AnimationClip) {
  const hips = clip.tracks.find((t) => t.name === 'Bip01_Pelvis.position')
  if (!hips || hips.times.length < 2) return 1.3
  const { times, values } = hips
  const duration = times[times.length - 1] - times[0]
  const stride = values[values.length - 1] - values[2]
  if (duration <= 0 || stride < 0.1) return 1.3
  for (let i = 0; i < times.length; i++) {
    values[i * 3 + 2] -= stride * ((times[i] - times[0]) / duration)
  }
  return stride
}
