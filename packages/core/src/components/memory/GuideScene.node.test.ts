import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'

import { loadBody, loadClips } from '../../../../engine/src/motion/testing'
import { AvatarOptions } from '../scene/avatar/AvatarOptions'
import { GuideSpeech, guideRig } from './GuideSceneRig'

describe('private conversation guide layer', () => {
  it.each([
    ['oscar', AvatarOptions['Rocketbox Male 07 Navy']],
    ['june', AvatarOptions['Rocketbox Female 07']],
    ['iris', AvatarOptions['Rocketbox Female 02']]
  ] as const)('keeps both eyes of %s inside the guide layer as the room resizes', async (guide, source) => {
    const { root } = await loadBody(source.slice('/assets/'.length))
    const clips = await loadClips(
      'animations/rocketbox/rocketbox-anims-' + (guide === 'oscar' ? 'male' : 'female') + '.glb'
    )
    const actor = guideRig(guide, root, clips)
    const speech = new GuideSpeech()
    const eyes = ['LEye', 'REye'].map((name) => root.getObjectByName('Bip01_' + name)!)
    const hand = root.getObjectByName('Bip01_L_Hand')!
    const initial = hand.getWorldPosition(new Vector3())
    let travel = 0
    for (const [width, height] of [
      [680, 310],
      [320, 224],
      [300, 340]
    ]) {
      actor.resize((width * 0.42) / height)
      actor.camera.updateMatrixWorld()
      speech.set(true, 'Please put the paint by the table.', 0)
      for (let frame = 0; frame < 120; frame++) {
        if (frame === 90) speech.set(false, '', frame * 40)
        actor.pose(frame * 40, 0.04, speech, false)
        root.updateMatrixWorld(true)
        travel = Math.max(travel, initial.distanceTo(hand.getWorldPosition(new Vector3())))
        for (const eye of eyes) {
          const pos = eye.getWorldPosition(new Vector3()).project(actor.camera)
          expect(Math.abs(pos.x)).toBeLessThan(0.7)
          expect(Math.abs(pos.y)).toBeLessThan(0.8)
          expect(pos.z).toBeGreaterThan(-1)
          expect(pos.z).toBeLessThan(1)
        }
      }
    }
    expect(travel).toBeGreaterThan(0.025)
  })

  it('resyncs to the current word, closes both lips and resets immediately on cancellation', () => {
    const speech = new GuideSpeech()
    speech.set(true, 'A paper plate.', 0)
    expect(speech.mouth('oscar', 40)['viseme:aa']).toBeGreaterThan(0)
    speech.boundary(2, 2300)
    const closure = speech.mouth('oscar', 2320)
    expect(closure['viseme:PP']).toBe(1)
    expect(closure['viseme:aa'] ?? 0).toBe(0)
    speech.set(false, '', 2320)
    expect(speech.mouth('oscar', 2320)).toEqual({})
    speech.set(true, '', 3000)
    expect(speech.mouth('june', 3070)['viseme:aa']).toBeGreaterThan(0)
  })
})
