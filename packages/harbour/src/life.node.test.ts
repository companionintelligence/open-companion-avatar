import { describe, it, expect, vi, afterEach } from 'vitest'
import { HarbourLife, residents, placeNames, type Resident } from './life.js'
import { converse } from './dialogue.js'

function store(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
    getItem: (key) => data.get(key) ?? null
  }
}
const say = (life: HarbourLife, id: Resident, text: string) => converse(life, id, text, { hour: 10 })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('A week on the quay', () => {
  it('gives all six residents changing shifts on both sides of midnight', () => {
    const life = new HarbourLife(null)
    expect(residents.length).toBe(6)
    for (const id of residents) {
      const seen = new Set<string>()
      for (let hour = 0; hour < 24; hour += 0.25) {
        const routine = life.routine(id, hour)
        expect(placeNames[routine.place]).toBeTruthy()
        expect(routine.activity.length).toBeGreaterThan(3)
        expect(life.routine(id, hour + 24)).toEqual(routine)
        seen.add(routine.place)
      }
      expect(seen.size).toBeGreaterThan(2)
      expect(life.routine(id, -0.5)).toEqual(life.routine(id, 23.5))
    }
  })
  it.each([0, 1] as const)(
    'plays route %i, resumes after a reload, and preserves memories across a new film',
    (choice) => {
      const save = store()
      const life = new HarbourLife(save)
      for (const p of ['studio', 'yard', 'screen']) {
        expect(life.story().place).toBe(p)
        expect(life.story().choices).toHaveLength(2)
        life.choose(choice)
      }
      const again = new HarbourLife(save)
      expect(again.story()).toMatchObject({
        place: 'shop',
        title: choice ? 'A scratch on the handshake' : 'Side B for two',
        bond: choice ? 'Fierce rivals' : 'Close friends'
      })
      again.choose(choice)
      expect(again.story()).toMatchObject({ host: 'nadia', place: 'yard' })
      expect(again.choose(choice)).toContain(choice ? 'held' : 'bell')
      const result = new HarbourLife(save)
      expect(result.story().choices).toHaveLength(0)
      expect(result.choose(0)).toBe('')
      expect(result.memories('liv').filter((e) => e.kind === 'choice')).toHaveLength(5)
      result.restartStory()
      expect(new HarbourLife(save).story().step).toBe(0)
      expect(new HarbourLife(save).memories('liv').filter((e) => e.kind === 'choice')).toHaveLength(5)
      result.reset()
      expect(save.length).toBe(0)
      expect(result.memories('liv')).toHaveLength(0)
    }
  )
  it('limits gossip to observed facts, names its source and never repeats a deleted report', () => {
    const save = store()
    const life = new HarbourLife(save)
    life.remember('rose', 'Please hide my birthday cake')
    life.choose(0, ['hugo', 'hugo'])
    expect(life.meet('rose', 'hugo')).not.toContain('coat sleeves')
    expect(life.memories('hugo').filter((m) => m.text.includes('coat sleeves'))).toHaveLength(1)
    expect(life.meet('felix', 'nell')).toBeUndefined()
    expect(life.meet('rose', 'felix')).toContain('coat sleeves')
    expect(life.meet('felix', 'nell')).toContain('Rose')
    expect(life.meet('nell', 'nadia')).toBeUndefined()
    const evidence = life.memories('nell')[0]!
    expect(evidence.from).toBe('felix')
    expect(evidence.text).toContain('Rose')
    expect(evidence.text).not.toContain('cake')
    life.forget('nell', evidence.id)
    const reload = new HarbourLife(save)
    expect(reload.meet('felix', 'nell')).toBeUndefined()
    expect(reload.memories('nell')).toHaveLength(0)
  })
  it('does not pass the private laugh to a listener or re-broadcast stale gossip', () => {
    const save = store()
    const day = 86400000
    const life = new HarbourLife(save, day)
    for (let i = 0; i < 4; i++) life.choose(0)
    life.choose(0, ['felix'])
    expect(life.memories('nadia').some((e) => e.kind === 'private')).toBe(true)
    expect(life.meet('nadia', 'nell')).toContain('bell')
    for (const id of ['felix', 'nell'] as const) expect(JSON.stringify(life.memories(id))).not.toContain('laugh')
    const later = new HarbourLife(save, day * 4)
    expect(later.meet('nadia', 'hugo')).toBeUndefined()
    expect(later.memories('nadia').some((e) => e.kind === 'choice')).toBe(true)
  })
  it('keeps local notes when storage is unavailable and ignores invalid saves', () => {
    const broken = store()
    broken.getItem = () => JSON.stringify({ choices: [2], entries: {} })
    broken.setItem = () => {
      throw new Error('quota')
    }
    const life = new HarbourLife(broken)
    expect(life.story().step).toBe(0)
    life.remember('liv', 'One extra minute for callers')
    expect(life.memories('liv')[0]?.text).toMatch('callers')
  })
})

describe('Conversation providers', () => {
  it('remembers one visitor preference locally and removes its echoes after correction or forgetting', async () => {
    const save = store()
    const first = new HarbourLife(save)
    await say(first, 'liv', 'Remember that I prefer apricots')
    const life = new HarbourLife(save)
    expect((await say(life, 'liv', 'What do you remember?')).text).toContain('apricots')
    expect((await say(life, 'felix', 'What do you remember?')).text).not.toContain('apricots')
    const note = life.memories('liv').find((e) => e.kind === 'note')!
    life.correct('liv', note.id, 'I prefer plums')
    expect(JSON.stringify(life.memories('liv'))).not.toContain('apricots')
    expect((await say(life, 'liv', 'What do you remember?')).text).toContain('plums')
    life.forget('liv', life.memories('liv').find((e) => e.kind === 'note')!.id)
    expect(JSON.stringify(new HarbourLife(save).memories('liv'))).not.toContain('plums')
  })
  it('supplies the actual place and only this resident’s recollections to the model', async () => {
    const life = new HarbourLife(null)
    life.remember('rose', 'The hidden balcony')
    life.remember('felix', 'Sunday duet')
    const fetch = vi.fn(async (_url: URL, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: 'Felix: Sunday, then.' } }] })
    )
    vi.stubGlobal('location', new URL('https://quay.test/'))
    vi.stubGlobal('fetch', fetch)
    const reply = await converse(life, 'felix', 'Play it again', {
      hour: 11,
      place: 'yard',
      endpoint: '/api/harbour/chat',
      model: 'example'
    })
    expect(reply).toEqual({ source: 'server', text: 'Sunday, then.' })
    const [url, init] = fetch.mock.calls[0]!
    expect(url.origin).toBe('https://quay.test')
    expect(init.mode).toBe('same-origin')
    expect(init.redirect).toBe('error')
    expect(init.body).toContain('Sunday duet')
    expect(init.body).toContain('broadcast yard')
    expect(init.body).not.toContain('hidden balcony')
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'example', stream: false })
  })
  it('never sends a cross-origin request and ignores malformed model output', async () => {
    vi.stubGlobal('location', new URL('https://quay.test/'))
    const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content: { malformed: true } } }] }))
    vi.stubGlobal('fetch', fetch)
    const life = new HarbourLife(null)
    for (const endpoint of ['https://remote.test', '//remote.test', 'data:text/plain,'])
      expect((await converse(life, 'rose', 'hello', { hour: 5, endpoint })).source).toBe('local')
    expect(fetch).not.toHaveBeenCalled()
    expect((await converse(life, 'rose', 'hello', { hour: 5, endpoint: '/api/model' })).source).toBe('local')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('uses an available browser model and destroys its session', async () => {
    const destroy = vi.fn()
    const prompt = vi.fn(async () => 'The tide is turning.')
    vi.stubGlobal('LanguageModel', { availability: async () => 'available', create: async () => ({ prompt, destroy }) })
    const reply = await say(new HarbourLife(null), 'nell', 'hello')
    expect(reply).toEqual({ source: 'browser', text: 'The tide is turning.' })
    expect(destroy).toHaveBeenCalledTimes(1)
  })
  it('rejects a late response after leaving without committing the text', async () => {
    const life = new HarbourLife(null)
    const cancel = new AbortController()
    vi.stubGlobal('location', new URL('https://quay.test/'))
    vi.stubGlobal('fetch', async () => new Promise(() => {}))
    const pending = converse(life, 'felix', 'Keep quiet', { hour: 5, endpoint: '/api/model', signal: cancel.signal })
    cancel.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(life.memories('felix')).toHaveLength(0)
  })
  it('falls back even if an unavailable engine ignores the cancellation signal', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('LanguageModel', { availability: async () => new Promise(() => {}) })
    const turn = say(new HarbourLife(null), 'liv', 'Are you busy?')
    await vi.advanceTimersByTimeAsync(18100)
    expect((await turn).source).toBe('local')
  })
})

it('adds a single new topic across days away without making choices on behalf of the visitor', () => {
  const storage = store()
  const first = new HarbourLife(storage, 86400000)
  first.choose(1)
  const count = (life: HarbourLife) => residents.reduce((n, id) => n + life.memories(id).length, 0)
  const next = new HarbourLife(storage, 86400000 * 100)
  expect(next.story()).toEqual(first.story())
  expect(count(next)).toBe(count(first) + 1)
  expect(count(new HarbourLife(storage, 86400000 * 100))).toEqual(count(next))
})

it('rejects superseded and forgotten in-flight turns', async () => {
  const life = new HarbourLife(null)
  const a = say(life, 'rose', 'First question')
  const b = say(life, 'rose', 'Second question')
  await expect(a).rejects.toMatchObject({ name: 'AbortError' })
  await b
  expect(JSON.stringify(life.memories('rose'))).not.toContain('First question')
  const c = say(life, 'rose', 'Third question')
  life.reset()
  await expect(c).rejects.toMatchObject({ name: 'AbortError' })
  expect(JSON.stringify(life.memories('rose'))).not.toContain('Third question')
})
