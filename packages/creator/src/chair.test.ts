import { Box3, Vector3, SkinnedMesh } from 'three'
import { describe, expect, it } from 'vitest'
import { createAvatar, disposeAvatar, starter, poseAvatar, animationClips } from './index'

describe('Seated Workshop avatars', () => {
  it.each([-100, 0, 100])('supports body and rig dimensions at %i', (build) => {
    const avatar = createAvatar({
      ...starter('person'),
      build,
      height: build,
      hips: build,
      shoulders: build,
      seated: true
    })
    const scale = 1 + build * 0.0015
    const at = (name: string) => avatar.getObjectByName(name)!.getWorldPosition(new Vector3()).divideScalar(scale)
    const bounds = (name: string) => new Box3().setFromObject(avatar.getObjectByName(name)!, true)
    try {
      expect(bounds('Wheels').min.y).toBeCloseTo(0, 6)
      expect(bounds('Footwear').min.y / scale).toBeCloseTo(0.062, 3)
      const mesh = avatar.getObjectByName('Chair') as SkinnedMesh
      const plate = new Box3()
      const vertex = new Vector3()
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld)
        if (vertex.y < 0.063 * scale) plate.expandByPoint(vertex)
      }
      expect(plate.max.x).toBeGreaterThan(bounds('Footwear').max.x)
      expect(plate.max.z).toBeGreaterThan(bounds('Footwear').max.z)
      const feet = at('LeftFoot')
      for (const action of ['idle', 'wave', 'walk', 'rest'] as const) {
        poseAvatar(avatar, 1.5, action)
        expect(at('LeftFoot').distanceTo(feet)).toBeLessThan(1e-6)
        expect(at('LeftLeg').z - at('LeftUpLeg').z).toBeGreaterThan(0.34)
        expect(at('LeftLeg').y - at('LeftFoot').y).toBeGreaterThan(0.33)
        if (action === 'wave') expect(at('RightHand').y).toBeGreaterThan(1.06)
      }
      const hands = []
      for (let i = 0; i < 36; i++) {
        poseAvatar(avatar, i / 30, 'walk')
        const wheel = at('WheelLeft'),
          wrist = at('LeftHand')
        expect(wrist.distanceTo(wheel)).toBeGreaterThan(0.282)
        expect(wrist.x).toBeGreaterThan(wheel.x + 0.04)
        hands.push(wrist)
      }
      expect(hands[18].z - hands[0].z).toBeGreaterThan(0.22)
      expect(hands[27].x - hands[9].x).toBeGreaterThan(0.02)
    } finally {
      disposeAvatar(avatar)
    }
  })
  it('exports seated rest and rolling wheel channels, then resets for subsequent use', () => {
    const avatar = createAvatar({ ...starter('elf'), seated: true })
    try {
      const hand = avatar.getObjectByName('RightHand')!
      const rest = hand.getWorldPosition(new Vector3())
      poseAvatar(avatar, 0.3, 'walk')
      const clips = animationClips(avatar)
      const roll = clips.find((c) => c.name === 'Roll')!
      expect(clips.some((c) => c.name === 'Walk')).toBe(false)
      for (const name of ['WheelLeft', 'WheelRight', 'CasterLeft', 'CasterRight']) {
        const channel = roll.tracks.find((t) => t.name === name + '.quaternion')!
        expect(channel.validate()).toBe(true)
        expect(avatar.getObjectByName(name)!.rotation.x).toBeCloseTo(0)
      }
      expect(rest.distanceTo(hand.getWorldPosition(new Vector3()))).toBeLessThan(0.00001)
    } finally {
      disposeAvatar(avatar)
    }
  })
})
