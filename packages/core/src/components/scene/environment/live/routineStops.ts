import { clear, distance, nearestFree, type Point } from '@ci-avatar/engine/walk'
import type { JourneyId } from '../environmentTypes'
import type { JourneyScene } from './episodes'

type Index = 0 | 1 | 2
type Day = [string, string, string]
type Schedule = [Day, Day, Day]

// Actor order is lead, partner, local host. At home the third route lets a
// visitor do an errand for the host without summoning them from their post.
const homes: Record<JourneyId, Schedule> = {
  retrofutura: [
    ['show-panel', 'show-screen', 'show-bay-two'],
    ['show-tapes', 'show-bay-two', 'show-panel'],
    ['show-panel', 'show-bay-two', 'show-tapes']
  ],
  kitchen: [
    ['show-herbs', 'start-stove', 'show-jars'],
    ['show-jars', 'show-herbs', 'start-radio'],
    ['show-jars', 'show-herbs', 'start-lamp']
  ],
  workshop: [
    ['start-bicycle', 'start-wheel', 'show-tools'],
    ['start-bicycle', 'show-window', 'start-lamp'],
    ['start-bicycle', 'show-window', 'start-wheel']
  ],
  observatory: [
    ['start-orrery', 'start-telescope', 'show-sky'],
    ['start-telescope', 'show-moon', 'show-sky'],
    ['start-telescope', 'start-lantern', 'show-sky']
  ],
  'record-shop': [
    ['show-sleeves', 'show-bins', 'start-turntable'],
    ['show-bins', 'show-loudspeakers', 'start-turntable'],
    ['show-loudspeakers', 'show-bins', 'start-neon']
  ],
  'old-gate': [
    ['show-maps', 'show-column', 'start-gate'],
    ['show-maps', 'start-gate', 'show-column'],
    ['start-gate', 'show-column', 'show-maps']
  ],
  'northern-lights': [
    ['show-camera', 'start-crystals', 'show-lantern'],
    ['start-aurora', 'show-camera', 'show-lantern'],
    ['start-crystals', 'show-lantern', 'start-aurora']
  ],
  'star-deck': [
    ['start-helm', 'start-shield', 'show-hole'],
    ['show-tree', 'show-hole', 'start-shield'],
    ['start-shield', 'show-tree', 'show-hole']
  ],
  'concert-stage': [
    ['start-sparks', 'show-drums', 'start-lights'],
    ['start-lights', 'start-smoke', 'show-drums'],
    ['start-smoke', 'start-lights', 'show-drums']
  ],
  'datacenter-1970s': [
    ['show-ramac', 'show-plugboard', 'show-disk'],
    ['start-tape', 'show-plugboard', 'show-cabinets'],
    ['show-disk', 'show-ramac', 'start-tape']
  ],
  'museum-1960s': [
    ['start-tape', 'show-reader', 'show-printer'],
    ['show-cpu', 'show-reader', 'show-printer'],
    ['show-printer', 'show-cpu', 'show-reader']
  ],
  'museum-1970s': [
    ['start-altair', 'show-apple', 'show-cray'],
    ['show-apple', 'start-altair', 'show-vax'],
    ['start-altair', 'show-apple', 'show-cray']
  ],
  'museum-1980s': [
    ['show-microvax', 'show-c64', 'show-mac'],
    ['show-mac', 'start-amiga', 'show-c64'],
    ['show-c64', 'show-mac', 'start-amiga']
  ],
  'museum-1990s': [
    ['show-next', 'show-thinkpad', 'start-imac'],
    ['show-pentium', 'start-imac', 'show-next'],
    ['show-thinkpad', 'show-next', 'show-pentium']
  ],
  'cinder-gate': [
    ['show-arch', 'show-aqueduct', 'show-lantern'],
    ['show-lantern', 'show-arch', 'start-searchlight'],
    ['show-aqueduct', 'show-lantern', 'show-arch']
  ],
  tidewatch: [
    ['show-windsock', 'show-boathouse', 'start-searchlight'],
    ['show-life-ring', 'start-searchlight', 'show-boathouse'],
    ['show-boathouse', 'show-life-ring', 'show-windsock']
  ],
  'aurora-post': [
    ['show-ice-basin', 'show-field-case', 'show-lodge'],
    ['show-field-case', 'show-lodge', 'start-searchlight'],
    ['show-lodge', 'show-ice-basin', 'show-field-case']
  ],
  'storm-orchard': [
    ['show-pear-tree', 'show-windmill', 'show-coil'],
    ['show-coil', 'show-pear-tree', 'start-searchlight'],
    ['show-windmill', 'show-coil', 'show-pear-tree']
  ],
  'star-ferry': [
    ['show-dish', 'show-landing-pad', 'show-airlock'],
    ['show-landing-pad', 'show-dish', 'start-searchlight'],
    ['show-airlock', 'show-dish', 'show-landing-pad']
  ],
  'gaussian-workshop': [
    ['show-measure', 'show-drill', 'show-armchair'],
    ['show-plant', 'show-armchair', 'show-measure'],
    ['show-armchair', 'show-measure', 'show-plant']
  ],
  none: [
    ['wave', 'clap', 'bow'],
    ['clap', 'bow', 'wave'],
    ['bow', 'wave', 'clap']
  ]
}

// The equipment behind these keys is different at each destination. Save
// the guest's switch and the finale for the visitor's explicit story choices.
const field: Schedule = [
  ['start-radio-post', 'show-cargo', 'start-desk'],
  ['start-desk', 'start-radio-post', 'show-cargo'],
  ['show-cargo', 'start-desk', 'start-radio-post']
]

export function routineBeat(id: JourneyId, away: boolean, actor: Index, slot: Index): string {
  if (away && id === 'kitchen' && actor === 2 && slot === 0) return 'show-garden'
  return (away ? field : homes[id])[actor][slot]
}

export function routinePoint(scene: JourneyScene, actor: Index, slot: Index): Point | undefined {
  const { things } = scene.stage
  const key = routineBeat(
    scene.id,
    things.some((t) => t.id === 'guest'),
    actor,
    slot
  )
  return things.find((t) => t.id === key.replace(/^(show|start)-/, ''))?.stand
}

// Reserve a second mark at this prop, not the collaborator's unrelated job
// across the room. Prefer the open side of the shot, away from the controls.
export function projectMark(scene: JourneyScene, stand: Point, peers: (Point | undefined)[] = []) {
  const floor = scene.stage.floor
  const clearOfLead = (p: Point) => distance(stand, p) >= 0.93 && distance(stand, p) <= 1.65 && clear(stand, p, floor)
  const room = (p: Point) => clearOfLead(p) && peers.every((peer) => !peer || distance(p, peer) > 0.83)
  for (const side of [1, -1]) {
    const target = { x: stand.x + 1.11 * side, z: stand.z - 0.2 }
    const point = nearestFree(target, floor, 0.72, room)
    if (point) return point
  }
  return nearestFree(stand, floor, 1.65, room) ?? nearestFree(stand, floor, 1.65, clearOfLead)
}
