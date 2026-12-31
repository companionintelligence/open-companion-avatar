import type { Frame } from './scanSurface'
import type { HandSample } from './scanHands'

// Isolate a single hand and rotate the projected forearm towards the top
// of the crop. Return all 21 image measurements to camera coordinates.
const size = 320
async function openHands() {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const path = '/assets/studio-v1'
  return HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(path), {
    baseOptions: { modelAssetPath: path + '/hand_landmarker.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numHands: 1,
    minHandDetectionConfidence: 0.36,
    minHandPresenceConfidence: 0.45
  })
}

export async function detectHands(frames: Frame[], signal: AbortSignal): Promise<HandSample[]> {
  signal.throwIfAborted()
  const detector = await openHands().catch(() => undefined)
  if (!detector) return []
  const source = document.createElement('canvas')
  const focus = document.createElement('canvas')
  const crop = document.createElement('canvas')
  crop.width = crop.height = size
  const ctx = crop.getContext('2d', { willReadFrequently: true })!
  const samples: HandSample[] = []
  try {
    for (const [frame, image] of frames.entries()) {
      signal.throwIfAborted()
      const { width, height, pixels, pose, mask } = image
      source.width = width
      source.height = height
      source.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
      const span = (pose[27].y + pose[28].y) / 2 - pose[0].y
      for (const side of [0, 1]) {
        const wrist = pose[15 + side],
          elbow = pose[13 + side]
        if (wrist.visibility < 0.42 || span < 220) continue
        const dx = wrist.x - elbow.x,
          dy = wrist.y - elbow.y
        const length = Math.hypot(dx, dy)
        if (length < span * 0.07) continue
        const ratio = (span * 0.209) / size
        const cx = wrist.x + (dx * 0.05 * span) / length,
          cy = wrist.y + (dy * 0.05 * span) / length
        const cos = -dy / length,
          sin = -dx / length
        ctx.resetTransform()
        ctx.clearRect(0, 0, size, size)
        ctx.translate(size / 2, size / 2)
        ctx.transform(cos / ratio, sin / ratio, -sin / ratio, cos / ratio, 0, 0)
        const patch = image.details?.[side + 1]
        if (patch) {
          focus.width = focus.height = patch.size
          focus
            .getContext('2d')!
            .putImageData(new ImageData(new Uint8ClampedArray(patch.pixels), patch.size, patch.size), 0, 0)
          ctx.drawImage(focus, patch.left - cx, patch.top - cy, patch.size / patch.scale, patch.size / patch.scale)
        } else ctx.drawImage(source, -cx, -cy)
        const hand = detector.detect(crop)
        if (!hand.landmarks[0]) continue
        const points = hand.landmarks[0].map((p) => {
          const u = (p.x - 0.5) * size * ratio,
            v = (p.y - 0.5) * size * ratio
          return [cx + u * cos + v * sin, cy + v * cos - u * sin]
        })
        const error = Math.hypot(points[0][0] - wrist.x, points[0][1] - wrist.y) / span
        const support = points.filter(
          ([x, y]) => x >= 0 && x < width && y >= 0 && y < height && mask[Math.floor(y) * width + Math.floor(x)]
        ).length
        const breadth = Math.hypot(points[5][0] - points[17][0], points[5][1] - points[17][1]) / span
        if (error > 0.05 || support < 9 || breadth < 0.006) continue
        const quality = (wrist.visibility * (support / 21) * Math.min(1, breadth / 0.036)) / (1 + error * 30)
        samples.push({ frame, side, points, quality })
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  } catch {
    signal.throwIfAborted()
  } finally {
    detector.close()
    crop.width = crop.height = source.width = source.height = focus.width = focus.height = 0
  }
  return samples
}
