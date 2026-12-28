import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, SkinnedMesh, Raycaster, Vector3 } from 'three'
import { it, expect } from 'vitest'
import { rigScan } from './scanRig'
import { ARKIT_52, OCULUS_VISEMES } from '../../services/face/facialTiers'
import type { ExpressionFrame } from './scanExpression'

function fixture(roll = 0) {
  const cx = 208,
    cy = 940,
    scale = 900,
    verticalScale = 1000,
    distance = 1
  const at = (x: number, y: number) => ({
    x: cx + x * Math.cos(roll) - y * Math.sin(roll),
    y: 190 - x * Math.sin(roll) - y * Math.cos(roll),
    z: 0
  })
  const face = Array.from({ length: 478 }, () => at(0, 0))
  const opening = (ids: number[], x: number, y: number, w: number, h: number) => {
    ids.forEach((id, i) => {
      const a = (i * Math.PI * 2) / ids.length
      face[id] = at(x - w * Math.cos(a), y + h * Math.sin(a))
    })
  }
  opening([33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], -32, 0, 15, 5)
  opening([362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382], 32, 0, 15, 5)
  opening(
    [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
    1,
    -66.3,
    23,
    0.4
  )
  for (const [id, x, y] of [
    [468, -32, 0],
    [473, 32, 0],
    [1, 0, -40],
    [61, -25, -66],
    [291, 27, -66],
    [0, 1, -60],
    [17, 1, -74],
    [152, 0, -106],
    [234, -75, -30],
    [454, 75, -30],
    [105, -31, 17],
    [334, 31, 17]
  ])
    face[id] = at(x, y)
  const frame: ExpressionFrame = { face, cx, cy, scale, verticalScale, distance, ground: 0 }
  const xyz: number[] = [],
    index: number[] = [],
    uv: number[] = [],
    splat: number[] = []
  const row = 93
  for (let j = 0; j < 86; j++)
    for (let i = 0; i < row; i++) {
      const n = j * row + i
      const p = at(i * 2 - 92, j * 2 - 120)
      xyz.push((p.x - cx) * 0.001, 0.89 + (cy - p.y) * 0.001, 0.1)
      uv.push(i / row, j / 86)
      splat.push(12345, 22222, 33333, 0.75)
      if (i && j) index.push(n - row - 1, n - row, n, n - row - 1, n, n - 1)
    }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setAttribute('_splat', new Float32BufferAttribute(splat, 4))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const joints = Array.from({ length: 33 }, () => new Vector3())
  for (const i of [0, 1]) {
    const s = i ? -1 : 1
    for (const [j, x, y] of [
      [7, 0.062, 1.635],
      [11, 0.2, 1.45],
      [13, 0.35, 1.22],
      [15, 0.4, 1],
      [23, 0.109, 0.96],
      [25, 0.113, 0.52],
      [27, 0.125, 0.09]
    ])
      joints[j + i].set(x * s, y, 0)
  }
  return { geometry, joints, frame }
}

it('uses the observed eyelids, gaze and brows in the rolled face frame, keeping the other eye still', () => {
  const roll = 0.23
  const { geometry, joints, frame } = fixture(roll)
  const scene = rigScan(geometry, new MeshStandardMaterial(), joints, [], undefined, frame)
  const head = scene.getObjectByName('Wolf3D_Head') as SkinnedMesh
  expect(head).toBeDefined()
  const dict = head.morphTargetDictionary!
  const g = head.geometry
  expect(g.morphTargetsRelative).toBe(true)
  for (const name of [...ARKIT_52, ...OCULUS_VISEMES.slice(1)]) {
    const shape = g.morphAttributes.position![dict[name]]
    expect(shape.count).toBe(g.attributes.position.count)
    expect(shape.array.every(Number.isFinite)).toBe(true)
    expect(shape.array.some((x: number) => Math.abs(x) > 1e-5)).toBe(true)
  }
  const point = (u: number, v: number) =>
    new Vector3(
      (u * Math.cos(roll) - v * Math.sin(roll)) * 0.001,
      1.64 + (u * Math.sin(roll) + v * Math.cos(roll)) * 0.001,
      0.1
    )
  function movement(name: string, u: number, v: number, mesh = head) {
    const g = mesh.geometry,
      dict = mesh.morphTargetDictionary!
    const target = point(u, v)
    let distance = Infinity,
      id = -1
    for (let i = 0; i < g.attributes.position.count; i++) {
      const d = new Vector3().fromBufferAttribute(g.attributes.position, i).distanceTo(target)
      if (d < distance) {
        distance = d
        id = i
      }
    }
    return new Vector3()
      .fromBufferAttribute(g.morphAttributes.position![dict[name]], id)
      .applyAxisAngle(new Vector3(0, 0, 1), -roll)
  }
  expect(movement('eyeBlinkLeft', 32, 4).y).toBeLessThan(-0.003)
  expect(movement('eyeBlinkLeft', 32, -4).y).toBeGreaterThan(0.0001)
  expect(movement('eyeBlinkLeft', -32, 4).length()).toBeLessThan(0.000001)
  const right = scene.getObjectByName('Wolf3D_EyeRight') as SkinnedMesh
  const left = scene.getObjectByName('Wolf3D_EyeLeft') as SkinnedMesh
  for (const [eye, side] of [
    [right, 'Right'],
    [left, 'Left']
  ] as const) {
    expect(eye).toBeDefined()
    expect(eye.skeleton).toBe(head.skeleton)
    const { skinIndex, skinWeight, uv, position } = eye.geometry.attributes
    expect(uv.count).toBe(position.count)
    for (let j = 0; j < position.count; j++) {
      expect(eye.skeleton.bones[skinIndex.getX(j)].name).toBe(side + 'Eye')
      expect(skinWeight.getX(j)).toBe(1)
    }
  }
  // The skin must have real openings, without a second copy of the original irises under each moving lid.
  for (const x of [32, -32]) {
    const pupil = point(x, 0)
    let distance = Infinity
    for (const id of g.index!.array)
      distance = Math.min(distance, new Vector3().fromBufferAttribute(g.attributes.position, id).distanceTo(pupil))
    expect(distance).toBeGreaterThan(0.003)
  }
  expect(movement('eyeLookInRight', -32, 0, right).x).toBeGreaterThan(0.002)
  expect(movement('eyeLookOutLeft', 32, 0, left).x).toBeGreaterThan(0.002)
  expect(movement('browOuterUpLeft', 42, 18).y).toBeGreaterThan(0.002)
  expect(movement('mouthSmileLeft', 26, -66).y).toBeGreaterThan(0.003)
  expect(movement('mouthSmileLeft', -26, -66).length()).toBeLessThan(0.00005)
  expect(movement('jawOpen', 0, -102).y).toBeLessThan(-0.01)
  expect(movement('jawOpen', 0, -26).length()).toBeLessThan(0.0001)
  expect(g.attributes._splat.array.every((x: number, i: number) => x === [12345, 22222, 33333, 0.75][i % 4])).toBe(true)
})

it('opens a recessed mouth between distinct, textured lip edges while keeping the jaw and head registered', () => {
  const { geometry, joints, frame } = fixture()
  const scene = rigScan(geometry, new MeshStandardMaterial(), joints, [], undefined, frame)
  const head = scene.getObjectByName('Wolf3D_Head') as SkinnedMesh
  const inside = scene.getObjectByName('Wolf3D_Teeth') as SkinnedMesh
  expect(inside).toBeDefined()
  expect(inside.skeleton).toBe(head.skeleton)
  expect(inside.morphTargetDictionary).toEqual(head.morphTargetDictionary)
  const g = inside.geometry
  const point = (i: number) => inside.getVertexPosition(i, new Vector3())
  const opening = (name: string) => {
    inside.morphTargetInfluences!.fill(0)
    inside.morphTargetInfluences![inside.morphTargetDictionary![name]] = 1
    const y = Array.from({ length: g.attributes.position.count }, (_, i) => point(i))
      .filter((p) => Math.abs(p.x) < 0.004)
      .map((p) => p.y)
    return Math.max(...y) - Math.min(...y)
  }
  expect(opening('viseme_PP')).toBeLessThan(0.0015)
  expect(opening('viseme_aa')).toBeGreaterThan(0.012)
  expect(opening('viseme_U')).toBeLessThan(opening('viseme_aa'))
  // The upper incisors must not collapse to a hairline at small openings.
  // Central arch covers a larger fraction of /s/ than /a/.
  const exposed = (name: string) => {
    opening(name)
    const uv = g.attributes.uv
    let index = 0
    for (let i = 0; i < uv.count; i++)
      if (uv.getY(i) === 0 && Math.abs(uv.getX(i) - 0.5) < Math.abs(uv.getX(index) - 0.5)) index = i
    return (point(index).y - point(index + 2).y) / (point(index).y - point(index + 6).y)
  }
  expect(exposed('viseme_SS')).toBeGreaterThan(exposed('viseme_aa') + 0.2)
  expect(g.attributes.position.array.some((v: number, i: number) => i % 3 === 2 && v < 0.095)).toBe(true)
})

it('leaves the original scan unsplit on absent or degenerate facial evidence', () => {
  const { geometry, joints, frame } = fixture()
  for (const face of [undefined, frame.face.map(() => frame.face[1])]) {
    const scene = rigScan(
      geometry,
      new MeshStandardMaterial(),
      joints,
      [],
      undefined,
      face ? { ...frame, face } : undefined
    )
    expect(scene.getObjectByName('Wolf3D_Head')).toBeUndefined()
    expect(scene.getObjectByName('Wolf3D_Teeth')).toBeUndefined()
  }
})

it('covers the independent eye surface on a full blink and never moves the opposite eye joint', () => {
  const { geometry, joints, frame } = fixture()
  const scene = rigScan(geometry, new MeshStandardMaterial(), joints, [], undefined, frame)
  const head = scene.getObjectByName('Wolf3D_Head') as SkinnedMesh
  const eye = scene.getObjectByName('Wolf3D_EyeLeft') as SkinnedMesh
  const opposite = scene.getObjectByName('Wolf3D_EyeRight') as SkinnedMesh
  const visible = (x: number, y: number) =>
    new Raycaster(new Vector3(x, y, 0.15), new Vector3(0, 0, -1)).intersectObjects([eye, opposite, head])[0].object
  expect(visible(0.032, 1.64)).toBe(eye)
  // A shallow ray entering the nasal corner from the side used to go
  // through the space between the moving eye surface and the skin.
  const profile = new Raycaster(new Vector3(0.07, 1.64, 0.105), new Vector3(-10, 0, -1).normalize())
  expect(profile.intersectObjects([eye, head]).length).toBeGreaterThan(0)
  const other = opposite.getVertexPosition(0, new Vector3())
  const point = eye.getVertexPosition(0, new Vector3())
  eye.skeleton.getBoneByName('LeftEye')!.rotateY(0.12)
  scene.updateMatrixWorld(true)
  expect(eye.getVertexPosition(0, new Vector3()).distanceTo(point)).toBeGreaterThan(0.0005)
  expect(opposite.getVertexPosition(0, new Vector3()).distanceTo(other)).toBeLessThan(1e-6)
  head.morphTargetInfluences![head.morphTargetDictionary!.eyeBlinkLeft] = 1
  expect(visible(-0.032, 1.64)).toBe(opposite)
  for (const x of [0.026, 0.032, 0.038]) for (const y of [1.637, 1.6385, 1.64, 1.642]) expect(visible(x, y)).toBe(head)
})
