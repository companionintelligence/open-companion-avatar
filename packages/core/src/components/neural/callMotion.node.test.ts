import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { loadBody, loadClips } from '../../../../engine/src/motion/testing'
import { createCallMotion, bodyFiles } from './callMotion'

describe('call body', () => {
  it('never binds a photograph or arbitrary name to a guessed skeleton', () => {
    for (const name of ['orb:mara', 'orb:custom', 'orb:../jane']) expect(() => bodyFiles(name)).toThrow()
  })

  it.each(['jane', 'sasha', 'john', 'jack'])('blends speech, greeting and rest on %s', async (actor) => {
    const { files } = bodyFiles('orb:' + actor)
    const { root } = await loadBody(files[0].slice('/assets/'.length))
    const { animations } = await loadClips(files[1].slice('/assets/'.length))
    const head = root.getObjectByName('Bip01_Head')!
    const hands = ['Bip01_R_Hand', 'Bip01_L_Hand'].map((name) => root.getObjectByName(name)!)
    const point = new Vector3()
    const handHeight = () => Math.max(...hands.map((hand) => hand.getWorldPosition(point).y))
    const start = head.quaternion.clone().normalize()
    const rig = createCallMotion(root, animations)
    const line = { startTime: 5, elapsed: 0, duration: 4, text: 'I can help.', reducedMotion: false }
    const maxHeight = (gesture?: 'wave') => {
      let top = 0
      for (let i = 0; i < 100; i++) {
        rig.frame(0.04, { ...line, elapsed: i * 0.04 }, gesture)
        top = Math.max(top, handHeight())
      }
      return top
    }
    rig.frame(0, null)
    const rest = handHeight()
    expect(rest).toBeLessThan(1)
    expect(maxHeight()).toBeGreaterThan(rest + 0.1)
    line.startTime += 5
    expect(maxHeight('wave')).toBeGreaterThan(1.65)
    line.startTime += 5
    line.text = 'Hello!'
    expect(maxHeight()).toBeGreaterThan(1.65)
    // An interrupt clears a greeting even while the hand is in the air.
    line.startTime += 5
    for (let i = 0; i < 40; i++) rig.frame(0.04, { ...line, elapsed: i * 0.04 })
    for (let i = 0; i < 25; i++) rig.frame(0.04, null)
    expect(handHeight()).toBeLessThan(1)
    line.startTime += 5
    line.reducedMotion = true
    expect(maxHeight('wave')).toBeCloseTo(rest)
    rig.dispose()
    expect(head.quaternion.clone().normalize().angleTo(start)).toBeLessThan(0.00001)
  })
})
