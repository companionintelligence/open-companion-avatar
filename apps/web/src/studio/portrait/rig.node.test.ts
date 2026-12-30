import {
  AdditiveBlending,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MeshStandardMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  Texture,
  Vector3
} from 'three'
import { describe, expect, it, vi } from 'vitest'
import { attachPortrait } from './rig'

function bone(parent: Object3D, name: string, x: number, y: number, z = 0) {
  const b = new Bone()
  b.name = name
  b.position.set(x, y, z)
  parent.add(b)
  return b
}

function mesh(parent: Group, skeleton: Skeleton, name: string, shapes: string[] = []) {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, -0.21, 0, 0, -0.22, -0.09], 3))
  const part = new SkinnedMesh(g, new MeshStandardMaterial({ name }))
  parent.add(part)
  part.bind(skeleton)
  part.morphTargetDictionary = Object.fromEntries(shapes.map((k, i) => [k, i]))
  part.morphTargetInfluences = shapes.map(() => 0)
  return part
}

function pair() {
  const body = new Group(),
    head = new Group()
  const spine = bone(body, 'Bip01_Spine2', 0, 1.3)
  const neck = bone(spine, 'Bip01_Neck', 0, 0.13)
  const driver = bone(neck, 'Bip01_Head', 0, 0.09)
  const left = bone(driver, 'Bip01_LEye', 0.029, 0.08, 0.05)
  const right = bone(driver, 'Bip01_REye', -0.029, 0.08, 0.05)
  body.updateMatrixWorld()
  const host = new Skeleton([spine, neck, driver, left, right])
  const face = mesh(body, host, 'f007_head', [
    'AK_09_EyeBlinkLeft',
    'AK_44_MouthSmileLeft',
    'AK_45_MouthSmileRight',
    'AK_25_JawOpen',
    'AA_VI_10_aa',
    'viseme_PP',
    'mouthClose',
    'viseme_O',
    'eyeLookUpRight'
  ])
  const lashes = mesh(body, host, 'f007_opacity')
  lashes.visible = false
  const clothing = mesh(body, host, 'f007_body')

  const fixed = bone(head, 'rig_still', 0, -0.19)
  const collar = bone(head, 'rig_neck', 0, -0.11)
  const skull = bone(head, 'rig_head', 0, 0)
  const eye = bone(head, 'rig_left_eye', 0.03, 0.033, 0.041)
  const other = bone(head, 'rig_right_eye', -0.03, 0.033, 0.041)
  head.updateMatrixWorld()
  const rig = new Skeleton([fixed, collar, skull, eye, other])
  const skin = mesh(head, rig, 'skin', ['blink', 'smile', 'jaw'])
  const folds = mesh(head, rig, 'smile_folds', ['smile'])
  const cornea = mesh(head, rig, 'cornea_left')
  return { body, head, driver, neck, left, face, lashes, clothing, fixed, collar, eye, skin, folds, cornea }
}

const position = (b: Bone) => b.getWorldPosition(new Vector3())

describe('Studio portrait attachment', () => {
  it('uses the bind pose even when joining a walking, rotated or scaled actor', () => {
    const { body, head, driver, left, eye, fixed, collar } = pair()
    body.position.set(2, 0.5, -2)
    body.rotation.y = 0.3
    body.scale.setScalar(0.92)
    driver.rotation.set(-0.1, 0.34, 0.27)
    const rig = attachPortrait(body, head)
    expect(rig.scale).toBeCloseTo(0.058 / 0.06)
    expect(rig.height).toBeCloseTo(1.6)
    expect(position(left).distanceTo(position(eye))).toBeLessThan(1e-6)
    const torso = position(fixed),
      neck = position(collar)
    driver.rotateY(-0.44)
    rig.update()
    expect(position(fixed).distanceTo(torso)).toBeLessThan(1e-6)
    expect(position(collar).distanceTo(neck)).toBeLessThan(1e-6)
    expect(position(left).distanceTo(position(eye))).toBeLessThan(1e-6)
    expect(eye.quaternion.w).toBeCloseTo(1)
  })

  it('drives all matching shapes from final weights, including closures and canonical visemes', () => {
    const { body, head, face, folds, skin, eye } = pair()
    const rig = attachPortrait(body, head)
    const values = face.morphTargetInfluences!
    values.splice(0, values.length, 0.95, 0.6, 0.2, 0.5, 1, 0, 0, 0, 1)
    rig.update()
    expect(skin.morphTargetInfluences).toEqual([0.95, 0.4, 0.79])
    expect(folds.morphTargetInfluences).toEqual([0.4])
    expect(folds.material.opacity).toBeCloseTo(0.4)
    expect(eye.rotation.x).toBeCloseTo(-0.11)
    values[5] = 1
    rig.update()
    expect(skin.morphTargetInfluences![2]).toBe(0)
    values[5] = 0
    values[6] = 1
    rig.update()
    expect(skin.morphTargetInfluences![2]).toBe(0)
    values[6] = values[4] = 0
    values[7] = 1
    rig.update()
    expect(skin.morphTargetInfluences![2]).toBeCloseTo(0.55)
  })

  it('inherits gaze independently of head turns and limits manual overrides', () => {
    const { body, head, driver, left, eye, skin } = pair()
    const rig = attachPortrait(body, head)
    driver.rotateY(0.68)
    left.rotateY(-0.13)
    rig.update()
    expect(eye.rotation.y).toBeCloseTo(-0.13)
    rig.update({ gazeX: 14, blink: 3, smile: NaN, jaw: -0.4 })
    expect(eye.rotation.y).toBeCloseTo(0.38)
    expect(skin.morphTargetInfluences).toEqual([1, 0, 0])
  })

  it('restores source geometry, materials and visibility on detach and allows a second bind', () => {
    const { body, head, face, lashes, clothing, skin, cornea } = pair()
    const { material, geometry } = skin
    const orm = new Texture()
    const disposed = vi.spyOn(orm, 'dispose')
    const rig = attachPortrait(body, head, { orm, skinGain: [1.5, 1, 1.1] })
    expect(face.visible).toBe(false)
    expect(clothing.visible).toBe(true)
    expect(skin.material.color.r).toBe(1.5)
    expect(skin.material.roughnessMap).not.toBe(orm)
    expect(skin.material.roughnessMap?.flipY).toBe(false)
    expect(cornea.material.blending).toBe(AdditiveBlending)
    expect(cornea.material.depthWrite).toBe(false)
    expect(skin.geometry.attributes.position.getY(1)).toBeCloseTo(-0.25)
    expect(skin.geometry.attributes.position.getY(2)).toBeCloseTo(-0.22)
    expect(geometry.attributes.position.getY(1)).toBeCloseTo(-0.21)
    rig.update({ smile: 1 })
    rig.dispose()
    rig.dispose()
    rig.update({ jaw: 1 })
    expect(head.parent).toBeNull()
    expect(lashes.visible).toBe(false)
    expect(face.visible).toBe(true)
    expect(skin.material).toBe(material)
    expect(skin.geometry).toBe(geometry)
    expect(skin.morphTargetInfluences).toEqual([0, 0, 0])
    expect(disposed).not.toHaveBeenCalled()
    const next = attachPortrait(body, head, { orm, quality: 'light' })
    expect(skin.material.roughnessMap).toBeNull()
    next.dispose()
  })

  it('rejects incompatible inputs before modifying either model', () => {
    const { head, body, face, eye, skin } = pair()
    expect(() => attachPortrait(new Group(), head)).toThrow(/June/)
    expect(() => attachPortrait(body, new Group())).toThrow(/V4/)
    eye.name = 'custom'
    const { geometry } = skin
    expect(() => attachPortrait(body, head)).toThrow(/rig_left_eye/)
    expect(head.parent).toBeNull()
    expect(face.visible).toBe(true)
    expect(skin.geometry).toBe(geometry)
  })
})
