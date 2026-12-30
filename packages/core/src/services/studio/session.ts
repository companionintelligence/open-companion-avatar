import { createSimpleStore } from '@hexafield/simple-store'
import type { Character } from '../characters/characters'

/** Only a visitor's explicit Use action changes the agent. Preview never changes the prompt. */
export type Light = 'studio' | 'warm_amber' | 'cool_azure' | 'clean_white'
export interface Performance {
  character: Character
  light: Light
  manner: string
  voicePreset: string
}
export const StudioPerformance = createSimpleStore<{ current?: Performance }>({})
export const performing = (source: string | undefined | null) => {
  const role = StudioPerformance.get().current
  return source && role?.character.source === source ? role.character : undefined
}
export const StudioRig = createSimpleStore<{
  source: string
  slots: string[]
  tier: string
  channels: number
  shapes: number
  direct?: number
}>({
  source: '',
  slots: [],
  tier: '',
  channels: 0,
  shapes: 0
})
