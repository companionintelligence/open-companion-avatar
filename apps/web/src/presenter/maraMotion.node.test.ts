import { expect, test, vi } from 'vitest'
import { enableMotion, encodeWave, motionWave, type MotionRuntime } from './maraMotion'

test('wire compression removes only exact zero samples and keeps both ends of the active span', () => {
  const storage = new Float32Array(70804).fill(1)
  const sound = storage.subarray(2, 70802)
  const all = () => {
    const { soundAt, sound: encoded } = encodeWave(sound)
    const restored = Buffer.alloc(70800 * 4)
    Buffer.from(encoded, 'base64').copy(restored, soundAt * 4)
    expect(restored.equals(Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength))).toBe(true)
    expect(soundAt % 3).toBe(0)
    expect(encoded.length % 16).toBe(0)
    return encoded.length
  }
  expect(all()).toBe(377600)
  sound.fill(0)
  expect(all()).toBe(0)
  for (const edge of [0, 1, 2, 19511, 70797, 70798, 70799]) {
    sound[edge] = -0
    expect(all()).toBe(16)
    sound[edge] = 1e-41
    expect(all()).toBe(16)
    sound[edge] = 0
  }
  sound[554] = 1
  sound[5744] = -0.4
  expect(all()).toBeLessThan(30000)
})

test('rejects a nonfinite final motion sample and uses the original planner', async () => {
  const { live, native, original } = fixture()
  await enableMotion(live, native)
  const motion = new Float32Array(21200)
  motion[21199] = Infinity
  native.mockResolvedValueOnce({
    lips: btoa('\0'.repeat(660 * 4)),
    motion: Buffer.from(motion.buffer).toString('base64'),
  })
  await live.mouth.ask(new Float32Array(70800), 25, 80, {
    cond: new Float32Array(6320),
    kp: new Float32Array(265),
  })
  expect(original).toHaveBeenCalledOnce()
})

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

test('Mara closes brief bilabials and rounds vowels at their actual sample offsets across phrases', async () => {
  const { live, native } = fixture()
  const mark = await enableMotion(live, native)
  const speech = { sound: new Float32Array(50000), n: 12960, at: 30 }
  live.talks.push(speech)
  // The second clip begins 13.5 frames into the first, between two pictures.
  speech.n += 24000
  mark!(24000, {
    words: [],
    wtimes: [],
    wdurations: [],
    visemes: ['PP', 'aa', 'U'],
    vtimes: [8, 33, 180],
    vdurations: [25, 147, 80],
  })
  const ask = async (frame: number) => {
    const raw = new Float32Array(660).fill(0.022)
    native.mockResolvedValueOnce({
      lips: btoa(String.fromCharCode(...new Uint8Array(raw.buffer))),
      motion: btoa('\0'.repeat(21200 * 4)),
    })
    const result = await live.mouth.ask(live.wave(frame - 25, 110), 25, 50, {
      cond: new Float32Array(6320),
      kp: new Float32Array(265),
    })
    return result.lips
  }
  const lips = await ask(30)
  expect(lips[14 * 6]).toBeLessThanOrEqual(0.0041)
  expect(lips[15 * 6]).toBeCloseTo(0.022)
  expect(lips[19 * 6 + 5]).toBeGreaterThan(0.17)
  expect(lips[19 * 6 + 1]).toBeCloseTo(0.022)
  expect((await ask(40))[4 * 6]).toBe(lips[14 * 6])
  // No stale mouth cues follow an interruption or a new timeline.
  live.talks.length = 0
  expect((await ask(30))[14 * 6]).toBeCloseTo(0.022)
})

test('a held final vowel eases to a closed mouth during the actual trailing silence', async () => {
  const { live, native } = fixture()
  const mark = await enableMotion(live, native)
  const speech = { sound: new Float32Array(24000), n: 24000, at: 15, done: true }
  live.talks.push(speech)
  mark!(24000, {
    words: [],
    wtimes: [],
    wdurations: [],
    visemes: ['aa', 'sil'],
    vtimes: [0, 840],
    vdurations: [840, 160],
  })
  const raw = new Float32Array(660).fill(0.031)
  native.mockResolvedValueOnce({
    lips: btoa(String.fromCharCode(...new Uint8Array(raw.buffer))),
    motion: btoa('\0'.repeat(21200 * 4)),
  })
  const { lips } = await live.mouth.ask(live.wave(-10, 110), 25, 30, {
    cond: new Float32Array(6320),
    kp: new Float32Array(265),
  })
  expect(lips[21 * 6]).toBeCloseTo(0.031)
  expect(lips[22 * 6]).toBeLessThan(lips[21 * 6])
  expect(lips[22 * 6]).toBeGreaterThan(lips[23 * 6])
  expect(lips[23 * 6]).toBeLessThanOrEqual(0.0041)
  expect(lips[24 * 6]).toBeLessThanOrEqual(0.0041)
  // Pocket blends back to rest over seven frames after the last PCM.
  expect(lips[26 * 6]).toBeLessThanOrEqual(0.0041)
})

// Isolate the cue layer from the motion network by supplying a held,
// slightly open mouth throughout one second of the native prediction.
async function guided(visemes: string[], vtimes: number[]) {
  const { live, native } = fixture()
  const mark = await enableMotion(live, native)
  live.talks.push({ sound: new Float32Array(24000), n: 24000, at: 25, done: true })
  mark!(24000, {
    words: [],
    wtimes: [],
    wdurations: [],
    visemes,
    vtimes,
    vdurations: vtimes.map((at, i) => (vtimes[i + 1] ?? 1000) - at),
  })
  const raw = new Float32Array(660).fill(0.031)
  native.mockResolvedValueOnce({
    lips: Buffer.from(raw.buffer).toString('base64'),
    motion: btoa('\0'.repeat(21200 * 4)),
  })
  const { lips } = await live.mouth.ask(live.wave(0, 110), 25, 32, {
    cond: new Float32Array(6320),
    kp: new Float32Array(265),
  })
  return (frame: number, channel = 0) => lips[6 * frame + channel]
}

test('hold a voiced m through contact and release directly into the following vowel', async () => {
  const gap = await guided(['aa', 'PP', 'I'], [0, 80, 240])
  expect(gap(1)).toBeCloseTo(0.031)
  for (const frame of [2, 3, 4, 5]) expect(gap(frame)).toBeLessThanOrEqual(0.0041)
  expect(gap(6)).toBeCloseTo(0.031)
})

test('keep a short p on the last available picture before a vowel or pause', async () => {
  const gap = await guided(['E', 'PP', 'aa', 'PP', 'sil'], [0, 215, 240, 775, 800])
  expect(gap(5)).toBeLessThanOrEqual(0.0041)
  expect(gap(6)).toBeCloseTo(0.031)
  expect(gap(19)).toBeLessThanOrEqual(0.0041)
})

test('narrow f and v without forcing a bilabial press and softly round sh', async () => {
  const gap = await guided(['FF', 'E', 'CH', 'I'], [0, 120, 360, 480])
  expect(gap(1)).toBeLessThan(0.02)
  expect(gap(1)).toBeGreaterThanOrEqual(0.014)
  expect(gap(6)).toBeCloseTo(0.031)
  expect(gap(10, 5)).toBeGreaterThan(0.17)
  expect(gap(10, 5)).toBeLessThan(0.3)
  expect(gap(10)).toBeCloseTo(0.031)
})

test('close during a short measured final rest without pinning the next phrase', async () => {
  const gap = await guided(['aa', 'sil'], [0, 900])
  expect(gap(22)).toBeCloseTo(0.031)
  expect(gap(23)).toBeLessThan(gap(22))
  expect(gap(23)).toBeGreaterThan(gap(24))
  expect(gap(24)).toBeLessThanOrEqual(0.0041)
  expect(gap(26)).toBeLessThanOrEqual(0.0041)
})

test('budget one native opening from the actual speech frame without shifting later or busy windows', async () => {
  const { live, native } = fixture()
  const plan = vi.fn(async (_start: number, _end: number) => {})
  live.window = plan
  const mark = await enableMotion(live, native)
  expect(mark?.early()).toBe(true)
  const speech = { sound: new Float32Array(50000), n: 50000, at: 38 }
  live.talks.push(speech)
  mark!(speech.n)
  const first = live.window(40, 120)
  expect(mark?.early()).toBe(false)
  await first
  expect(plan).toHaveBeenCalledWith(38, 118)
  await live.window(40, 120)
  expect(plan).toHaveBeenLastCalledWith(40, 120)
  live.cost = 230
  expect(mark?.early()).toBe(false)
})
