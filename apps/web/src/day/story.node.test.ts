import { describe, expect, it } from 'vitest'
import { articulation, bookmark, caption, inventory, parseTurns, position, recall, route, total } from './story'

describe('A Day Together', () => {
  it('keeps a 30 cm body radius clear of the four authored fixtures', () => {
    expect(inventory.map((item) => item.name).sort()).toEqual(['Chair', 'Lamp', 'Sofa', 'Table'])
    expect(total).toBeCloseTo(3.5, 1)
    expect(position(-1)).toEqual(route[0])
    expect(position(total + 1)).toEqual(route.at(-1))
    let clearance = Infinity
    for (let s = 0; s < total; s += 0.005) {
      const [x, z] = position(s)
      for (const item of inventory) {
        const dx = Math.max(0, Math.abs(x - item.x) - item.w / 2)
        const dz = Math.max(0, Math.abs(z - item.z) - item.d / 2)
        clearance = Math.min(clearance, Math.hypot(dx, dz))
      }
    }
    expect(clearance).toBeGreaterThan(0.3)
  })
  it('allows only a single local chapter number and no conversation payload', () => {
    for (const value of [null, '', '4', '0.7', '01', '-1', '{"text":"hello"}', '2']) {
      expect(recall({ getItem: (key) => (key === bookmark ? value : null) })).toBe(value === '2' ? 2 : null)
    }
  })
  it('rejects remote media, traversal, invalid delays and incomplete sessions', () => {
    const good = {
      question: 'Where?',
      reply: 'Here.',
      questionAudio: 'question.wav',
      answerAudio: 'answer.mp3',
      gapMs: 412.5
    }
    const turns = Array(4).fill(good)
    expect(parseTurns(turns)).toEqual(turns)
    expect(() => parseTurns(turns.slice(1))).toThrow()
    for (const change of [
      { questionAudio: 'https://example.com/a.wav' },
      { answerAudio: '../a.wav' },
      { gapMs: -1 },
      { gapMs: Infinity },
      { question: '' }
    ]) {
      expect(() => parseTurns([{ ...good, ...change }, ...turns.slice(1)])).toThrow()
    }
  })
  it('drives the mouth from the audio clock and leaves silent spans closed', () => {
    const pcm = new Float32Array(220)
    pcm.fill(0.1, 55, 110)
    expect(articulation(pcm, 1000, 'a')).toEqual([[0.055, 'a', 0.055]])
  })
  it('advances long captions according to playback progress', () => {
    const text = 'Start here. ' + 'A word '.repeat(11) + 'Finish here.'
    expect(caption(text, 0, 6)).toMatch(/^Start here/)
    expect(caption(text, 6, 6)).toMatch(/Finish here\.$/)
  })
})
