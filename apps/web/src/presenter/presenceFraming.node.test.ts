import { PerspectiveCamera, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { DESK_TOP, framePresenter, previewAnchor } from './presenceFraming'

test.each([0.48, 0.75, 1, 16 / 9, 2.72])(
  'fits both rigs after placement and mode switches at aspect %f',
  (aspect) => {
    const camera = new PerspectiveCamera(13, 1, 0.1, 60)
    for (const female of [true, false]) {
      for (const scale of [0.7, 1, 1.1]) {
        framePresenter(camera, 'holo', aspect, female, scale)
        for (const x of [-8, 0, 8])
          for (const z of [-8, 8]) {
            const [side, y, depth] = previewAnchor([x, 3, z], aspect)
            expect(y).toBe(0)
            expect(depth).toBeGreaterThan(-1)
            for (const height of [0, 1.86]) {
              const p = new Vector3(side, height * scale, depth).project(camera)
              expect(Math.abs(p.y)).toBeLessThan(0.97)
              expect(Math.abs(p.x)).toBeLessThan(0.83)
            }
          }
        framePresenter(camera, 'flat', aspect, female, scale)
        expect(new Vector3(0, female ? 1.75 : 1.83, 0).project(camera).y).toBeLessThan(0.95)
        expect(new Vector3(0, DESK_TOP, 0.37).project(camera).y).toBeGreaterThan(-0.9)
        framePresenter(camera, 'studio', aspect, female, scale)
        expect(camera.fov).toBe(13)
        expect(camera.rotation.x).toBe(0)
        expect(camera.position.z).toBe(2.4)
      }
    }
  },
)
