import type { JourneyId } from '../environmentTypes'
import type { Plant } from './botany'
import type { TreeSite } from './trees'
import { surveys, stalls } from './places'

type Vessel = 'clay' | 'oak' | 'rock' | 'iron' | 'glass' | 'slate'
type Grove = [TreeSite['kind'], string, number]
function habitat(
  label: string,
  line: string,
  vessel: Vessel,
  greens: [Plant, Plant, Plant],
  focus: [number, number],
  grove?: Grove
) {
  return { label, line, vessel, greens, focus, grove }
}

// The first specimen is an inspectable story object with a clear standing mark.
// Markers are in metres, in the same coordinate system as the walking floor.
export const habitats: Record<JourneyId, ReturnType<typeof habitat>> = {
  'old-gate': habitat(
    'Mason’s ivy', 'The oldest vine curls through a chisel mark. Rosa leaves a gap in the rubbing for that stem.',
    'rock', ['ivy', 'lavender', 'grass'], [-2.18, 5.14], ['oak', '#818443', 7.7]
  ),
  'northern-lights': habitat(
    'Darkroom seedlings', 'Erik covered the nursery light with a scarf. That orange patch on the first plate came from here.',
    'glass', ['fern', 'lettuce', 'basil'], [2.5, 5.3]
  ),
  'star-deck': habitat(
    'First true leaves', 'The newest lettuce leaves point away from the mirror. Tess marks their angle before anyone turns it.',
    'glass', ['lettuce', 'fern', 'basil'], [3.49, 5.15]
  ),
  'concert-stage': habitat(
    'Reed screen', 'The reeds lean towards the cheap seats. Jo ties a strip of cue tape to a stem to check the wind.',
    'oak', ['reed', 'lupine', 'daisy'], [-2.43, 4.78], ['willow', '#728c48', 8.6]
  ),
  kitchen: habitat(
    'Market basil',
    'Nell pinched off the flowering tips this morning. The seed packet still has Dad’s handwriting.',
    'clay',
    ['basil', 'lavender', 'lettuce'],
    [-1.5, 5.31],
    ['apple', '#719348', 5.6]
  ),
  workshop: habitat(
    'Finish-line poppies',
    'A strip of race ribbon is caught between the poppies. Lee recognises the missing rider’s colours.',
    'iron',
    ['poppy', 'grass', 'daisy'],
    [2.23, 5.18],
    ['birch', '#95ae52', 8.3]
  ),
  observatory: habitat(
    'Night garden',
    'One white petal is stuck to the dark slide. Finn can match it to the daisies beside the camera.',
    'slate',
    ['daisy', 'grass', 'lupine'],
    [-1.76, 4.84],
    ['pine', '#375c4d', 8.7]
  ),
  'record-shop': habitat(
    'Pier lavender',
    'Liv catches the scent of the lavender her aunt kept beside the old mixing desk.',
    'oak',
    ['lavender', 'ivy', 'grass'],
    [-2.74, 5.03],
    ['pine', '#44695b', 6.9]
  ),
  retrofutura: habitat(
    'Apron grass',
    'The taller grass bends toward bay seven. Sol checks which way the night crew brought the records in.',
    'iron',
    ['grass', 'poppy', 'daisy'],
    [3.33, 5.26],
    ['pine', '#4b624c', 6.2]
  ),
  'datacenter-1970s': habitat(
    'Loading bay lupines',
    'A punched card has blown under the lupines. Ben reads the date without disturbing the roots.',
    'slate',
    ['lupine', 'fern', 'grass'],
    [-3.02, 4.55],
    ['pine', '#456850', 10.8]
  ),
  'museum-1960s': habitat(
    'River reeds',
    'A waterline on the reeds shows where the archive steps flooded. June remembers moving the wage slips upstairs.',
    'rock',
    ['reed', 'daisy', 'fern'],
    [3.4, 5.09],
    ['willow', '#83a54b', 7.8]
  ),
  'museum-1970s': habitat(
    'Class garden',
    'Every lettuce has a numbered wooden marker. Tom suggests using the garden to teach the class about sorting.',
    'oak',
    ['lettuce', 'poppy', 'daisy'],
    [-2.83, 5.23],
    ['oak', '#95a943', 7.7]
  ),
  'museum-1980s': habitat(
    'Cinema daisies',
    'A daisy is pressed inside a ticket stub. Rose says her sister drew the same flower in the opening credits.',
    'clay',
    ['daisy', 'grass', 'lavender'],
    [-1.72, 5.01],
    ['birch', '#777f42', 9.2]
  ),
  'museum-1990s': habitat(
    'Relay dune grass',
    'A snag of blue cable hides in the grass. Sol remembers running a spare line to the school.',
    'rock',
    ['grass', 'reed', 'poppy'],
    [2.14, 5.74],
    ['pine', '#4c715d', 7.7]
  ),
  'cinder-gate': habitat(
    'Postbox ivy',
    'The ivy has grown around an old brass address plate. Bea traces the number with her thumb.',
    'slate',
    ['ivy', 'fern', 'poppy'],
    [-1.58, 5.1],
    ['oak', '#9b733e', 8.8]
  ),
  tidewatch: habitat(
    'Breakwater reeds',
    'Salt has dried on the reed tips. A twist of red line matches the pilot’s tow rope.',
    'rock',
    ['reed', 'grass', 'daisy'],
    [-2.61, 5.17]
  ),
  'aurora-post': habitat(
    'Polar nursery',
    'The first green leaves are up. Suri turns the insulated nursery away from the glare of the prism.',
    'glass',
    ['lettuce', 'basil', 'fern'],
    [-1.43, 5.44]
  ),
  'storm-orchard': habitat(
    'Orchard wildflowers',
    'A fallen apple has flattened the poppies. Jun remembers planting the strip with Gran.',
    'rock',
    ['poppy', 'daisy', 'grass'],
    [2.04, 4.27],
    ['apple', '#779637', 5.9]
  ),
  'star-ferry': habitat(
    'Galley hydroponics',
    'One rack is labelled for a crew of two. Ada checks which flight ordered the extra basil.',
    'glass',
    ['basil', 'lettuce', 'basil'],
    [3.51, 4.93]
  ),
  'gaussian-workshop': habitat(
    'Reference ferns',
    'The fronds moved between exposures. A soft edge on the scan follows the same curve.',
    'slate',
    ['fern', 'ivy', 'lavender'],
    [-1.68, 4.95],
    ['birch', '#81a04a', 7.8]
  ),
  none: habitat(
    'Backstage lavender',
    'Rose used a lavender sprig as a silent cue. A second sprig marks where the other actor should wait.',
    'oak',
    ['lavender', 'fern', 'ivy'],
    [-2.62, 5.27],
    ['oak', '#668342', 10.3]
  )
}

export type Bed = { x: number; z: number; radius: number; plant: Plant; tree?: number }

export function bedsFor(id: JourneyId) {
  const {
    focus: [x, z],
    greens,
    grove,
    vessel
  } = habitats[id]
  const { side, bend } = surveys[id]
  const beds: Bed[] = [{ x, z, radius: 0.59, plant: greens[0] }]
  // Exclude the work surfaces, hand-off positions and both approaches to the summit.
  const stations = stalls(id)
  function add(px: number, pz: number, r: number, index: number, tree?: number) {
    if (stations.some(([x, z]) => Math.abs(x - px) < 1.9 + r && Math.abs(z - pz) < 1.8 + r)) return
    if (beds.some((b) => Math.hypot(px - b.x, pz - b.z) < b.radius + r + 0.24)) return
    beds.push({ x: px, z: pz, plant: greens[index], radius: r, tree })
  }
  const sign = Math.sign(x)
  const axis = 0.4 - side * 0.6
  // Leave the central entrance and all four story objects clear of foliage.
  add(axis - sign * (2.78 + 0.22 * bend), 4.42 - 0.35 * bend, 0.54, 1)
  if (vessel === 'clay' || vessel === 'glass' || vessel === 'oak') add(x + sign * 1.27, z - 0.57, 0.43, 1)
  if (vessel === 'rock' || vessel === 'iron') add(x + sign * 1.33, z + 0.11, 0.56, 2)
  for (const s of [-1, 1]) {
    const near = s * (7.15 + s * 0.48 * bend)
    add(near, -5.51 + 0.64 * bend * s, 0.89, 1, grove ? grove[2] * (0.74 + 0.14 * s) : undefined)
    add(near - s * 1.23, -7.11 + 0.64 * bend * s, 0.6, 2)
    add(s * (9.6 + 0.62 * bend), -14.4 + s * 0.85, 0.92, 2, grove ? grove[2] * (1 + 0.08 * s) : undefined)
    if (grove || vessel === 'rock') add(s * (12.43 - 0.19 * bend), 0.81 + s * 2.51, 0.82, 1, grove?.[2])
    add(s * (7.3 + 0.17 * bend), 8.42 - 0.5 * s, 0.75, 0)
  }
  return beds
}
