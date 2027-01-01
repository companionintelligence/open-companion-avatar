import { expect, test, vi } from 'vitest'
import { enableMotion, motionWave, type MotionRuntime } from './maraMotion'

function fixture() {
  const native = vi.fn(async () => ({
    lips: btoa('\0'.repeat(660 * 4)),
    motion: btoa('\0'.repeat(21200 * 4)),
  }))
  const original = vi.fn(async () => ({ lips: new Float32Array(6), motion: new Float32Array(1) }))
  const live: MotionRuntime = {
    quick: true,
    zero: 0,
    cost: 350,
    seen: { cost: 0 },
    talks: [],
    wave: vi.fn(),
    mouth: { ask: original },
  }
  return { native, original, live }
}

test('probe before switching, slice the requested lips and keep a warm local fallback', async () => {
  const { live, original, native } = fixture()
  await enableMotion(live, native)
  expect(live.cost).toBeLessThan(350)
  expect(live.seen.cost).toBe(live.cost)
  const ask = () =>
    live.mouth.ask(new Float32Array(70800), 25, 50, {
      cond: new Float32Array(6320),
      kp: new Float32Array(265),
    })
  const outcome = await ask()
  expect(outcome.lips.length).toBe(50 * 6)
  expect(outcome.motion.length).toBe(80 * 265)
  expect(original).not.toHaveBeenCalled()
  native.mockResolvedValueOnce({ lips: '', motion: '' })
  await ask()
  expect(live.cost).toBe(350)
  await ask()
  expect(original).toHaveBeenCalledTimes(2)
  expect(native).toHaveBeenCalledTimes(3)
})
test('do not switch on a failed probe or on another Pocket renderer', async () => {
  const { live, original, native } = fixture()
  live.quick = false
  await enableMotion(live, native)
  expect(native).not.toHaveBeenCalled()
  live.quick = true
  native.mockRejectedValueOnce(Error())
  await enableMotion(live, native)
  expect(live.mouth.ask).toBe(original)
  expect(live.cost).toBe(350)
})
test('resampling preserves both fractional phases and the late onset of overlapping clips', () => {
  const sound = Float32Array.from({ length: 2880 }, (_, i) => Math.sin(i / 7))
  const talks = [
    { sound, n: sound.length, at: 2 },
    { sound, n: 1200, at: 3 },
  ]
  const wave = motionWave(talks, 1, 5)
  const expected = new Float32Array(5 * 640 + 400)
  for (const talk of talks) {
    for (let i = 0; i < expected.length; i++) {
      const center = (1 - talk.at) * 960 + i * 1.5
      let sum = 0
      for (let j = Math.max(0, Math.ceil(center - 12)); j <= center + 12 && j < talk.n; j++) {
        const a = (j - center) * Math.PI
        sum += sound[j] * (0.5 + 0.5 * Math.cos(a / 12)) * (a ? Math.sin((2 * a) / 3) / a : 2 / 3)
      }
      expected[i] += sum
    }
  }
  expect(wave).toEqual(expected)
})
