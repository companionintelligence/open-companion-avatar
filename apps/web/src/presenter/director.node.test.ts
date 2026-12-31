import { readFileSync } from 'node:fs'
import { AnimationMixer, Group, Vector3 } from 'three'
import { expect, it, vi } from 'vitest'
import { loadBody, loadClips } from '../../../../packages/engine/src/motion/testing'
import { bipedBodyTracks } from '../../../../packages/core/src/components/scene/avatar/animationTrackBinding'
import { turnToFront } from '../../../../packages/core/src/components/scene/avatar/headLocate'
import {
  createContactRig,
  installContactGestures,
} from '../../../../packages/core/src/components/scene/environment/live/contactRig'
import { InteractionDirector, focusPresenter, gestureAt, planSpeechBeat } from './director'
import type { PresenterSession, Phase } from './session'

function rehearsal(text: string, duration = 2.8, beat?: ReturnType<typeof planSpeechBeat>) {
  const room: { phase: Phase } = { phase: 'Speaking' }
  const session = room as PresenterSession
  const clock = { currentTime: 0 }
  const line = { text, duration, startTime: 4, audioContext: clock, beat }
  const marks = {
    words: text.split(' '),
    wtimes: [10, 1200, 1900],
    wdurations: [150, 250, 300],
    revision: 1,
  }
  const speech = {
    getCurrentSpeechInfo: () => line,
    getSpeechTimings: vi.fn(() => marks),
  } as unknown as ReturnType<PresenterSession['speech']>['actions']
  const director = new InteractionDirector()
  const at = (t: number, reduced = false) => {
    clock.currentTime = line.startTime + t
    return director.step(session, speech, reduced)
  }
  return { at, room, session, line, marks, speech }
}

it('uses the playing word clock even after a frame stall and replans the next burst', () => {
  const { at, line, marks, speech } = rehearsal('Gold reels spin.')
  expect(at(0.7).hand).toBe(0)
  expect(at(0.98).gaze).toBeGreaterThan(at(0.98).hand)
  const beat = at(1.3)
  expect(beat.hand).toBeCloseTo(1)
  expect(beat.pitch).toBeGreaterThan(0)
  expect(at(1.3)).toEqual(beat)
  expect(at(2.2).gaze).toBe(0)
  expect(speech.getSpeechTimings).toHaveBeenCalledOnce()
  line.startTime = 8
  line.text = 'Which campaign decision?'
  marks.words = line.text.split(' ')
  marks.revision++
  expect(at(1.3).indication).toBe(false)
  expect(at(1.3).pitch).toBeLessThan(0)
  expect(at(3).hand).toBe(0)
})

it('bounds short phrases and degrades to text when word times are absent or damaged', () => {
  const { at, marks, line } = rehearsal('The console here.', 0.36)
  expect(at(0.16).hand).toBeCloseTo(0)
  marks.wtimes = [0, 3000, Number.NaN]
  line.startTime = 6
  line.duration = 2.8
  expect(at(1.4).hand).toBeCloseTo(-1)
  expect(at(1.4, true).hand).toBe(0)
})

it('isolates visitor selections by session and clears them on reduced motion or interruption', () => {
  const a = rehearsal('Here we are.')
  const b = rehearsal('Here we are.')
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  try {
    a.room.phase = b.room.phase = 'Ready'
    focusPresenter(a.session, 'tape')
    now.mockReturnValue(700)
    expect(a.at(0).hand).toBeGreaterThan(0.95)
    expect(b.at(0).hand).toBe(0)
    focusPresenter(a.session, 'visitor')
    expect(a.at(0).hand).toBe(0)
    focusPresenter(a.session, 'console')
    now.mockReturnValue(1400)
    expect(a.at(0).hand).toBeLessThan(-0.95)
    a.room.phase = 'Listening'
    expect(a.at(0).hand).toBe(0)
    a.room.phase = 'Speaking'
    expect(a.at(1.3).indication).toBe(false)
    focusPresenter(a.session, 'console')
    now.mockReturnValue(2000)
    expect(a.at(1.3, true).hand).toBe(0)
    expect(a.at(1.3).indication).toBe(false)
    a.room.phase = 'Ready'
    expect(a.at(1.3).hand).toBe(0)
  } finally {
    now.mockRestore()
  }
})

it('points while the voice tour waits for Qwen and cancels when that request stops', () => {
  const { room, session, at } = rehearsal('The console here.')
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  try {
    room.phase = 'Ready'
    focusPresenter(session, 'tape')
    room.phase = 'Thinking'
    now.mockReturnValue(700)
    expect(at(0).hand).toBeGreaterThan(0.95)
    room.phase = 'Ready'
    expect(at(0).hand).toBe(0)
    expect(at(0).gaze).toBe(0)
  } finally {
    now.mockRestore()
  }
})

function syllable(center: number, level = 14000) {
  return Int16Array.from({ length: 24000 * 2 }, (_, i) => {
    const t = i / 24000
    return level * Math.sin(360 * Math.PI * t) * Math.exp(-(((t - center) / 0.035) ** 2))
  })
}

it('moves the gesture with voiced emphasis on the same words without retiming the face', () => {
  const marks = {
    words: ['Try', 'another', 'one.'],
    wtimes: [0, 900, 1400],
    wdurations: [180, 250, 200],
    revision: 3,
    visemes: ['PP', 'aa', 'sil'],
    vtimes: [0, 800, 1300],
    vdurations: [800, 500, 700],
  }
  const original = structuredClone(marks)
  const text = 'Try another one.'
  const early = planSpeechBeat(text, syllable(0.89), marks)
  const late = planSpeechBeat(text, syllable(1.11), marks)
  expect(early.at).toBeCloseTo(0.89, 1)
  expect(late.at).toBeCloseTo(1.11, 1)
  expect(early.strength).toBeGreaterThan(0.9)
  expect(planSpeechBeat(text, syllable(0.89, 1400), marks).strength).toBeLessThan(0.5)
  expect(marks).toEqual(original)
  const a = rehearsal(text, 2, early)
  const b = rehearsal(text, 2, late)
  expect(Math.abs(a.at(early.at).hand)).toBeGreaterThan(Math.abs(b.at(early.at).hand))
  expect(a.at(late.at).pitch).toBeLessThan(b.at(late.at).pitch)
  expect(a.at(early.at)).toEqual(a.at(early.at))
  expect(a.at(early.at, true).hand).toBe(0)
  a.room.phase = 'Listening'
  expect(a.at(early.at).pitch).toBe(0)
  expect(a.at(early.at).hand).toBe(0)
})

it('ignores silent, short, constant, transient and distant samples and avoids adjacent duplicate beats', () => {
  const click = new Int16Array(48000)
  click[24000] = 32767
  for (const raw of [click, new Int16Array(48000), new Int16Array(48000).fill(12345), syllable(0.5), syllable(1).slice(0, 6400)]) {
    const beat = planSpeechBeat('Answer.', raw, null)
    expect(beat.strength).toBe(0)
    expect(Math.abs(rehearsal('Answer.', 2, beat).at(1).hand)).toBe(0)
  }
  const previous = -0.025
  const quick = syllable(0.41).slice(0, 20400)
  expect(planSpeechBeat('Answer.', quick, null, previous).strength).toBe(0)
  expect(planSpeechBeat('Answer.', quick, null).strength).toBeGreaterThan(0.85)
  const point = planSpeechBeat('Console.', new Int16Array(48000), null)
  expect(rehearsal('Console.', 2, point).at(1).hand).toBeLessThan(-0.95)
})

it.each(['Gold reels spin.', 'The console here.', 'My private studio.'])(
  'reaches a scaled, turned stage target without losing the underlying pose for %s',
  async (words) => {
    const { root } = await loadBody('avatars/rocketbox/Female_Adult_04.hd.glb')
    const { animations } = await loadClips('animations/rocketbox/rocketbox-anims-female.glb')
    const bank = readFileSync(new URL('../../../../assets/animations/handcraft-grips.glb', import.meta.url))
    installContactGestures(Uint8Array.from(bank).buffer)
    turnToFront(root)
    const parent = new Group()
    parent.position.set(0.44, 0.08, -2.16)
    parent.rotation.y = 1.23
    parent.scale.setScalar(0.68)
    parent.add(root)
    const hands = createContactRig(root)
    const mixer = new AnimationMixer(root)
    const talk = animations.find((a) => a.name === 'talk')!
    talk.tracks = bipedBodyTracks(talk.tracks)
    mixer.clipAction(talk).play()
    mixer.setTime(1.7)
    const beat = planSpeechBeat(words, syllable(1), null)
    const { at } = rehearsal(words, 2, beat)
    for (const mode of ['holo', 'flat'] as const) {
      const cue = gestureAt(at(beat.at), root, new Vector3(), mode)!
      const wrist = root.getObjectByName('Bip01_' + cue.hand[0] + '_Hand')!
      const before = wrist.getWorldPosition(new Vector3())
      hands.apply(cue)
      const tip = hands.contactPoint(cue.hand, new Vector3())!
      expect(tip.distanceTo(new Vector3(...cue.target))).toBeLessThan(0.03)
      expect(root.worldToLocal(wrist.getWorldPosition(new Vector3())).y).toBeGreaterThan(1)
      hands.restore()
      expect(wrist.getWorldPosition(new Vector3()).distanceTo(before)).toBeLessThan(1e-6)
    }
  },
)
