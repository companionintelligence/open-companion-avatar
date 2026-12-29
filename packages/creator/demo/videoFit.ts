import type { Recipe } from '../src/recipes'
import { portraitPoints } from '../src/realBody'
import { reprojection } from '../src/portraitSolve'
import { focusScore, portraitFrames, type Frame } from '../src/portraitFrames'
import {
  faceReader,
  channels,
  expressionStrength,
  posePenalty,
  solvePortrait,
  readFaceFrame,
  type Evidence,
  type FaceObservation,
} from './portraitInput'
import { withPortraitVideo } from './portraitVideo'

export async function fitTurn(
  source: Recipe,
  file: File,
  status: (text: string) => void,
  signal: AbortSignal,
) {
  if (!source.portrait) throw Error('Select a human to fit.')
  const base = portraitPoints({
    ...source,
    portrait: { ...source.portrait, identity: undefined },
  })
  const { frames, observations, ids, evidence } = await withPortraitVideo(
    file,
    signal,
    async (video, seek) => {
      const reader = await faceReader()
      const probe = document.createElement('canvas'),
        crop = document.createElement('canvas')
      const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
      probe.width = Math.max(1, Math.round(video.videoWidth * scale))
      probe.height = Math.max(1, Math.round(video.videoHeight * scale))
      crop.width = crop.height = 128
      const ctx = probe.getContext('2d', { willReadFrequently: true })
      const detail = crop.getContext('2d', { willReadFrequently: true })
      if (!ctx || !detail)
        throw Error('Cannot read the video frame. Close other previews and try again.')
      const candidates: Frame[] = []
      const count = Math.min(60, Math.ceil(video.duration * 8))
      try {
        // First pass only measures pose and quality. A long pause at the start
        // mustn't use up all six slots before the person turns their head.
        for (let i = 0; i < count; i++) {
          const time = (i * video.duration) / count
          status('Looking for clear views  ·  ' + (i + 1) + ' / ' + count)
          await seek(time)
          const { width, height } = probe
          ctx.drawImage(video, 0, 0, width, height)
          const detection = reader.detect(probe)
          if (detection.faceLandmarks.length > 1) throw Error('Use a video of just one person.')
          const landmarks = detection.faceLandmarks[0]
          if (!landmarks || landmarks.length < 468) continue
          const scores = channels(detection)
          const expression = expressionStrength(scores)
          const xs = landmarks.map((p) => p.x * width),
            ys = landmarks.map((p) => p.y * height)
          const left = Math.min(...xs),
            top = Math.min(...ys)
          const w = Math.max(...xs) - left,
            h = Math.max(...ys) - top
          if (
            !(Math.max(w, h) >= 98 * scale) ||
            left < 0 ||
            top < 0 ||
            left + w > width ||
            top + h > height
          )
            continue
          detail.drawImage(probe, left, top, w, h, 0, 0, 128, 128)
          const focus = focusScore(detail.getImageData(0, 0, 128, 128))
          try {
            const { angle, allMedian } = reprojection(base, {
              landmarks,
              width,
              height,
              expression,
            })
            candidates.push({
              time,
              angle,
              expression: posePenalty(scores),
              focus,
              error: allMedian,
            })
          } catch {
            // A partial or degenerate detection cannot establish an angle.
            continue
          }
        }
      } finally {
        probe.width = probe.height = crop.width = crop.height = 1
      }

      // Re-read only the selected crops from the original resolution. No
      // JPEG round trip, frame URLs, audio or copy of the clip enters the fit.
      const frames = portraitFrames(candidates)
      const observations: FaceObservation[] = [],
        ids: number[] = []
      const evidence: Evidence[] = frames.map((_, index) => ({
        index,
        reason: '',
        count: 0,
      }))
      for (const [i, frame] of frames.entries()) {
        status('Reading selected views  ·  ' + (i + 1) + ' / ' + frames.length)
        await seek(frame.time)
        try {
          observations.push(await readFaceFrame(video, signal))
          ids.push(i)
        } catch (e) {
          signal.throwIfAborted()
          evidence[i].reason = e instanceof Error ? e.message : 'Cannot read frame.'
        }
      }
      if (!observations.length) throw Error('No clear face found. Try a closer, slower head turn.')
      return { frames, observations, ids, evidence }
    },
  )
  const result = await solvePortrait(source, observations, ids, evidence, status, signal)
  return {
    recipe: result.recipe,
    evidence: result.evidence.map((e) => ({
      ...e,
      second: frames[e.index].time,
    })),
  }
}
