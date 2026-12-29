import { describe, expect, it } from 'vitest'
import { parseVisitSelection } from './spatialVisits'
import { replyToGuide, type Guide, type Turn } from './guideDialogue'

const id = (n: number) => n.toString(16).padStart(32, '0')
const record = (second: boolean) => ({
  visitId: id(second ? 2 : 1),
  observedAt: second ? '2025-05-09T03:00:00Z' : '2025-05-01T13:00:00Z',
  placeId: id(3),
  placeName: 'Workshop',
  roomId: id(4),
  roomName: 'Test room · upload times',
  revision: 1,
  aligned: true,
  frameId: id(5),
  objects: ['Refrigerator shelf', 'Faucet handle', 'Desk lamp'].map((label, index) => ({
    label,
    objectId: id(6 + index),
    confirmed: true,
    accuracyM: null as number | null,
    positionM: second
      ? [
          [0.08, 0, 0],
          [4.08, 0, 0],
          [1.12, 1, 0]
        ][index]
      : [
          [0, 0, 0],
          [3, 4, 0],
          [1, 1, 0]
        ][index],
    earth: null,
    evidenceId: null
  }))
})
function dialogue(a = record(false), b = record(true)) {
  const pair = parseVisitSelection({ schema: 'companion.visits.v1', visits: [a, b] })
  const history: Turn[] = []
  function ask(guide: Guide, question: string, focus?: { objectId: string; record: 'a' | 'b' }) {
    const reply = replyToGuide(pair, guide, question, history, focus)
    history.push({ ...reply, id: String(history.length), question, guide })
    return reply
  }
  return { ask, pair, history }
}

describe('private guide conversation', () => {
  it('grounds each guide’s introduction in the reviewed labels and their own style', () => {
    const { ask } = dialogue()
    expect(ask('oscar', 'Hi!').answer).toMatch(/Oscar.*Test room.*Refrigerator shelf.*walk/)
    expect(ask('june', 'Hello').answer).toMatch(/June.*Faucet handle.*one record/)
    expect(ask('iris', 'Who are you?').answer).toMatch(/Iris.*Desk lamp.*far apart/)
  })

  it('keeps an object reference through handoffs without upgrading a gap to movement', () => {
    const { ask } = dialogue()
    expect(ask('oscar', 'Hey Oscar, could you check my fridge?')).toMatchObject({
      objectId: id(6),
      answer: expect.stringMatching(
        /Refrigerator shelf.*8.0 cm.*accuracy is unknown.*can’t confirm movement.*Upload times/
      )
    })
    expect(ask('june', 'How far did it move?').answer).toMatch(/Refrigerator shelf.*8.0 cm/)
    expect(ask('iris', 'How sure are you about that?').answer).toMatch(/below 15 cm.*accuracy/)
    expect(ask('june', 'And the lamp?').answer).toMatch(/Desk lamp.*12.0 cm/)
    expect(ask('oscar', 'Did it move?').objectId).toBe(id(8))
  })

  it('measures two points within the requested record, including a record-only follow-up', () => {
    const { ask, pair } = dialogue()
    const original = structuredClone(pair)
    expect(ask('iris', 'How far apart are the fridge and tap in record A?').answer).toMatch(
      /record A.*Refrigerator shelf.*Faucet handle.*5.00 m.*accuracy is unknown.*thread/
    )
    expect(ask('oscar', 'What about record B?')).toMatchObject({
      record: 'b',
      answer: expect.stringMatching(/record B.*4.00 m.*straight line/)
    })
    expect(ask('june', 'Switch to the other visit').answer).toMatch(/record A.*5.00 m/)
    expect(pair).toEqual(original)
  })

  it('resolves explicit landmark selections and a pronoun followed by a new object', () => {
    const { ask } = dialogue()
    ask('oscar', 'Show me the desk lamp')
    expect(ask('june', 'Where is it?', { objectId: id(6), record: 'b' })).toMatchObject({
      record: 'b',
      objectId: id(6),
      answer: expect.stringMatching(/record B.*Refrigerator shelf/)
    })
    expect(ask('june', 'How far is it from the faucet?').answer).toMatch(
      /record B.*Refrigerator shelf.*Faucet handle.*4.00 m/
    )
  })

  it('neither infers capture order nor trusts an unsupported current position', () => {
    const { ask } = dialogue()
    expect(ask('iris', 'When did I take these scans?').answer).toMatch(
      /uploaded.*May 1.*uploaded.*May 9.*in what order/
    )
    expect(ask('oscar', 'Where is my lamp right now?').answer).toContain('can’t establish')
    expect(ask('june', 'What changed?').answer).toMatch(/Upload times.*can’t confirm any movement/)
    expect(ask('iris', 'What moved most?')).toMatchObject({
      objectId: id(7),
      answer: expect.stringMatching(/Faucet handle.*largest recorded gap.*unknown/)
    })
    expect(ask('oscar', 'How should I scan this room next time?').answer).toContain('measurement accuracy')
  })

  it('keeps notes attributable, recoverable by a different guide and separate from the measurements', () => {
    const { ask } = dialogue()
    expect(ask('june', 'Remember that I moved my lamp last week.').answer).toContain('your note')
    const reply = ask('oscar', 'What did I tell you about my lamp?')
    expect(reply.answer).toMatch(/You told June.*I moved my lamp last week.*your note.*can’t verify/)
    expect(ask('iris', 'Repeat that').answer).toBe(reply.answer)
    expect(ask('oscar', 'Did it move?').answer).toMatch(/Desk lamp.*can’t confirm movement/)
    expect(dialogue().ask('iris', 'What did I tell you about my lamp?').answer).toContain('don’t have a matching note')
  })

  it('resumes from the supplied history without local or global state', () => {
    const { ask, pair, history } = dialogue()
    ask('iris', 'I prefer my lamp by the window.')
    const restored = JSON.parse(JSON.stringify(history)) as Turn[]
    expect(replyToGuide(pair, 'june', 'Where were we?', restored).answer).toContain('I prefer my lamp by the window')
    expect(replyToGuide(pair, 'oscar', 'What do I prefer?', restored).answer).toContain('You told Iris')
    expect(replyToGuide(pair, 'june', 'Where were we?', []).answer).not.toContain('window')
  })

  it('distinguishes another guide’s notes and avoids inventing missing information', () => {
    const { ask } = dialogue()
    ask('june', 'Remember that the shelf should stay clear.')
    ask('iris', 'I prefer a desk lamp.')
    expect(ask('oscar', 'What did I tell June?').answer).toMatch(/You told June.*shelf should stay clear/)
    expect(ask('iris', 'Where is the bicycle?').answer).toContain('don’t have evidence')
    expect(ask('oscar', 'Did anything move in this room?').answer).toContain('I compared two visits')
  })

  it('ignores an invented previous distance when answering a follow-up question', () => {
    const { ask, history } = dialogue()
    ask('june', 'Did the lamp move?')
    history[0].answer = 'A lamp moved by 50 metres.'
    const result = ask('oscar', 'How far did it move?')
    expect(result.answer).toContain('12.0 cm')
    expect(result.answer).not.toContain('50 metres')
  })

  it('does not use a previous measurement to answer unrelated questions', () => {
    const { ask } = dialogue()
    ask('iris', 'How far apart are the tap and fridge?')
    expect(ask('june', 'When was record B uploaded?').answer).toMatch(/Record B was uploaded/)
    expect(ask('iris', 'Is the tap off?').answer).toContain('can’t establish')
    expect(ask('oscar', 'What is in my fridge?').answer).toContain('can’t establish')
    expect(ask('june', 'How far apart are the lamp and a chair?').answer).toContain('Which two points')
  })

  it('rejects unverified identities, missing positions and unaligned records for spacing', () => {
    for (const mode of ['identity', 'position', 'alignment']) {
      const a = record(false)
      if (mode === 'alignment') a.aligned = false
      if (mode === 'identity') a.objects[0].confirmed = false
      if (mode === 'position') Object.assign(a.objects[0], { positionM: null })
      const answer = dialogue(a).ask('june', 'How far apart are the fridge and faucet in record A?').answer
      expect(answer).toContain('need both confirmed points')
      expect(answer).not.toMatch(/\d (?:cm|m)\b/)
    }
  })

  it('asks for clarification on ambiguous names but permits an exact longer label', () => {
    const a = record(false)
    const b = record(true)
    for (const visit of [a, b]) visit.objects[1].label = 'Wall lamp'
    const { ask } = dialogue(a, b)
    expect(ask('iris', 'Where is the lamp?').answer).toMatch(/More than one point/)
    expect(ask('iris', 'Did the desk lamp move?').objectId).toBe(id(8))
  })

  it('only confirms measured motion when both the distance and error rules pass', () => {
    const a = record(false)
    const b = record(true)
    for (const visit of [a, b]) {
      visit.objects[0].accuracyM = 0.02
      visit.roomName = 'Test room'
    }
    b.objects[0].positionM = [0.5, 0, 0]
    expect(dialogue(a, b).ask('june', 'Did the fridge move?').answer).toContain('moved 0.50 m')
    b.objects[0].accuracyM = 0.49
    expect(dialogue(a, b).ask('june', 'Did the fridge move?').answer).not.toContain(' moved')
  })

  it('defers to the app’s safety and identity responses before asking about the room', () => {
    const { ask } = dialogue()
    expect(ask('iris', 'Are you a real person?').answer).toContain('AI')
    expect(ask('oscar', 'I am having a heart attack').answer).not.toContain('Test room')
  })
})
