import { directedInteraction, solo, type SceneCompany } from './directedInteraction'
export type { SceneCompany, SceneReceipt, SceneRequest } from './directedInteraction'
import { RealRoomState } from './realRoom'
import { commandsFor } from './stageCommands'
import { pointedThing, direct, director, sensedFloor, StageState } from './stageService'

export type InteractionResult = {
  status: 'invalid' | 'stale' | 'unavailable' | 'accepted'
}

function isRequest(value: unknown): value is { visit: number; revision: number; command: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== 3 || !['visit', 'revision', 'command'].every((key) => keys.includes(key))) return false
  const { visit, revision, command } = value as Record<string, unknown>
  return (
    Number.isSafeInteger(visit) &&
    Number.isSafeInteger(revision) &&
    typeof command === 'string' &&
    command.length > 0 &&
    command.length <= 128
  )
}

/**
 * Keep one instance per session. Only project authored nouns and the local button vocabulary.
 * No room mesh, coordinates, visitor notes, generated text or arbitrary Action objects cross this boundary.
 */
function observer(readSceneId: () => string, people: () => SceneCompany, focus: () => string | undefined) {
  let previous: string | undefined
  let revision = 0

  function sample() {
    const { ready, busy, visit, using, carrying, placements } = StageState.get()
    const room = RealRoomState.get().state
    const sensed = room !== 'off' || !!sensedFloor()
    const tracking = room === 'off' ? (sensed ? 'sensed' : 'authored') : room
    const stage = director.stage
    const seen = new Set<string>()
    const ambiguous = stage.things.some(({ id }) => {
      if (!id || seen.has(id)) return true
      seen.add(id)
      return false
    })
    const things = sensed || ambiguous || !ready ? [] : stage.things
    const pointed = focus() ?? pointedThing()
    const { actor, guests, permits } = people()
    const objects = things.map(({ id, label, portable, slot, use }) => ({
      id,
      label,
      pointed: id === pointed,
      ...(slot && { surface: true }),
      ...(use && { active: using.includes(id) }),
      ...(portable && {
        held: id === carrying,
        at: id === carrying ? undefined : (placements?.get(id) ?? portable.home)
      })
    }))
    // Resolve back to the site's current commands, never to actions supplied by the caller.
    const offered =
      busy || !things.length
        ? []
        : commandsFor(stage, StageState.get()).show.filter(
            ({ id }) => /^(?:use|grab|place|show)-/.test(id) && id.length <= 128 && permits(id)
          )
    const commands = offered.map(({ id }) => id)
    if (ready) commands.push('stop')
    const state = {
      schema: 'companion.scene/1' as const,
      sceneId: sensed ? 'real-room' : readSceneId(),
      visit,
      tracking,
      actor: sensed ? '' : actor.id,
      guests: sensed || !ready ? [] : guests.map(({ id, name, pronoun }) => ({ id, name, pronoun })),
      ready,
      busy,
      objects,
      commands
    }
    const fingerprint = JSON.stringify([state, actor.body])
    if (previous !== fingerprint) {
      previous = fingerprint
      revision++
    }
    return { snapshot: { ...state, revision }, offered }
  }

  function request(input: unknown): InteractionResult {
    if (!isRequest(input)) return { status: 'invalid' }
    const { snapshot, offered } = sample()
    // Stopping must remain available after a move, tracking loss or a scene transition.
    if (input.command !== 'stop' && (input.visit !== snapshot.visit || input.revision !== snapshot.revision))
      return { status: 'stale' }
    const actions =
      input.command === 'stop'
        ? [{ do: 'stop' } as const]
        : offered.find(({ id }) => id === input.command)?.actions
    if (!actions || !direct(actions)) return { status: 'unavailable' }
    // Consume this observation immediately, before the Director's next animation tick.
    previous = undefined
    return { status: 'accepted' }
  }

  return {
    sample,
    request,
    consume: () => {
      previous = undefined
    }
  }
}

export type SceneObservation = ReturnType<ReturnType<typeof observer>['sample']>['snapshot']

export function createSceneInteraction(
  readSceneId: () => string,
  people: () => SceneCompany = solo,
  focus: () => string | undefined = () => undefined
) {
  const { sample, request, consume } = observer(readSceneId, people, focus)
  return { observe: () => sample().snapshot, request, ...directedInteraction(sample, people, consume) }
}
