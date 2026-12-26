import type { DioramaId } from '../environmentTypes'
import type { StoryFrame, StoryLine } from './stories'
import book from './dialogue.json'
import markers from './voiceCues.json'

type Role = 0 | 1
export type Part = { who: Role; words: string; duration: number; cue: string; wav?: ArrayBuffer }
export type Exchange = { id: DioramaId; parts: Part[]; visitor: string; serial: number }
export type FieldNote = Part & { speaker: string }

/** Only exact lines from this world's stage can address its pre-recorded voices. */
export function fieldNote(id: DioramaId, words: string): FieldNote | undefined {
  const story = book[id]
  for (const [key, [actor, line]] of Object.entries(story.field)) {
    if (words !== line || (actor !== 0 && actor !== 1)) continue
    const cue = 'field-' + key
    return { cue, words, who: actor, speaker: story.cast[actor].name, duration: voiceCue(id, cue)[1] }
  }
}

type Intent = keyof typeof book['cinder-gate']['replies']

export function voiceCue(id: DioramaId, key: string) {
  return (markers[id] as Record<string, number[]>)[key]
}

// Compose short exchanges from recorded, in-character responses when the
// visitor has no model. A follow-up remembers the last subject and speaker.
export function localExchange(id: DioramaId, visitor: string, index: number, turn: number, prior = ''): Part[] {
  const { cast, replies } = book[id]
  const text = visitor.toLowerCase()
  const intents: [RegExp, Intent][] = [
    [/\b(thanks?|nice|bravo|well done|good job)\b/, 'thanks'],
    [/\b(wait|hold|stop|slow|pause)\b/, 'wait'],
    [/\b(again|another|repeat|restart)\b/, 'again'],
    [/\b(safe|danger|scared|afraid|worry|storm|hurt)\b/, 'fear'],
    [/\b(remember|family|father|brother|sister|mother|dad|mum|gran|past|who)\b/, 'memory'],
    [/\b(why|how|what|explain|tell|meaning)\b/, 'why'],
    [/\b(help|do|ready|yes|go|start|try|count|wave)\b/, 'help'],
    [/\b(hello|hey|hi|join)\b/, 'welcome']
  ]
  const addressed = text.split(/[^a-z]+/).find(word => cast.some(person => person.name.toLowerCase() === word))
  const first: Role = addressed === cast[1].name.toLowerCase() ? 1 : 0
  const match = intents.find(([pattern]) => pattern.test(text))?.[1]
  const themes: Intent[] = index >= 5 ? ['after', 'thanks', 'memory'] : ['help', 'why', 'ask', 'memory']
  const subject = !visitor ? 'welcome' : match ?? themes[turn % themes.length]
  const related: Record<Intent, Intent> = {
    welcome: 'help', help: 'ask', wait: 'fear', fear: 'wait', memory: 'why', why: 'memory',
    after: 'thanks', thanks: 'after', again: 'help', ask: 'why'
  }
  const pair = prior.startsWith(subject) ? related[subject] : subject
  // The second speaker completes the first speaker's thought. Jun's next line
  // about Gran's harvest follows Oren's memory of making her first lantern.
  const response = id === 'storm-orchard' && first === 1 && pair === 'memory' ? 'why' : pair
  function clip(who: Role, intent: Intent): Part {
    const cue = intent + who
    return { who, cue, duration: voiceCue(id, cue)[1], words: replies[intent][who] }
  }
  return [clip(first, pair), clip(first === 0 ? 1 : 0, response)]
}

/** Only the local studio advertises this service. Personal chat history is
 * never part of an island request. Both voices arrive before the actors start. */
export async function improvise(id: DioramaId, visitor: string, index: number, history: string,
  signal: AbortSignal): Promise<Part[]> {
  const result = await fetch('/api/island-turn', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ id, visitor: visitor.slice(0, 440), index, history: history.slice(-850) }), signal
  })
  if (!result.ok) throw new Error('Studio unavailable')
  const data = await result.json()
  if (!Array.isArray(data) || data.length !== 2 || data[0].who === data[1].who) throw new Error('Missing speaker')
  return data.map(({ who, words, duration, audio }) => {
    if ((who !== 0 && who !== 1) || typeof words !== 'string' || !words.trim() || words.length > 125 ||
      !Number.isFinite(duration) || duration < 0.1 || duration > 8 || typeof audio !== 'string' || audio.length > 600000) {
      throw new Error('Incomplete studio turn')
    }
    const wav = Uint8Array.from(atob(audio), c => c.charCodeAt(0)).buffer
    return { who, words, duration, cue: 'live', wav }
  })
}

export function exchangeAt(exchange: Exchange, t: number) {
  // A quick answer can follow a question closely. Allow a little more
  // silence after a reminiscence and time to turn back to the action.
  const rests = exchange.parts.map((part, index) => index === exchange.parts.length - 1 ? .48
    : part.words.endsWith('?') ? .22 : part.words.endsWith('!') ? .16 : part.duration > 3 ? .42 : .31)
  const total = exchange.parts.reduce((length, part, i) => length + part.duration + rests[i], .22)
  let start = .22
  for (const [index, part] of exchange.parts.entries()) {
    if (t < start + part.duration + rests[index]) {
      return { part, index, start, speaking: t - start, attention: Math.min(1, 3 * t, 3 * (total - t)) }
    }
    start += part.duration + rests[index]
  }
  return undefined
}

// A render stall during the handoff must not consume the first syllable.
// Only rebase at a new entrance. Mid-utterance the audio clock stays in charge.
export function advanceExchange(exchange: Exchange, elapsed: number, delta: number) {
  const next = elapsed + delta
  const beat = exchangeAt(exchange, next)
  return beat && elapsed < beat.start && next >= beat.start ? beat.start : next
}

export type Aside = NonNullable<ReturnType<typeof exchangeAt>>
export function addressVisitor(frame: StoryFrame, aside: Aside, elapsed: number, exchange: Exchange): StoryFrame {
  const { index, part, speaking, attention } = aside
  const { name, role } = book[exchange.id].cast[part.who]
  const line: StoryLine = { ...frame.line, speaker: name, role, words: part.words,
    activation: false, turn: exchange.serial, reply: index }
  return { ...frame, speaker: part.who, line, speaking, attention, asideTime: elapsed }
}
