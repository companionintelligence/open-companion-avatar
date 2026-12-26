import { readFileSync } from 'node:fs'
import { Matrix4 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { type DioramaId } from '../environmentTypes'
import { advanceExchange, addressVisitor, exchangeAt, fieldNote, improvise, localExchange, voiceCue } from './director'
import { duration, stories, storyAt } from './stories'
import book from './dialogue.json'
import { articulation, castVoices, mouth } from './voices'

const ids = Object.keys(stories) as DioramaId[]
describe('island conversations', () => {
  it('gives every role its own voice, manner and name', () => {
    const people = ids.flatMap(id => book[id].cast)
    for (const key of ['name', 'voice', 'personality'] as const) {
      expect(new Set(people.map(person => person[key])).size).toBe(10)
    }
  })

  it.each(ids)('%s has a playable bank with a cue for every scripted line and visitor response', id => {
    const bank = readFileSync(new URL('../../../../../../../assets/environments/islands/' + id + '.mp3', import.meta.url))
    expect(bank.length).toBeGreaterThan(100000)
    const { lines } = stories[id]
    let end = 0
    function check(key: string, available = 7) {
      const [start, length] = voiceCue(id, key)
      expect(start).toBeGreaterThan(end)
      expect(length).toBeGreaterThan(.25)
      expect(length).toBeLessThan(available)
      end = start + length
    }
    lines.forEach(([t], i) => check(String(i), (lines[i + 1]?.[0] ?? duration) - t))
    for (const intent of Object.keys(book[id].replies)) {
      check(intent + '0')
      check(intent + '1')
    }
    for (const [cue, [actor, words]] of Object.entries(book[id].field)) {
      check('field-' + cue)
      expect(fieldNote(id, String(words))).toMatchObject({ who: actor, cue: 'field-' + cue })
    }
    expect(fieldNote(id, 'An unrecorded chat message')).toBeUndefined()
    // 128 kb/s mono banks, including the last utterance.
    expect(bank.length / 16000).toBeGreaterThanOrEqual(end)
  })

  it.each(ids)('%s lets a visitor address either actor and interrupts without moving the prop', id => {
    const { cast, pass } = stories[id]
    const original = storyAt(id, pass)
    const visitor = cast[1].name + ', who taught you?'
    const parts = localExchange(id, visitor, 1, 1)
    expect(parts[0].who).toBe(1)
    expect(parts[0].words).toBe(book[id].replies.memory[1])
    expect(parts[1].who).toBe(0)
    expect(localExchange(id, visitor, 1, 2, parts[0].cue)[0].words).not.toBe(parts[0].words)
    const exchange = { parts, id, visitor, serial: 3 }
    for (const t of [.5, parts[0].duration + 1.04]) {
      const aside = exchangeAt(exchange, t)!
      const pose = addressVisitor(original, aside, t, exchange)
      expect(pose.line.speaker).toBe(cast[aside.part.who].name)
      expect(pose.prop).toEqual(original.prop)
      expect(pose.line.activation).toBe(false)
      expect(pose.attention).toBe(1)
    }
    expect(exchangeAt(exchange, 20)).toBeUndefined()
    expect(original).toEqual(storyAt(id, pass))
    expect(original.line.turn).toBeUndefined()
  })

  it('keeps a family question with both speakers and honours the first name addressed', () => {
    const pair = localExchange('tidewatch', 'Kit, tell me about your sister.', 2, 2)
    expect(pair.map(part => part.words)).toEqual([...book.tidewatch.replies.memory].reverse())
    expect(localExchange('tidewatch', 'Where is the kitchen?', 2, 1)[0].who).toBe(0)
    expect(localExchange('tidewatch', 'Iona, can Kit help?', 2, 1)[0].who).toBe(0)
    expect(localExchange('cinder-gate', 'Tal, what is that on the beach?', 2, 1)[0].who).toBe(0)
  })

  it('accepts a pair of new spoken replies, rejecting duplicate speakers', async () => {
    const one = { who: 0, audio: 'YWJj', duration: 2, words: 'You found my letter!' }
    const two = { ...one, who: 1, words: 'Do you recognise the seal?' }
    const fetch = vi.fn().mockResolvedValueOnce(Response.json([one, two])).mockResolvedValueOnce(Response.json([one, one]))
    vi.stubGlobal('fetch', fetch)
    try {
      const controller = new AbortController()
      const ask = () => improvise('cinder-gate', 'Hello', 0, '', controller.signal)
      const parts = await ask()
      expect(parts[0].wav?.byteLength).toBe(3)
      expect(parts[1].words).toBe(two.words)
      expect(fetch.mock.calls[0][1].signal).toBe(controller.signal)
      await expect(ask()).rejects.toThrow('Missing speaker')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('lands on both spoken entrances even when a frame straddles a cue', () => {
    const exchange = { serial: 4, id: 'tidewatch' as const, visitor: 'Help',
      parts: localExchange('tidewatch','Help',3,1) }
    const starts: number[] = []
    let t = 0
    for (let i=0;i<50;i++) {
      t = advanceExchange(exchange,t,.397)
      const beat = exchangeAt(exchange,t)
      if (beat && beat.speaking >= 0 && starts[beat.index] === undefined) starts.push(beat.speaking)
    }
    expect(starts).toEqual([0,0])
  })

  it('keeps a running voice intact across a slow frame, then stops it on pause', async () => {
    const source = { start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: vi.fn() }
    const panning = vi.fn()
    const audio = {
      state: 'running', currentTime: 0, destination: {},
      createGain: () => ({ gain: { setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() }),
      createStereoPanner: () => ({ pan: { setTargetAtTime: panning }, connect: vi.fn(), disconnect: vi.fn() }),
      decodeAudioData: async () => ({ getChannelData: () => new Float32Array(24000), sampleRate: 24000 }),
      createBufferSource: () => source
    }
    vi.stubGlobal('document', new EventTarget())
    vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }))
    const voices = castVoices('tidewatch', audio as unknown as AudioContext)
    try {
      await new Promise(resolve => setTimeout(resolve, 0))
      const clips = localExchange('tidewatch','Hi',0,1).map(p=>({...p,wav:new ArrayBuffer(8)}))
      expect(voices.prepare(clips)).toBe(false)
      await new Promise(resolve => setTimeout(resolve,0))
      expect(voices.prepare(clips)).toBe(true)
      const frame = storyAt('tidewatch', .02)
      voices.sync(frame, false, undefined, new Matrix4().makeTranslation(-4,0,-5))
      expect(panning.mock.calls.at(-1)![0]).toBeLessThan(0)
      expect(voices.playing).toBe(true)
      audio.currentTime = .46
      voices.sync(storyAt('tidewatch', .2), false, undefined, new Matrix4().makeTranslation(4,0,-5))
      expect(panning.mock.calls.at(-1)![0]).toBeGreaterThan(0)
      expect(source.start).toHaveBeenCalledOnce()
      voices.sync(storyAt('tidewatch', .2), true)
      expect(source.stop).toHaveBeenCalledOnce()
      expect(voices.playing).toBe(false)
    } finally {
      voices.dispose()
      vi.unstubAllGlobals()
    }
  })

  it('distinguishes a rounded vowel from a hiss at the same level', () => {
    const sample = (frequency: number) => {
      const pcm = Float32Array.from({length:24000}, (_,i) => .21 * Math.sin(i*frequency*2*Math.PI/24000))
      return articulation({ sampleRate: 24000, getChannelData: () => pcm } as unknown as AudioBuffer,.5)
    }
    const vowel = sample(230)
    const hiss = sample(6200)
    expect(vowel.round).toBeGreaterThan(.8)
    expect(vowel.fricative).toBeLessThan(.1)
    expect(hiss.round).toBeLessThan(.1)
    expect(hiss.fricative).toBeGreaterThan(.8)
  })

  it('closes the mouth in a silent gap and bounds loud vowels', () => {
    const pcm = new Float32Array(24000)
    pcm.fill(.7, 12000)
    const sample = { sampleRate: 24000, getChannelData: () => pcm } as unknown as AudioBuffer
    expect(mouth(sample, .1)).toBe(0)
    expect(mouth(sample, .72)).toBe(1)
  })
})
