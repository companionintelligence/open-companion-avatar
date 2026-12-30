import type { Action, Move } from '@ci-avatar/engine/walk'
import type { StageCommands } from './stageCommands'

// Use the same movement orders for the gallery, XR, speech and keyboard.
// The animal plays its own embedded clips instead of retargeting a human gesture.
export const animalMoves = [
  { id: 'pose', label: 'Act cute', say: 'Act cute', actions: [{ do: 'perform', move: 'pose' }] },
  { id: 'yawn', label: 'Sleep', say: 'Go to sleep', actions: [{ do: 'perform', move: 'yawn' }] },
  { id: 'wake', label: 'Wake up', say: 'Wake up', actions: [{ do: 'stop' }] },
  { id: 'walk', label: 'Walk', say: 'Go for a walk', actions: [{ do: 'stroll' }] },
  { id: 'run', label: 'Run', say: 'Run around', actions: [{ do: 'stroll', how: 'quickly' }] }
] as const satisfies StageCommands['gestures']

export function animalCommands(commands: StageCommands): StageCommands {
  return {
    gestures: [...animalMoves],
    walk: commands.walk.filter(({ id }) => !['stand', 'sit', 'stroll'].includes(id)),
    show: commands.show.filter(({ id }) => id === 'tour' || id.startsWith('show-'))
  }
}

const phrases: Record<string, readonly Action[]> = Object.fromEntries(
  animalMoves.flatMap(({ say, label, actions }) => [say, label].map((key) => [key.toLowerCase(), actions]))
)

/** Only a complete command is an order. Leave questions like "Why do cats sleep?" alone. */
export function hearAnimal(text: string, name?: string): Action[] | undefined {
  let words = text.trim().toLowerCase().replace(/[.!]+$/, '')
  for (const call of [name?.trim().toLowerCase(), 'kitty', 'cat']) {
    if (call && (words.startsWith(call + ' ') || words.startsWith(call + ','))) {
      words = words.slice(call.length).replace(/^,?\s*/, '')
      break
    }
  }
  words = words.replace(/^please\s+/, '').replace(/,?\s+please$/, '')
  return Object.hasOwn(phrases, words) ? [...phrases[words]] : undefined
}

export function animalPose(move: Move) {
  return move === 'yawn' ? 'sleep' : 'act-cute'
}
