import type { Action, Move } from '@ci-avatar/engine/walk'
import type { AnimalId } from '../../components/scene/avatar/animalCatalog'
import type { StageCommand, StageCommands } from './stageCommands'

// The director has two in-place signals for each animal. The rig, command
// labels and screen-reader description must describe the same performance.
const tricks = {
  'maine-coon': {
    secondMove: 'yawn', calls: ['maine coon', 'kitty', 'cat'],
    tap: { clip: 'act-cute', label: 'Act cute', say: 'Act cute', deed: 'stands up on hind paws' },
    second: { clip: 'sleep', label: 'Sleep', say: 'Go to sleep', deed: 'curls up to sleep' }
  },
  'labrador-retriever': {
    secondMove: 'drink', calls: ['labrador retriever', 'labrador', 'dog', 'puppy'],
    tap: { clip: 'wag-tail', label: 'Wag tail', say: 'Wag your tail', deed: 'wags its tail' },
    second: { clip: 'eat', label: 'Eat', say: 'Have a treat', deed: 'lowers its head to eat' }
  },
  alpaca: {
    secondMove: 'drink', calls: ['alpaca'],
    tap: { clip: 'alert', label: 'Perk up', say: 'Look alert', deed: 'perks up and looks around' },
    second: { clip: 'idle-chew', label: 'Chew', say: 'Chew', deed: 'chews quietly' }
  }
} as const satisfies Record<AnimalId, unknown>

function signal(animal: AnimalId, move: Move) {
  const pair = tricks[animal]
  return move === pair.secondMove ? pair.second : pair.tap
}

export const animalPose = (animal: AnimalId, move: Move) => signal(animal, move).clip
export const animalDeed = (animal: AnimalId, move: Move) => signal(animal, move).deed

function gestures(animal: AnimalId): StageCommand[] {
  const { tap, second, secondMove: move } = tricks[animal]
  return [
    { id: 'wave', label: tap.label, say: tap.say, actions: [{ do: 'perform', move: 'wave' }] },
    { id: move, label: second.label, say: second.say, actions: [{ do: 'perform', move }] },
    ...(animal === 'maine-coon'
      ? [{ id: 'wake', label: 'Wake up', say: 'Wake up', actions: [{ do: 'stop' }] } as const]
      : []),
    { id: 'walk', label: 'Walk', say: 'Go for a walk', actions: [{ do: 'stroll' }] },
    { id: 'run', label: 'Run', say: 'Run around', actions: [{ do: 'stroll', how: 'quickly' }] }
  ]
}

export function animalCommands(commands: StageCommands, animal: AnimalId): StageCommands {
  return {
    gestures: gestures(animal),
    walk: commands.walk.filter(({ id }) => !['stand', 'sit', 'stroll'].includes(id)),
    show: commands.show.filter(({ id }) => id === 'tour' || id.startsWith('show-'))
  }
}

/** Only a complete command is an order. Leave questions like "Why do cats sleep?" alone. */
export function hearAnimal(animal: AnimalId, text: string, name?: string): Action[] | undefined {
  let words = text.trim().toLowerCase().replace(/[.!]+$/, '')
  for (const call of [name?.trim().toLowerCase(), ...tricks[animal].calls]) {
    if (call && (words.startsWith(call + ' ') || words.startsWith(call + ','))) {
      words = words.slice(call.length).replace(/^,?\s*/, '')
      break
    }
  }
  words = words.replace(/^please\s+/, '').replace(/,?\s+please$/, '')
  const match = gestures(animal).find(({ label, say }) => label.toLowerCase() === words || say.toLowerCase() === words)
  return match && [...match.actions]
}
