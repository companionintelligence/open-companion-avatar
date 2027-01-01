/**
 * Featured presets in EnterLocus/locus-web, src/core/scenes.json at c0ca79f.
 * These IDs select a whole composition, including its starting seat and time.
 * Keep the original order. Older aliases and browser saves are not presets.
 */
export const LOCUS_SCENES = [
  { id: 'ocean-line', title: 'Ocean Line', about: 'Ride the rails across a turquoise sea.' },
  { id: 'crescent-shore', title: 'Crescent Shore', about: 'Watch the surf break around the sea stacks.' },
  { id: 'atrium-clouds', title: 'Atrium at Dusk', about: 'Take the window desk above the clouds.' },
  { id: 'fireworks', title: 'Hanabi by the Sea', about: 'Watch fireworks rise from the bay.' },
  { id: 'totality', title: 'Totality Above the Clouds', about: 'Follow a solar eclipse from the tea deck.' },
  { id: 'rainy-crescent', title: 'Rainy Crescent Bay', about: 'Look past the rain on the gallery windows.' },
  { id: 'reef', title: 'Beneath the Reef', about: 'Spot a turtle among the coral and kelp.' },
  { id: 'winter', title: 'Fireside Snow', about: 'Settle by the fire as snow falls on the ridge.' },
  { id: 'aurora', title: 'Northern Lights', about: 'Watch green curtains ripple over black ice.' },
  { id: 'cloud-garden', title: 'Cloud Garden', about: 'Look for floating islands beyond the porch.' },
  { id: 'cloud-villa', title: 'Villa in the Clouds', about: 'Catch sunset by the terrace fire.' },
  { id: 'tidal-veranda', title: 'Breaking Waves', about: 'Follow the tide from a shaded veranda.' },
  { id: 'shallow-bay-lighthouse', title: 'Shallow Bay Lighthouse', about: 'See the bay from inside the lantern room.' },
  { id: 'cloud-promenade', title: 'Endless Colonnade', about: 'Trace the curve of the columns into the sunset.' },
  { id: 'starry-night', title: 'Under the Milky Way', about: 'Stargaze from a seaside terrace.' },
  { id: 'orbit', title: 'Low Earth Orbit', about: 'Trace a coastline through the capsule windows.' },
  { id: 'event-horizon', title: 'Event Horizon: Ring', about: 'Watch light bend around a black hole.' }
] as const

export type LocusId = (typeof LOCUS_SCENES)[number]['id']

export function locusInUrl(search: string): LocusId | undefined {
  const query = new URLSearchParams(search)
  if (query.has('env') || query.has('studio')) return
  const requested = query.get('locus')
  return LOCUS_SCENES.find(({ id }) => id === requested)?.id
}
