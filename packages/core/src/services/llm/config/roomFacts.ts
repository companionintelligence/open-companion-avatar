import { bay07 } from '../../../components/scene/environment/scenes/bay07'
import { machineRoom } from '../../../components/scene/environment/scenes/machineRoom'
import type { SceneSpec } from '../../../components/scene/environment/scenes/sceneSpec'
import { ROSTER } from '../../characters/roster'
import { plain } from './scriptedReply'

/** A local exhibit label. Neither its source nor its wording comes from a model or a visitor. */
export interface RoomFact {
  readonly id: string
  readonly sceneId: string
  readonly title: string
  readonly question: string
  readonly answer: string
  readonly source: string
}

// Keep the same object identity and recorded lines as the walking tour. Where a label is
// abridged for speech, it only draws on the named objects' line and demonstration (use.line).
function exhibit(scene: SceneSpec, id: string, question: string, answer?: string): RoomFact {
  const thing = scene.stage.things.find((item) => item.id === id)
  if (!thing?.line) throw new Error(`Missing room guide entry for ${scene.id}/${id}`)
  return {
    id: `${scene.id}.${id}`,
    sceneId: scene.id,
    title: thing.label,
    question,
    answer: answer ?? thing.line,
    source: `${scene.label} · ${thing.label}`
  }
}

const tape = exhibit(
  machineRoom,
  'tape',
  'What do the tape drives do?',
  'These drives read magnetic tape by winding past the earlier files to reach the one you want.'
)
const alto = exhibit(
  machineRoom,
  'alto',
  'What is the Xerox Alto?',
  'The Xerox Alto is a 1973 computer with a mouse, windows and a screen shaped like a page.'
)
const connection: RoomFact = {
  id: 'datacenter-1970s.tape-alto',
  sceneId: machineRoom.id,
  title: 'Tape and the Alto',
  question: 'Are the tape drives connected to the Alto?',
  answer:
    'The room guide lists the IBM tape unit and the Xerox Alto separately. It doesn’t say they’re connected.',
  source: `${tape.source} + ${alto.title}`
}

export const roomFacts: readonly RoomFact[] = [
  tape,
  exhibit(machineRoom, 'cards', 'What are punch cards for?'),
  exhibit(
    machineRoom,
    'ramac',
    'What is the RAMAC?',
    'The RAMAC stored about five million characters on fifty spinning platters in 1956.'
  ),
  alto,
  exhibit(machineRoom, 'disk', 'How much did the disk unit hold?'),
  exhibit(
    machineRoom,
    'cp500',
    'What is the CP-500?',
    'This CP-500 was built in Brazil by Prologica in 1982.'
  ),
  exhibit(
    machineRoom,
    'plugboard',
    'How does the plugboard work?',
    'Operators changed the job by moving wires on the plugboard. One misplaced wire could change the payroll.'
  ),
  exhibit(
    machineRoom,
    'cabinets',
    'What are those grey cabinets?',
    'Those cabinets are IBM 1401 computers. They were a common sight in computer rooms in the 1960s.'
  ),
  connection,
  exhibit(bay07, 'tapes', 'What do the tape drives do?'),
  exhibit(bay07, 'screen', 'What is on the green screen?'),
  exhibit(bay07, 'panel', 'What do the amber lights mean?'),
  exhibit(bay07, 'bay-two', 'What is the second tape bank for?')
]

export const roomFactsFor = (sceneId?: string): readonly RoomFact[] =>
  roomFacts.filter((fact) => fact.sceneId === sceneId)

export const roomFactById = (id?: string): RoomFact | undefined => roomFacts.find((fact) => fact.id === id)

const names = new Set(ROSTER.flatMap((shelf) => shelf.avatars.map(({ name }) => plain(name))))

// Only direct questions about a whole exhibit. Stage aliases like "memory", "computer",
// "cards" and "screen" alone are too broad for ordinary chat.
const subjects: Record<string, RegExp> = {
  tape: /^(?:ibm |magnetic )?tape (?:units?|drives?|machines?)$/,
  cards: /^(?:punch|punched) cards?$/,
  ramac: /^(?:ibm )?ramac(?: 305)?$/,
  alto: /^(?:xerox )?alto$/,
  disk: /^(?:ibm )?disk (?:storage|drives?|units?)$/,
  cp500: /^(?:prologica )?cp ?500$/,
  plugboard: /^plug ?board$/,
  cabinets: /^(?:ibm 1401s?|gr[ae]y cabinets)$/,
  screen: /^green (?:screens?|monitors?|trace)$/,
  panel: /^(?:(?:status|amber) (?:lights|lamps|panel))$/,
  'bay-two': /^(?:second tape bank|other tape drives|backup tapes)$/
}

/** Never match a command, a mention in a longer request, or an exhibit from a different room. */
export function roomFactFor(question: string, sceneId?: string): RoomFact | undefined {
  const entries = roomFactsFor(sceneId)
  if (!entries.length) return
  let words = plain(question).replace(/^(?:hi|hey|hello) /, '')
  const first = words.split(' ', 1)[0]
  if (names.has(first)) words = words.slice(first.length + 1)
  words = words
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/, '')
    .replace(/ please$/, '')
    .replace(/ (?:give me|in|answer in) (?:one|a) (?:short )?sentence$/, '')
  const exact = entries.find((fact) => plain(fact.question) === words)
  if (exact) return exact
  if (
    sceneId === machineRoom.id &&
    /^(?:are|is) (?:the |those |these )?tape (?:drives?|units?) (?:connected|attached|wired) to (?:the )?(?:xerox )?alto$/.test(
      words
    )
  )
    return connection

  const asked = words.match(
    /^(?:what (?:is on|is|are|do|does|about)|how (?:do|does)|explain|tell me about|describe) (?:a |an |the |that |this |those |these )?(.+)$/
  )
  if (!asked) return
  const subject = asked[1]
    .replace(/ (?:do|mean|work|for|used for)$/, '')
    .replace(/ (?:behind you|in this room|here|in bay (?:07|seven))$/, '')
  return entries.find((fact) => {
    const key = fact.id.split('.')[1]
    return subjects[key === 'tapes' ? 'tape' : key]?.test(subject)
  })
}
