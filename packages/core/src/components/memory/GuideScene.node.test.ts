import { readFileSync } from 'node:fs'
import { Mesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'

import { loadBody, loadClips } from '../../../../engine/src/motion/testing'
import { AvatarOptions } from '../scene/avatar/AvatarOptions'
import { columns, guideFrame, guideFrames, tile } from './guideFrames'
import { GuideSpeech, guideRig } from './GuideSceneRig'

describe('private conversation guide layer', () => {
  it.each([
    ['oscar', AvatarOptions['Rocketbox Male 07 Navy']],
    ['june', AvatarOptions['Rocketbox Female 07']],
    ['iris', AvatarOptions['Rocketbox Female 02']]
  ] as const)('keeps both eyes of %s inside the guide layer as the room resizes', async (guide, source) => {
    const { root } = await loadBody(source.slice('/assets/'.length), { face: true })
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
    // Even with reduced motion the real mouth morphs must follow the voice,
    // without moving the head, hands or retaining a vowel after stop.
    const levels = () => {
      const weights: number[] = []
      root.traverse((mesh) => {
        if (!(mesh instanceof Mesh)) return
        const slot = mesh.morphTargetDictionary?.AA_VI_10_aa
        if (slot !== undefined) weights.push(mesh.morphTargetInfluences![slot])
      })
      return Math.max(...weights)
    }
    speech.set(true, 'A paper plate.', 0)
    actor.pose(40, 0.04, speech, true)
    const frozen = hand.getWorldPosition(new Vector3())
    expect(levels()).toBeGreaterThan(0)
    speech.set(false, '', 80)
    speech.listening = true
    actor.pose(80, 0.04, speech, true)
    expect(levels()).toBe(0)
    expect(frozen.distanceTo(hand.getWorldPosition(new Vector3()))).toBeLessThan(1e-6)
    for (let frame = 0; frame < 24; frame++) actor.pose(120 + 40 * frame, 0.04, speech, false)
    expect(frozen.distanceTo(hand.getWorldPosition(new Vector3()))).toBeGreaterThan(0.005)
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

  it('uses UTF-16 offsets inside punctuation and ignores duplicate and stale boundaries', () => {
    const speech = new GuideSpeech()
    const phrase = 'A 🥣 “paper” plate'
    speech.set(true, phrase, 0)
    const offset = phrase.indexOf('paper')
    speech.boundary(offset, 1950)
    expect(speech.mouth('june', 1970)['viseme:PP']).toBe(1)
    const expected = speech.mouth('june', 2070)
    speech.boundary(0, 2010)
    speech.boundary(offset, 2040)
    expect(speech.mouth('june', 2070)).toEqual(expected)
  })

  it('paces an untimed browser voice at its requested rate and preserves punctuation pauses', () => {
    const speech = new GuideSpeech()
    speech.set(true, 'A. Paper.', 0, 2)
    expect(speech.mouth('iris', 20)['viseme:aa']).toBeGreaterThan(0)
    expect(speech.mouth('iris', 140)).toEqual({})
    expect(speech.mouth('iris', 220)['viseme:PP']).toBe(1)
  })

  it.each(['oscar', 'june', 'iris'] as const)('follows the outgoing PCM for %s on both renderers', (guide) => {
    const speech = new GuideSpeech()
    speech.set(true, 'A paper.', 0, 1.5, 2)
    let level = 1
    let seconds = 0.15
    speech.energy = () => level
    speech.position = () => seconds
    expect(guideFrame(guide, speech, 10000, true)).toBe('aa')
    // The audio clock stays authoritative even if the UI stalls.
    seconds = 0.78
    expect(speech.mouth(guide, 25000)['viseme:PP']).toBe(1)
    expect(guideFrame(guide, speech, 25000, false)).toBe('PP')
    level = 0
    expect(speech.mouth(guide, 25040)).toEqual({})
    expect(guideFrame(guide, speech, 25040, false)).toBe('rest')
    speech.set(false, '', 25080)
    speech.listening = true
    expect(guideFrame(guide, speech, 0, false)).toBe('listen')
    expect(guideFrame(guide, speech, 1700, true)).toBe('rest')
    speech.listening = false
    speech.thinking = true
    expect(guideFrame(guide, speech, 0, false)).toBe('think')
    // VP8X extended WebP stores width and height minus one as 24-bit integers.
    const file = new URL('../../../../../assets/avatars/guide-frames-01/' + guide + '.webp', import.meta.url)
    const header = readFileSync(file)
    expect(header.toString('ascii', 8, 16)).toBe('WEBPVP8X')
    expect(header.readUIntLE(24, 3) + 1).toBe(columns * tile.width)
    expect(header.readUIntLE(27, 3) + 1).toBe((guideFrames.length / columns) * tile.height)
  })
})
