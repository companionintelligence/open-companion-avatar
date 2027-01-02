import { LOCUS_SCENES, type LocusId } from '../../../gallery/locusScenes'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import { ORB_AVATAR_OPTIONS } from '../../avatar/orb/orbCatalog'
import { ANIMAL_AVATAR_OPTIONS } from '../../avatar/animalCatalog'

export type Exchange = { visitor: string; guide: string }
export type Keepsakes = { notes: string[]; view?: true; signal?: true }
export type LocusTurn = {
  id: LocusId
  model: string
  text: string
  lit: boolean
  recent: Exchange[]
  memory?: Keepsakes
}

export const maxQuestion = 440
export const maxTurns = 6
const bounded = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim()

// Never accept cue tags, links, action directives or empty responses as spoken words.
export function isDialogue(value: unknown): value is string {
  return bounded(value, 480) && !/[<>{}[\]`*]|https?:|www\./i.test(value)
}

export function exchanges(value: unknown): value is Exchange[] {
  return Array.isArray(value) && value.length <= maxTurns && value.every(pair =>
    pair && bounded(pair.visitor, maxQuestion) && isDialogue(pair.guide))
}

const catalog = new Set<string>(Object.values({ ...AvatarOptions, ...ANIMAL_AVATAR_OPTIONS, ...ORB_AVATAR_OPTIONS }))

export function knownGuide(model: string) {
  return catalog.has(model)
}

export function keepsakes(value: unknown, limit: number): value is Keepsakes {
  if (!value || typeof value !== 'object') return false
  const { notes, view, signal } = value as Keepsakes
  return Array.isArray(notes) && notes.length <= limit && notes.every(note => bounded(note, 160)) &&
    (view === undefined || view === true) && (signal === undefined || signal === true)
}

export function validTurn(turn: LocusTurn) {
  return !!turn && LOCUS_SCENES.some(({ id }) => turn.id === id) && knownGuide(turn.model) &&
    bounded(turn.text, maxQuestion) && typeof turn.lit === 'boolean' && exchanges(turn.recent) &&
    (turn.memory === undefined || keepsakes(turn.memory, 4))
}

// A recorded plan is a topic for the next conversation, never a queued action.
export function plannedStop(note: string, sight: string) {
  const text = note.toLowerCase().replace(/’/g, "'").replace(/[,!?.]/g, '')
  const task = text.replace(/^(?:next time (?:let's |we should )?|remember to |we agreed to )/, '')
  if (task === text) return
  if (/^(?:turn on|light|switch on) (?:our |the )?(?:signal|lamp|signal lamp)$/.test(task)) return 'signal'
  if (['see', 'visit', 'look at', 'show me', 'explore'].some(verb =>
    task === verb + ' the ' + sight.toLowerCase() || task === verb + ' the view')) return 'view'
}
