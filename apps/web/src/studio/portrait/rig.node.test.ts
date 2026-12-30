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
import { attachPortrait, portraitVisemes } from './rig'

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

// A synthetic V4 mouth section, in metres. Opposite lip edges can occupy
// the same bind-space height and still need different movement.
function speechPair() {
  const models = pair()
  const { skin, face, head } = models
  const tongue = mesh(head, skin.skeleton, 'tongue', ['blink', 'smile', 'jaw'])
  const teeth = mesh(head, skin.skeleton, 'teeth', ['blink', 'smile', 'jaw'])
  const gums = mesh(head, skin.skeleton, 'gums', ['blink', 'smile', 'jaw'])
  function relative(part: SkinnedMesh, xyz: number[], drop: number[]) {
    const g = part.geometry
    g.setAttribute('position', new Float32BufferAttribute(xyz, 3))
    const zero = () => new Float32BufferAttribute(new Float32Array(xyz.length), 3)
    g.morphTargetsRelative = true
    g.morphAttributes.position = [
      zero(),
      zero(),
      new Float32BufferAttribute(
        drop.flatMap((y) => [0, y, 0]),
        3
      )
    ]
    g.morphAttributes.normal = [zero(), zero(), zero()]
  }
  relative(
    skin,
    [0, -0.031, 0.071, 0, -0.031, 0.071, 0.015, -0.031, 0.067, -0.015, -0.031, 0.067, 0, 0.04, 0.06],
    [0, -0.018, -0.005, -0.005, 0]
  )
  relative(tongue, [0, -0.035, 0.059, 0, -0.03, 0.03, 0, -0.046, 0.06], [-0.013, -0.007, -0.013])
  face.morphTargetDictionary = Object.fromEntries(
    portraitVisemes.map((key, i) => ['AA_VI_' + i + '_' + (key === 'kk' ? 'KK' : key), i])
  )
  face.morphTargetInfluences = portraitVisemes.map(() => 0)
  return { ...models, tongue, teeth, gums }
}

describe('Foundry speech', () => {
  it('matches all 15 live input channels to distinct auditions and clears old articulation', () => {
    const { body, head, face, skin, tongue } = speechPair()
    const rig = attachPortrait(body, head)
    const combined = () => [...skin.morphTargetInfluences!, ...tongue.morphTargetInfluences!]
    const poses = new Set<string>()
    for (const [i, viseme] of portraitVisemes.entries()) {
      face.morphTargetInfluences!.fill(0)
      face.morphTargetInfluences![i] = 1
      rig.update()
      const live = combined()
      expect(live.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)).toBe(true)
      poses.add(JSON.stringify(live))
      face.morphTargetInfluences!.fill(0)
      rig.update({ viseme, jaw: 0 })
      expect(combined()).toEqual(live)
      rig.update()
      expect(combined().every((n) => n === 0)).toBe(true)
    }
    expect(poses.size).toBe(15)
    rig.dispose()
  })

  it('distinguishes the upper and lower lips and confines movement to the mouth', () => {
    const { body, head, skin, tongue } = speechPair()
    const rig = attachPortrait(body, head)
    const lip = (name: string) => skin.geometry.morphAttributes.position![skin.morphTargetDictionary![name]]
    expect(lip('lipRound').getX(2)).toBeLessThan(0)
    expect(lip('lipRound').getX(3)).toBeCloseTo(-lip('lipRound').getX(2))
    expect(lip('lipRound').getZ(0)).toBeGreaterThan(0.004)
    expect(lip('lipWide').getX(2)).toBeGreaterThan(0)
    expect(lip('lipBite').getY(0)).toBeGreaterThan(lip('lipBite').getY(1))
    expect(lip('lipBite').getZ(1)).toBeLessThan(0)
    for (const name of ['lipRound', 'lipWide', 'lipSeal', 'lipBite']) {
      expect(new Vector3().fromBufferAttribute(lip(name), 4).length()).toBe(0)
    }
    const tip = tongue.geometry.morphAttributes.position![tongue.morphTargetDictionary!.tongueTip]
    expect(tip.getZ(0)).toBeGreaterThan(0.01)
    expect(tip.getZ(1)).toBe(0)
    expect(tip.getZ(2)).toBe(0)
    rig.dispose()
  })

  it('keeps contact on mixed PP, then returns to the current vowel without delayed release', () => {
    const { body, head, face, skin, tongue } = speechPair()
    const rig = attachPortrait(body, head)
    const value = (name: string) => skin.morphTargetInfluences![skin.morphTargetDictionary![name]]
    face.morphTargetInfluences![portraitVisemes.indexOf('U')] = 0.75
    face.morphTargetInfluences![portraitVisemes.indexOf('PP')] = 1
    rig.update({ smile: 1 })
    expect(value('jaw')).toBe(0)
    expect(value('smile')).toBe(0)
    expect(value('lipRound')).toBe(0)
    expect(value('lipSeal')).toBe(1)
    face.morphTargetInfluences![portraitVisemes.indexOf('PP')] = 0
    rig.update()
    expect(value('lipRound')).toBe(0.75)
    rig.update({ jaw: 0 })
    expect(value('lipRound')).toBe(0)
    expect(tongue.morphTargetInfluences!.every((x) => x === 0)).toBe(true)
    rig.update()
    expect(value('lipRound')).toBe(0.75)
    rig.dispose()
  })

  it('keeps source geometry and oral materials untouched across repeated attachments', () => {
    const { head, body, skin, tongue, teeth, gums } = speechPair()
    const sources = [skin, tongue, teeth, gums].map(
      ({ geometry, material, morphTargetDictionary, morphTargetInfluences }) => ({
        geometry,
        material,
        morphTargetDictionary,
        morphTargetInfluences
      })
    )
    for (let i = 0; i < 2; i++) {
      const rig = attachPortrait(body, head)
      expect(skin.geometry.morphAttributes.position).toHaveLength(7)
      expect(skin.geometry.morphAttributes.normal).toHaveLength(7)
      expect(tongue.geometry.morphAttributes.position).toHaveLength(6)
      expect(tongue.material.color.r).toBeLessThan(teeth.material.color.r)
      expect(gums.material.color.r).toBeLessThan(tongue.material.color.r)
      rig.update({ viseme: 'TH' })
      rig.dispose()
      for (const [index, part] of [skin, tongue, teeth, gums].entries()) {
        const src = sources[index]
        expect(part.geometry).toBe(src.geometry)
        expect(part.material).toBe(src.material)
        expect(part.morphTargetDictionary).toBe(src.morphTargetDictionary)
        expect(part.morphTargetInfluences).toBe(src.morphTargetInfluences)
        expect(part.morphTargetInfluences!.every((x) => x === 0)).toBe(true)
      }
    }
  })
})
