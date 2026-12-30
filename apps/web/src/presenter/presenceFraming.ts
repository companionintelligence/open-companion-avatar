import { MathUtils, type PerspectiveCamera } from 'three'

export type Presentation = 'holo' | 'flat' | 'studio'
export type Anchor = [number, number, number]
export type Focus = 'tape' | 'console' | 'visitor'

export const DESK_TOP = 1.045
export const DESK_FOV = 27.5
export const deskTarget = (female: boolean) => (female ? 1.342 : 1.382)

// Preview in metres. Never apply these camera transforms to a tracked view.
export function framePresenter(
  camera: PerspectiveCamera,
  mode: Presentation,
  aspect: number,
  female: boolean,
  scale: number,
) {
  camera.aspect = aspect
  camera.rotation.set(0, 0, 0)
  if (mode === 'studio') {
    camera.position.set(0, female ? 1.575 : 1.604, 2.4)
    camera.fov = 13
  } else if (mode === 'flat') {
    camera.position.set(0, 1.46, 2.1)
    camera.lookAt(0, deskTarget(female), 0)
    camera.fov = DESK_FOV + 18 * MathUtils.clamp(1.3 - aspect, 0, 0.75)
  } else {
    camera.position.set(0, 1.32, 2.85)
    camera.lookAt(0, 0.91 * scale, 0)
    camera.fov = 44 + 32 * Math.max(0, scale - 1)
  }
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

// Keep the figure out of the computer desk and leave the gesture envelope
// inside the preview, even after resizing a wide landscape view to portrait.
export function previewAnchor([x, , z]: Anchor, aspect: number): Anchor {
  const bound = MathUtils.clamp(aspect * 0.98 - 0.42, 0, 1.3)
  return [MathUtils.clamp(x, -bound, bound), 0, MathUtils.clamp(z, -0.79, 0.08)]
}
