import { FaceLandmarker } from '@mediapipe/tasks-vision'
import { openDetector } from '../studio/detect'

// A single photo per detector. Reject ambiguous crops instead of attaching
// the motion to a bystander. The full portrait pipeline remains available.
export async function guestDetector() {
  const detector = await openDetector()
  const empty = document.createElement('canvas')
  empty.width = empty.height = 256
  detector.detect(empty)
  return (image: ImageBitmap) => {
    try {
      const faces = detector.detect(image).faceLandmarks
      if (faces.length !== 1) throw Error('Expected one portrait')
      return { points: faces[0], edges: FaceLandmarker.FACE_LANDMARKS_TESSELATION }
    } finally {
      detector.close()
    }
  }
}
