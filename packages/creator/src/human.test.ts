import { describe, expect, it } from 'vitest'
import { AnimationMixer, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three'
import { captureHuman, matte, releaseHuman, type Photo } from './human'
import { prepare } from './humanMask'

function cutout(front = true, wide = 1): Photo {
  const width = 136,
    height = 212
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = Math.abs(x - width * 0.5),
        v = height - y
      const i = (x + y * width) * 4
      const body = u < 18 * wide && v > 83 && v < 173
      const head = u < 11 && v >= 165 && v < 200
      const leg = v >= 13 && v < 100 && Math.abs(u - (front ? 11 : 6)) < 7
      const arm = front && v > 99 && v < 165 && Math.abs(u - (17 + (164 - v) * 0.39)) < 6
      const subject = body || head || leg || arm
      data.set(subject ? [front ? 114 : 61, 77, 46, 255] : [255, 0, 255, 0], i)
    }
  const pixels = { width, height, data, colorSpace: 'srgb' } as ImageData
  return { pixels, alpha: matte(pixels) }
}
describe('Local human reconstruction', () => {
  it('fits the actual silhouettes, binds the arms and pins the torso seams', () => {
    const views = [cutout(), cutout(false), cutout(), cutout(false)]
    const scene = captureHuman(views, {
      height: 1.66,
      resolution: 112,
      hair: true
    })
    try {
      const top = scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
      const body = scene.getObjectByName('CapturedBody') as SkinnedMesh
      expect(top.userData.scanPins.length).toBeGreaterThan(40)
      expect(body.geometry.attributes.position.count).toBeGreaterThan(4500)
      expect(scene.userData.captureRig).toMatchObject({
        views: 4,
        depth: 'silhouettes'
      })
      expect(scene.getObjectByName('CaptureRear')).toBeTruthy()
      const joint = body.skeleton.getBoneByName('RightHand')!
      const before = joint.getWorldPosition(new Vector3())
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(scene.animations.find((c) => c.name === 'Wave')!).play()
      mixer.setTime(0.9)
      expect(before.distanceTo(joint.getWorldPosition(new Vector3()))).toBeGreaterThan(0.12)
      for (const mesh of [top, body]) {
        const { skinWeight, position, uv } = mesh.geometry.attributes
        expect(position.array.every(Number.isFinite)).toBe(true)
        expect(uv.array.every((x) => x >= 0 && x <= 1)).toBe(true)
        let largestError = 0
        for (let i = 0; i < skinWeight.count; i++) {
          largestError = Math.max(
            largestError,
            Math.abs(1 - skinWeight.getX(i) - skinWeight.getY(i) - skinWeight.getZ(i) - skinWeight.getW(i))
          )
        }
        expect(largestError).toBeLessThan(0.000001)
      }
      const image = (
        (body.material as MeshStandardMaterial).map!.image as {
          data: Uint8Array
        }
      ).data
      for (let i = 0; i < image.length; i += 4)
        if (image[i] === 255 && image[i + 2] === 255) throw Error('Background leaked into texture')
    } finally {
      releaseHuman(scene)
    }
  })
  it('marks single-photo depth and separates the unseen back from the front', () => {
    const r = captureHuman([cutout()], { resolution: 88, cloth: false })
    try {
      expect(r.userData.captureRig.depth).toBe('estimated')
      const mesh = r.getObjectByName('CapturedBody') as SkinnedMesh
      expect(mesh.geometry.attributes.uv.array.some((x) => x > 0.55)).toBe(true)
      expect(r.animations.map((a) => a.name)).toEqual(['Idle', 'Walk', 'Wave', 'Talk'])
    } finally {
      releaseHuman(r)
    }
  })
  it('rejects empty, oversized or truncated photo sequences and unreasonable dimensions', () => {
    const sample = cutout()
    for (const input of [[], [sample, sample], Array(25).fill(sample)]) expect(() => prepare(input)).toThrow()
    expect(() => captureHuman([{ ...sample, alpha: new Uint8Array(8) }])).toThrow()
    expect(() => captureHuman([sample], { height: Infinity })).toThrow()
    expect(() => captureHuman([sample], { distance: -1 })).toThrow()
  })
})
