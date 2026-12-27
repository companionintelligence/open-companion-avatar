import type { AvatarOptions } from '../../avatar/AvatarOptions'
import type { JourneyId } from '../environmentTypes'

// Reserve a distinct adult performer for each visitor to the second location.
// Use catalog keys so the renderer can keep the same rig and clip selection.
export const guestModels: Record<JourneyId, keyof typeof AvatarOptions> = {
  'old-gate': 'Rocketbox Business Female 02',
  'northern-lights': 'Rocketbox Male Adult 06',
  'star-deck': 'Rocketbox Medical Male 01',
  'concert-stage': 'Rocketbox Female Adult 06',
  kitchen: 'Rocketbox Gardener Male 01',
  workshop: 'Rocketbox Medical Female 03',
  observatory: 'Rocketbox Male Adult 11',
  'record-shop': 'Rocketbox Business Female 04',
  retrofutura: 'Rocketbox Business Male 05',
  'datacenter-1970s': 'Rocketbox Business Female 03',
  'museum-1960s': 'Rocketbox Business Female 01',
  'museum-1970s': 'Rocketbox Business Male 07',
  'museum-1980s': 'Rocketbox Male Adult 12',
  'museum-1990s': 'Rocketbox Construction Female 01',
  'gaussian-workshop': 'Rocketbox Female Adult 12',
  none: 'Rocketbox Male 01',
  'cinder-gate': 'Rocketbox Business Male 04',
  tidewatch: 'Rocketbox Female Adult 15',
  'aurora-post': 'Rocketbox Construction Male 03',
  'storm-orchard': 'Rocketbox Male Adult 14',
  'star-ferry': 'Rocketbox Pilot Female 02'
}
