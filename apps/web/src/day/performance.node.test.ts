import { expect, it } from 'vitest'
import { AnimationMixer, Bone, Group, Vector3 } from 'three'
import type { Body } from '../live/stage.mjs'
import { performer } from '../live/performance.mjs'

// Synthetic skeleton isolates the direction cue from the underlying motion clips.
it('directs listening eyes and brows, then opens the mouth on the answer', () => {
  const a = new Group()
  new Group().add(a)
  const head = Object.assign(new Bone(), { morphTargetInfluences: new Array<number>(67).fill(0) })
  a.add(head)
  const act = { setEffectiveWeight: () => {}, getClip: () => ({ duration: 1 }), time: 0 }
  const body = {
    a,
    at: (key: string) => new Vector3(key === 'LEye' ? 0.03 : -0.03, 1.55, 0.02),
    bone: () => head,
    mixer: new AnimationMixer(a),
    act: { walk: act, listen: act, talk: act },
    stride: 1
  }
  const perform = performer(body as unknown as Body, { id: 'supper' })
  function pose(listen: boolean, speak = false) {
    const line = speak
      ? { start: 0, end: 2, text: 'Yes', ipa: [[0.4, 'a', 0.24] as [number, string, number]] }
      : undefined
    perform(0.2, 0, line, 0.45, listen, { weight: 0, distance: 0 })
    const m = head.morphTargetInfluences
    return { gaze: m[29], brow: m[17], mouth: m[10], nod: head.quaternion.x }
  }
  const rest = pose(false),
    listen = pose(true),
    answer = pose(false, true)
  expect(listen.gaze).toBeGreaterThan(rest.gaze)
  expect(listen.brow).toBeGreaterThan(rest.brow)
  expect(listen.nod).not.toBeCloseTo(rest.nod, 3)
  expect(listen.mouth).toBe(0)
  expect(answer.mouth).toBeGreaterThan(0.5)
})
