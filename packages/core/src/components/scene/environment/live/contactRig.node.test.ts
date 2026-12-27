import { readFileSync } from 'node:fs'
import { Group, Quaternion, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { loadBody } from '../../../../../../engine/src/motion/testing'
import { turnToFront } from '../../avatar/headLocate'
import { handcraftClips } from '../../../studio/handcraft'
import {
  createContactRig,
  installContactGestures,
  loadContactGestures,
  type ContactCue,
  type ContactGesture
} from './contactRig'

const source = readFileSync(new URL('../../../../../../../assets/animations/handcraft-grips.glb', import.meta.url))
const bank = Uint8Array.from(source).buffer
installContactGestures(bank)
const grips: ContactGesture[] = ['Handle', 'Cup', 'Pinch', 'ReceiveRing', 'OfferRing', 'HelpLift']
const gestures: ContactGesture[] = ['Point', 'Wave', 'Beckon', 'Approve', 'Fidget']

it('keeps the Handcraft attribution and both sides of all world gestures', () => {
  const json = JSON.parse(source.toString('utf8', 20, 20 + source.readUInt32LE(12)))
  expect(json.asset.copyright).toContain('Copyright (c) 2026 Kevin Ngo')
  expect(json.asset.copyright).toContain('MIT License')
  const names = handcraftClips(bank).map((c) => c.name)
  expect(names.sort()).toEqual([...grips, ...gestures].flatMap((name) => [name + '_l', name + '_r']).sort())
})

describe.each([
  'rocketbox/Female_Adult_01.hd.glb',
  'rocketbox/Male_Adult_13.hd.glb',
  'rocketbox/Business_Male_01.low.glb',
  '25-1-3_CI_model_female_Cara.hd.glb'
])('%s', (file) => {
  it('tracks a moving grip in world space, preserves arm lengths and restores the animated pose', async () => {
    const { root } = await loadBody('avatars/' + file)
    turnToFront(root)
    const actor = new Group()
    actor.position.set(4.27, 1.21, -5.69)
    actor.scale.setScalar(0.82)
    actor.rotation.y = 1.41
    actor.add(root)
    const rig = createContactRig(root)
    for (const hand of ['Left', 'Right'] as const) {
      const sign = hand === 'Left' ? 1 : -1
      const prefix = 'Bip01_' + hand[0] + '_'
      const bone = (biped: string, rpm: string) =>
        (root.getObjectByName(prefix + biped) ?? root.getObjectByName(hand + rpm))!
      const upper = bone('UpperArm', 'Arm'),
        lower = bone('Forearm', 'ForeArm'),
        wrist = bone('Hand', 'Hand')
      const finger = bone('Finger11', 'HandIndex2')
      const shoulder = upper.getWorldPosition(new Vector3())
      const a = lower.getWorldPosition(new Vector3()).distanceTo(shoulder)
      const b = wrist.getWorldPosition(new Vector3()).distanceTo(lower.getWorldPosition(new Vector3()))
      const joints = [upper, lower, wrist, finger]
      upper.rotateZ(0.26)
      lower.rotateZ(0.31)
      wrist.rotateX(-0.12)
      finger.rotateY(0.17)
      const saved = joints.map((node) => node.quaternion.clone())
      const facing = actor.getWorldQuaternion(new Quaternion())
      const point = new Vector3()
      for (const gesture of grips) {
        const q = new Quaternion()
        for (let i = 0; i <= 20; i++) {
          rig.restore()
          const p = i / 20
          const goal = new Vector3(sign * 0.058 * Math.sin(p * Math.PI), -0.24 + p * 0.17, 0.265 + 0.115 * p)
            .applyQuaternion(facing)
            .add(shoulder)
          rig.apply({ hand, target: goal.toArray(), gesture, progress: p, grip: 1, weight: 1 })
          expect(rig.contactPoint(hand, point)).toBe(point)
          expect(point.distanceTo(goal)).toBeLessThan(0.0001)
          expect(lower.getWorldPosition(point).distanceTo(shoulder)).toBeCloseTo(a, 5)
          expect(wrist.getWorldPosition(point).distanceTo(lower.getWorldPosition(new Vector3()))).toBeCloseTo(b, 5)
          if (!i) q.copy(finger.quaternion)
          else expect(q.angleTo(finger.quaternion)).toBeLessThan(0.001)
        }
        rig.restore()
        expect(joints.map((n) => n.quaternion.toArray())).toEqual(saved.map((q) => q.toArray()))
      }
      const cue: ContactCue = { hand, gesture: 'Handle', target: [18, -10, 5], progress: 0.45, weight: 1, grip: 0 }
      rig.apply(cue)
      expect(wrist.getWorldPosition(point).distanceTo(shoulder)).toBeCloseTo(a + b, 3)
      const open = finger.quaternion.clone()
      rig.apply({ ...cue, grip: 1 })
      expect(finger.quaternion.angleTo(open)).toBeGreaterThan(0.5)
      rig.restore()
      for (const gesture of gestures) {
        rig.fingers({ hand, gesture, weight: 1, progress: 0.5, grip: 0 })
        expect(wrist.quaternion.equals(saved[2])).toBe(true)
        expect(finger.quaternion.angleTo(saved[3])).toBeGreaterThan(0.02)
        rig.restore()
        expect(finger.quaternion.equals(saved[3])).toBe(true)
      }
    }
  })
})

it('accepts the embedding app’s asset URL, shares concurrent loads and retries a failed fetch', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response(bank))
  vi.stubGlobal('fetch', request)
  try {
    const url = '/places/quay/handcraft-grips.glb'
    await Promise.all([loadContactGestures(url), loadContactGestures(url)])
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(url, { mode: 'same-origin' })
    await loadContactGestures(url)
    await loadContactGestures(url)
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
})
