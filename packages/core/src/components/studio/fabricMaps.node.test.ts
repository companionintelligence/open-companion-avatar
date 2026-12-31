import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Texture,
  Uint16BufferAttribute
} from 'three'
import { expect, it } from 'vitest'
import { fabricPainter } from './fabricMaps'
import { fabricHeight, fabricWidth } from './design'

// Four disjoint UV islands of the same straight torso, facing front,
// back, anatomical left and anatomical right in a Y-up bind pose.
it('projects the corresponding camera onto each surface and leaves an unseen surface neutral', () => {
  const geom = new BufferGeometry()
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  for (const [i, [x, z]] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0]
  ].entries()) {
    for (const y of [1.15, 1.35])
      for (const side of [-1, 1]) {
        positions.push((x + side * z) * 0.15, y, (z - side * x) * 0.15)
        uv.push((i + (side + 1) / 2) / 4, (y - 1.15) / 0.2)
      }
    for (const j of [0, 1, 2, 1, 3, 2]) indices.push(i * 4 + j)
  }
  geom.setIndex(indices)
  geom.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geom.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geom.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(16 * 4), 4))
  geom.setAttribute(
    'skinWeight',
    new Float32BufferAttribute(
      Array.from({ length: 64 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      4
    )
  )
  const skeleton = new Skeleton(
    [
      'Hips',
      ...['Left', 'Right'].flatMap((side) => ['Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map((j) => side + j))
    ].map((name) => {
      const b = new Bone()
      b.name = name
      b.position.y = name.endsWith('Arm') ? 1.5 : 1
      b.updateMatrixWorld()
      return b
    })
  )
  const pixels = new Uint8ClampedArray(128 * 32 * 4).fill(185)
  const canvas = {
    width: 128,
    height: 32,
    getContext: () => ({ getImageData: () => ({ data: pixels }), putImageData: () => {} })
  }
  const material = new MeshStandardMaterial({ map: new Texture(canvas as unknown as HTMLCanvasElement) })
  const mesh = new SkinnedMesh(geom, material)
  mesh.bind(skeleton)
  const sample = (r: number, g: number, b: number) =>
    btoa(String.fromCharCode(r, g, b).repeat(fabricHeight * fabricWidth))
  const maps = { front: sample(200, 56, 56), back: sample(56, 200, 56), left: sample(56, 56, 200) }
  fabricPainter(maps)(mesh, 'top')
  for (let i = 0; i < 4; i++) {
    const p = (128 * 16 + 32 * i + 16) * 4
    const rgb = pixels.slice(p, p + 3)
    if (i === 3) expect(new Set(rgb).size).toBe(1)
    else expect(rgb[i]).toBeGreaterThan(rgb[(i + 1) % 3] * 2)
  }
  pixels.fill(185)
  fabricPainter({ ...maps, right: sample(200, 200, 56) })(mesh, 'top')
  const p = (128 * 16 + 112) * 4
  expect(pixels[p]).toBeGreaterThan(2 * pixels[p + 2])
  expect(pixels[p + 1]).toBeGreaterThan(2 * pixels[p + 2])
})
