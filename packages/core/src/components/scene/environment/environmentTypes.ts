/** Keep the picker independent of Three and the lazy-loaded meshes. */
export const DIORAMAS = {
  'cinder-gate': { title: 'Cinder Gate', action: 'Open the gate', accent: '#ffbd76', still: 12.15, gesture: 'Looking' },
  tidewatch: { title: 'Tidewatch', action: 'Call the tide', accent: '#93f5f2', still: 12.05, gesture: 'Pointing-Forward' },
  'aurora-post': { title: 'Aurora Post', action: 'Grow the ice', accent: '#bcf6cf', still: 13.62, gesture: 'Surprised' },
  'storm-orchard': { title: 'Storm Orchard', action: 'Light the mill', accent: '#ffce74', still: 12.03, gesture: 'Reacting' },
  'star-ferry': { title: 'Star Ferry', action: 'Call the ferry', accent: '#b3c4ff', still: 14.77, gesture: 'Salute' }
} as const

export type DioramaId = keyof typeof DIORAMAS
export const isDiorama = (id?: string | null): id is DioramaId => !!id && Object.hasOwn(DIORAMAS, id)

/** Every scene's id, as `?env=` spells it. */
export type EnvironmentPreset =
  | 'none'
  | 'gaussian-workshop'
  | 'datacenter-1970s'
  | 'museum-1960s'
  | 'museum-1970s'
  | 'museum-1980s'
  | 'museum-1990s'
  | 'retrofutura'
  | 'kitchen'
  | 'workshop'
  | 'observatory'
  | 'record-shop'
  | DioramaId
