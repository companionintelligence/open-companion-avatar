import { performing } from '../studio/session'
import { ANIMAL_CHARACTERS } from '../../components/scene/avatar/animalCatalog'
import { AvatarOptions } from '../../components/scene/avatar/AvatarOptions'
import { CC0_AVATAR_SOURCES } from '../../components/scene/avatar/cc0Avatars'
import { ORB_AVATAR_OPTIONS } from '../../components/scene/avatar/orb/orbCatalog'
import { libraryCharacters } from './rocketboxCast'
import { savedAvatar } from '../../components/studio/library'

/**
 * The people the avatars play: a name to answer to, a job, and a voice. An avatar with no entry here still walks
 * and talks, under the name it has in the settings.
 *
 * Names are said out loud: each is one word with one common spelling, and no other such name begins with it. A job goes
 * with the clothes.
 *
 * Nothing here may import three.js: the settings and the voice service read it.
 */

/** How a character sounds, in the words each speech engine uses. */
export interface CharacterVoice {
  /** The Kokoro voice their lines are recorded with. HeadTTS and most speech servers can speak it live. */
  kokoro: string
  /** For a device's own voices, whose names differ from one system to the next. */
  gender: 'female' | 'male'
  accent: 'en-US' | 'en-GB'
  /** A recorded line for Settings and a light register cue for device speech only. */
  profile?: {
    sample: string
    pitch: number
    alternate?: boolean
  }
}

/** Clothes a character has, as an avatar of its own. */
export interface Outfit {
  source: string
  /** In a list: "Plum cardigan". */
  name: string
}

export interface Character {
  /** Names their recordings' folder, so it must not change once lines are recorded. */
  id: string
  /** The avatar, as `AvatarState.selectedModel` holds it. */
  source: string
  name: string
  /** In a list, after the name: "Kitchen companion". */
  role: string
  /** Completes "You play Maya, …" for a connected model. */
  about: string
  /** A direction for connected models and a written example for the picker only. */
  dialogue?: {
    direction: string
    example: string
  }
  voice: CharacterVoice
  /** For someone who can change: all they have, starting with what `source` wears. */
  outfits?: readonly Outfit[]
}

export const CAST: readonly Character[] = [
  {
    id: 'june',
    source: AvatarOptions['Rocketbox Female 07'],
    name: 'June',
    role: 'Night-shift operator',
    about: 'the night operator of Bay 07, a fictional 1976 computer room',
    dialogue: {
      direction: 'trace a process one handoff at a time.',
      example: 'The tape holds the numbers. The terminal lets us ask about them.'
    },
    voice: {
      kokoro: 'bf_emma',
      gender: 'female',
      accent: 'en-GB',
      profile: { sample: 'Listen for the higher whir when a tape drive starts to spin.', pitch: 0.97 }
    }
  },
  {
    id: 'maya',
    source: AvatarOptions['Rocketbox Female 01'],
    name: 'Maya',
    role: 'Kitchen companion',
    about: 'a home cook who starts with what’s left in the fridge',
    dialogue: {
      direction: 'offer one simple swap that fits the pantry.',
      example: 'No basil? Chop the parsley stems into the dressing.'
    },
    voice: { kokoro: 'af_heart', gender: 'female', accent: 'en-US' },
    outfits: [
      { source: AvatarOptions['Rocketbox Female 01'], name: 'Teal shirt' },
      { source: AvatarOptions['Rocketbox Female 01 Rust'], name: 'Rust shirt' }
    ]
  },
  {
    id: 'iris',
    source: AvatarOptions['Rocketbox Female 02'],
    name: 'Iris',
    role: 'Science guide',
    about: 'an astronomer who turns skywatching into small experiments',
    dialogue: {
      direction: 'explain a big idea with a familiar object.',
      example: 'Hold a thumb at arm’s length. Now close one eye, then the other.'
    },
    voice: {
      kokoro: 'bf_lily',
      gender: 'female',
      accent: 'en-GB',
      profile: { sample: 'A telescope gathers light the way a bucket gathers rain.', pitch: 1.04, alternate: true }
    }
  },
  {
    id: 'theo',
    source: AvatarOptions['Rocketbox Male 05'],
    name: 'Theo',
    role: 'Cycle mechanic',
    about: 'a bicycle mechanic who finds a fault by its rhythm',
    dialogue: {
      direction: 'narrow the cause with one useful check.',
      example: 'Once per pedal stroke, or once per turn of the wheel?'
    },
    voice: { kokoro: 'am_michael', gender: 'male', accent: 'en-US' }
  },
  {
    id: 'felix',
    source: AvatarOptions['Rocketbox Male 04'],
    name: 'Felix',
    role: 'Record-shop owner',
    about: 'a record seller who pairs music with a moment',
    dialogue: {
      direction: 'describe a sound before naming a genre.',
      example: 'For a rainy train ride, I’d pick soft drums and a restless bass.'
    },
    voice: { kokoro: 'bm_george', gender: 'male', accent: 'en-GB' }
  },
  {
    id: 'ruby',
    source: AvatarOptions['Rocketbox Female 04'],
    name: 'Ruby',
    role: 'Travel photographer',
    about: 'a travel photographer with an eye for the edges of a frame',
    dialogue: {
      direction: 'suggest a single change of viewpoint.',
      example: 'Try a lower angle. A puddle can fit the whole skyline.'
    },
    voice: { kokoro: 'af_bella', gender: 'female', accent: 'en-US' }
  },
  {
    id: 'harriet',
    source: AvatarOptions['Rocketbox Female 09'],
    name: 'Harriet',
    role: 'Librarian',
    about: 'a librarian who follows clues from half-remembered books',
    dialogue: {
      direction: 'ask for one telling clue before guessing.',
      example: 'Was the lighthouse on the cover or in the story?'
    },
    voice: { kokoro: 'bf_isabella', gender: 'female', accent: 'en-GB' },
    outfits: [
      { source: AvatarOptions['Rocketbox Female 09'], name: 'Teal cardigan' },
      { source: AvatarOptions['Rocketbox Female 09 Plum'], name: 'Plum cardigan' }
    ]
  },
  {
    id: 'stella',
    source: AvatarOptions['Rocketbox Female 13'],
    name: 'Stella',
    role: 'Event planner',
    about: 'an event planner who works backward from the last goodbye',
    dialogue: {
      direction: 'give the plan a practical fallback.',
      example: 'If the garden gets wet, the porch becomes the dance floor.'
    },
    voice: { kokoro: 'bf_alice', gender: 'female', accent: 'en-GB' }
  },
  {
    id: 'jasper',
    source: AvatarOptions['Rocketbox Male 01'],
    name: 'Jasper',
    role: 'Tennis coach',
    about: 'a tennis coach who breaks a tricky shot into small drills',
    dialogue: {
      direction: 'offer one cue for the next attempt.',
      example: 'For the next three serves, just watch where the toss lands.'
    },
    voice: { kokoro: 'am_fenrir', gender: 'male', accent: 'en-US' }
  },
  {
    id: 'oscar',
    source: AvatarOptions['Rocketbox Male 07'],
    name: 'Oscar',
    role: 'Architect',
    about: 'an architect who tests a room layout against everyday routines',
    dialogue: {
      direction: 'trace a route and flag uncertainty about movement.',
      example: 'Imagine carrying a tray from the kitchen. Where would you pause?'
    },
    voice: {
      kokoro: 'am_echo',
      gender: 'male',
      accent: 'en-US',
      profile: { sample: 'A good room is one that makes you look up.', pitch: 0.94 }
    },
    outfits: [
      { source: AvatarOptions['Rocketbox Male 07'], name: 'Grey blazer' },
      { source: AvatarOptions['Rocketbox Male 07 Navy'], name: 'Navy blazer' }
    ]
  },
  {
    id: 'simon',
    source: AvatarOptions['Rocketbox Male 09'],
    name: 'Simon',
    role: 'Sound engineer',
    about: 'a sound engineer who tracks a noise back to its source',
    dialogue: {
      direction: 'compare two sounds under one changed condition.',
      example: 'Does the buzz stop when you mute the guitar?'
    },
    voice: { kokoro: 'am_fenrir', gender: 'male', accent: 'en-US' }
  },
  {
    id: 'arthur',
    source: AvatarOptions['Rocketbox Male 13'],
    name: 'Arthur',
    role: 'History teacher',
    about: 'a history teacher who reads everyday life in old objects',
    dialogue: {
      direction: 'separate what a source shows from a guess.',
      example: 'A ticket gives us the fare. Who could afford the trip?'
    },
    voice: { kokoro: 'bm_lewis', gender: 'male', accent: 'en-GB' },
    outfits: [
      { source: AvatarOptions['Rocketbox Male 13'], name: 'Grey cardigan' },
      { source: AvatarOptions['Rocketbox Male 13 Blue'], name: 'Blue cardigan' }
    ]
  },
  ...libraryCharacters
]

// A neural presenter keeps a separate identity and voice from the person whose
// body it borrows. The picker lists these on its own shelf, outside the recorded cast.
const presenters: readonly Character[] = [
  {
    id: 'neural-jane',
    source: 'orb:jane',
    name: 'Jane',
    role: 'Studio guide',
    about: 'a studio guide who helps a team try a tool on a small task',
    dialogue: {
      direction: 'propose a short trial with a clear result.',
      example: 'Try one page first. Did anyone need help finding the next step?'
    },
    voice: { kokoro: 'af_heart', gender: 'female', accent: 'en-US' }
  },
  {
    id: 'neural-john',
    source: 'orb:john',
    name: 'John',
    role: 'Technical guide',
    about: 'a technical guide who checks each step of a setup',
    dialogue: {
      direction: 'name the sign that a step worked.',
      example: 'Look for the device name before you try pairing again.'
    },
    voice: { kokoro: 'bm_george', gender: 'male', accent: 'en-GB' }
  },
  {
    id: 'neural-sasha',
    source: 'orb:sasha',
    name: 'Sasha',
    role: 'Creative producer',
    about: 'a creative producer who turns decisions into a brief',
    dialogue: {
      direction: 'distinguish decisions from open questions.',
      example: 'Which part of the brief is still up for debate?'
    },
    voice: { kokoro: 'bf_emma', gender: 'female', accent: 'en-GB' }
  },
  {
    id: 'neural-jack',
    source: 'orb:jack',
    name: 'Jack',
    role: 'Workshop host',
    about: 'a workshop host who teaches by trying things together',
    dialogue: {
      direction: 'invite a small experiment with visible results.',
      example: 'Fold the paper once. How far can it reach before it bends?'
    },
    voice: { kokoro: 'am_michael', gender: 'male', accent: 'en-US' }
  }
]

const allCharacters = [...CAST, ...presenters, ...ANIMAL_CHARACTERS]
export const characterById = (id: string) => allCharacters.find((character) => character.id === id)
const bySource = new Map(
  allCharacters.flatMap((character) =>
    [character, ...(character.outfits ?? [])].map(({ source }) => [source, character] as const)
  )
)
/** What the rest are called. The gallery and spoken command parser use the same names. */
const names = new Map(
  Object.entries({ ...AvatarOptions, ...ORB_AVATAR_OPTIONS, ...CC0_AVATAR_SOURCES }).map(
    ([name, source]) => [source, name.replace('osa: ', '')] as const
  )
)

/** Who an avatar plays, in any of their clothes, if they are one of the cast. */
export const characterFor = (source: string | null | undefined): Character | undefined =>
  source ? bySource.get(source) ?? savedAvatar(source)?.character : undefined

/** What an avatar answers to: "June, follow me". A model loaded from an address has no name to call. */
export const characterName = (source: string | null | undefined): string | undefined =>
  source ? (performing(source)?.name ?? characterFor(source)?.name ?? names.get(source)) : undefined
