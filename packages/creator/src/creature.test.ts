import { describe, expect, it } from 'vitest'
import { Box3, Scene, SkinnedMesh, Vector3 } from 'three'
import { starter } from './recipes'
import { creatures as species, hasWings } from './types'
import { buildCreature, creatureClips, poseCreature } from './creature'

function rig(family: (typeof species)[number]) {
  const scene = new Scene()
  const recipe = starter(family)
  scene.userData.avatarWorkshop = recipe
  buildCreature(scene, recipe)
  return scene
}

describe.each(species)('%s', (family) => {
  it('articulates four weight-bearing limbs and carries both eye pivots on the head', () => {
    const scene = rig(family),
      skin = scene.getObjectByName('Body') as SkinnedMesh
    const weighted = new Set<string>()
    scene.traverse((node) => {
      if (!(node instanceof SkinnedMesh)) return
      const { skinWeight, skinIndex, normal, position } = node.geometry.attributes
      const v = new Vector3()
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(v.fromBufferAttribute(normal, i).length() - 1) > 1e-4)
          throw new Error(node.name + ' invalid normal')
        let total = 0
        for (let j = 0; j < 4; j++) {
          const amount = skinWeight.getComponent(i, j)
          total += amount
          if (amount > 0.35) weighted.add(node.skeleton.bones[skinIndex.getComponent(i, j)].name)
        }
        if (Math.abs(total - 1) > 1e-6) throw new Error(node.name + ' invalid weights')
      }
    })
    expect(new Box3().setFromObject(skin, true).min.y).toBeCloseTo(0, 5)
    for (const side of ['Left', 'Right']) {
      for (const kind of ['Front', 'Rear'])
        for (const link of ['Upper', 'Lower', 'Paw', 'Toes']) expect(weighted.has(side + kind + link)).toBe(true)
      expect(scene.getObjectByName(side + 'Eye')!.parent?.name).toBe('Head')
      expect(weighted.has(side + 'Ear')).toBe(true)
    }
    for (const joint of ['Tail', 'TailMid', 'TailTip']) expect(weighted.has(joint)).toBe(true)
  })

  it('plants two diagonal or adjacent paws without floor drift throughout a step', () => {
    const scene = rig(family),
      p = new Vector3()
    const lifts = new Set<string>()
    for (let step = 0; step < 48; step++) {
      poseCreature(scene, step / 40, 'walk', 'neutral')
      let contacts = 0
      for (const side of ['Left', 'Right'])
        for (const leg of ['Front', 'Rear']) {
          const name = side + leg + 'Paw'
          scene.getObjectByName(name)!.getWorldPosition(p)
          expect(p.y).toBeGreaterThanOrEqual(0.145 - 1e-6)
          if (p.y > 0.22) lifts.add(name)
          if (Math.abs(p.y - 0.145) < 1e-6) contacts++
        }
      expect(contacts).toBeGreaterThanOrEqual(2)
      expect(new Box3().setFromObject(scene.getObjectByName('Body')!, true).min.y).toBeCloseTo(0, 5)
    }
    expect(lifts.size).toBe(4)
  })

  it('raises a paw for greetings, blinks, talks and returns to rest after sampling clips', () => {
    const scene = rig(family)
    poseCreature(scene, 1.5, 'wave', 'blink')
    expect(scene.getObjectByName('RightFrontPaw')!.getWorldPosition(new Vector3()).y).toBeGreaterThan(0.37)
    const eyes = scene.getObjectByName('Eyes') as SkinnedMesh
    expect(eyes.morphTargetInfluences![eyes.morphTargetDictionary!.eyeBlinkLeft]).toBe(1)
    poseCreature(scene, 0.31, 'idle', 'talk')
    const mouth = scene.getObjectByName('Expression') as SkinnedMesh
    expect(mouth.morphTargetInfluences![mouth.morphTargetDictionary!.jawOpen]).toBeGreaterThan(0.2)
    const clips = creatureClips(scene)
    expect(clips.map((c) => c.name).sort()).toEqual(
      hasWings(family) ? ['Fly', 'Idle', 'Talk', 'Walk', 'Wave'] : ['Idle', 'Talk', 'Walk', 'Wave']
    )
    for (const clip of clips)
      for (const track of clip.tracks) {
        expect(track.validate()).toBe(true)
        const n = track.getValueSize()
        for (let i = 0; i < n; i++) expect(track.values[i]).toBeCloseTo(track.values[track.values.length - n + i], 4)
      }
    expect(mouth.morphTargetInfluences!.every((x) => x === 0)).toBe(true)
    expect(scene.getObjectByName('RightFrontPaw')!.getWorldPosition(new Vector3()).y).toBeCloseTo(0.145)
  })
})

it.each(['griffin', 'dragon'] as const)(
  'extends both %s wings in flight with separate elbow and wrist rotations',
  (family) => {
    const scene = rig(family),
      wings = scene.getObjectByName('Wings') as SkinnedMesh
    const span = () => new Box3().setFromObject(wings, true).getSize(new Vector3()).x
    const folded = span()
    poseCreature(scene, 0.125, 'fly', 'neutral')
    expect(span()).toBeGreaterThan(folded * 2)
    for (const side of ['Left', 'Right']) {
      const elbow = scene.getObjectByName(side + 'WingElbow')!,
        wrist = scene.getObjectByName(side + 'WingWrist')!
      expect(wrist.parent).toBe(elbow)
      expect(wrist.quaternion.angleTo(elbow.quaternion)).toBeGreaterThan(0.1)
    }
  }
)

it('distinguishes the silhouettes of horns, antlers and tabby ears', () => {
  const heads = ['cat', 'dragon', 'stag'] as const
  const height = heads.map((family) => new Box3().setFromObject(rig(family).getObjectByName('Face')!, true).max.y)
  expect(height[0]).toBeLessThan(1.51)
  expect(height[1]).toBeGreaterThan(height[0] + 0.07)
  expect(height[2]).toBeGreaterThan(height[1] + 0.1)
})
it('drives the upright tabby tail and the stag prance differently from the wolf', () => {
  const moves = ['cat', 'wolf', 'stag'] as const
  const samples = moves.map((family) => {
    const scene = rig(family)
    poseCreature(scene, 0.9, 'walk', 'neutral')
    const toe = scene.getObjectByName('LeftFrontPaw')!.getWorldPosition(new Vector3())
    const tip = scene.getObjectByName('TailTip')!.getWorldPosition(new Vector3())
    return { toe, tip }
  })
  expect(samples[0].tip.y).toBeGreaterThan(1)
  expect(samples[2].tip.z).toBeGreaterThan(-0.84)
  expect(samples[2].toe.y).toBeGreaterThan(samples[1].toe.y + 0.04)
  expect(samples[0].toe.y).toBeLessThan(samples[1].toe.y)
})
