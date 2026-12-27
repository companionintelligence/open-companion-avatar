import type { JourneyId } from '../environmentTypes'

// The survey and the render share metre coordinates. The approach, counter,
// skyline and crest vary independently, keeping safe landings for prop reaches.
type Survey = {
  structure: string
  effect: string
  crest: number
  bend: number
  ridge: number
  side: number
  counter: number
  summit: number
  sun: [number, number, number]
  warmth: string
  haze: string
  density: number
  accent: string
  surface: string
}
function place(
  structure: string,
  effect: string,
  crest: number,
  bend: number,
  ridge: number,
  counter: number,
  summit: number,
  sun: Survey['sun'],
  warmth: string,
  haze: string,
  density: number,
  accent: string,
  surface: string
): Survey {
  return {
    structure,
    effect,
    crest,
    bend,
    ridge,
    side: Math.sign(summit),
    counter,
    summit,
    sun,
    warmth,
    haze,
    density,
    accent,
    surface
  }
}
export const surveys: Record<JourneyId, Survey> = {
  'old-gate': place(
    'Sandstone archivolt', 'Keystone alignment', 2.41, -1.34, 8, -4.3, 4.8,
    [-18, 12, -7], '#ffd8a8', '#a88b78', 0.019, '#f7ba64', '#bca38b'
  ),
  'northern-lights': place(
    'Winter darkroom', 'Violet corona', 2.61, 1.41, 13, 4.6, -3.8,
    [9, 18, 11], '#b6ccfa', '#364e6b', 0.015, '#91f1d6', '#b5d5ec'
  ),
  'star-deck': place(
    'Rotating solar collector', 'Reflected sunlight', 1.76, -1.23, 4, 4.2, -4.4,
    [18, 21, -8], '#f8fbff', '#233448', 0.011, '#acebb4', '#a7bacb'
  ),
  'concert-stage': place(
    'Riverside acoustic shell', 'Follow spots', 2.14, 1.53, 6, -4.2, 3.9,
    [-12, 11, 7], '#ffc8a1', '#76597b', 0.022, '#ff987c', '#a07256'
  ),
  kitchen: place(
    'Butterfly market hall',
    'Kitchen steam',
    2.05,
    -1.6,
    3,
    4,
    -3.7,
    [-19, 12, 8],
    '#ffce93',
    '#b28b71',
    0.014,
    '#ffae57',
    '#dfc29c'
  ),
  workshop: place(
    'Banked velodrome',
    'Wheel spray',
    1.83,
    1.8,
    7,
    -4.8,
    5.1,
    [16, 21, -8],
    '#fff0cf',
    '#7698ac',
    0.019,
    '#ffe277',
    '#a4b3b1'
  ),
  observatory: place(
    'Split copper dome',
    'Meteor trail',
    2.74,
    -2.2,
    12,
    5.4,
    -4.6,
    [11, 16, -23],
    '#a6c6ff',
    '#4c6391',
    0.012,
    '#9de2ff',
    '#aec8eb'
  ),
  'record-shop': place(
    'Pier broadcast pavilion',
    'Concert haze',
    1.94,
    1.4,
    4,
    -3.5,
    3.3,
    [-22, 9, -5],
    '#ffb77d',
    '#985e72',
    0.021,
    '#ffa697',
    '#c7a493'
  ),
  retrofutura: place(
    'Dispatch control tower',
    'Runway chase',
    2.29,
    2.2,
    6,
    4.4,
    -5.1,
    [18, 14, 11],
    '#bad7ff',
    '#586986',
    0.024,
    '#85e4ff',
    '#94a8bf'
  ),
  'datacenter-1970s': place(
    'Sawtooth archive',
    'Cooling plumes',
    2.55,
    -1.1,
    15,
    -5.5,
    3.9,
    [-13, 26, 8],
    '#eff9ff',
    '#91a2ac',
    0.018,
    '#f2cc7c',
    '#9ea7a5'
  ),
  'museum-1960s': place(
    'Riverside loggia',
    'River caustics',
    1.77,
    1.3,
    5,
    3.9,
    -5.4,
    [8, 11, -21],
    '#ffdda5',
    '#97978a',
    0.026,
    '#ffd5a1',
    '#cbb89f'
  ),
  'museum-1970s': place(
    'School bell court',
    'Sycamore fall',
    2.13,
    -1.7,
    8,
    -4.2,
    4.7,
    [-14, 20, 17],
    '#ffe6ae',
    '#a8ad83',
    0.016,
    '#ffd76a',
    '#dccba8'
  ),
  'museum-1980s': place(
    'Drive-in marquee',
    'Projector flicker',
    1.86,
    1.6,
    4,
    5.9,
    -3.1,
    [5, 12, -19],
    '#dbb4f4',
    '#42345e',
    0.017,
    '#ff85ae',
    '#a48d9f'
  ),
  'museum-1990s': place(
    'Microwave exchange',
    'Dish pulse',
    2.63,
    -1.3,
    9,
    -5.2,
    5.8,
    [21, 13, 4],
    '#aff6fc',
    '#518b99',
    0.022,
    '#67fff0',
    '#a8c9c6'
  ),
  'gaussian-workshop': place(
    'North light atelier',
    'Laser section',
    2.21,
    1.15,
    10,
    3.65,
    -4.2,
    [-5, 29, -7],
    '#fff4e7',
    '#a4adae',
    0.009,
    '#8df5dd',
    '#d6d4cb'
  ),
  none: place(
    'Cedar amphitheatre',
    'Firefly lanterns',
    2.43,
    -1.9,
    7,
    -5.8,
    3.6,
    [23, 9, -11],
    '#ffd598',
    '#576d66',
    0.023,
    '#ffcf78',
    '#b5ad8a'
  ),
  'cinder-gate': place(
    'Postal viaduct',
    'Ember vortex',
    2.48,
    1.7,
    12,
    4.75,
    -5.75,
    [-18, 14, -14],
    '#ffbf89',
    '#695463',
    0.019,
    '#ff9457',
    '#c49e92'
  ),
  tidewatch: place(
    'Storm lighthouse',
    'Breaking surf',
    2.38,
    -2,
    6,
    -3.9,
    3.15,
    [14, 20, 3],
    '#c2ddff',
    '#547294',
    0.025,
    '#ffdd99',
    '#91b3c2'
  ),
  'aurora-post': place(
    'Polar research vault',
    'Aurora curtain',
    2.86,
    1.1,
    14,
    5.1,
    -3.95,
    [-9, 13, 20],
    '#cfeaff',
    '#557da4',
    0.018,
    '#74ffca',
    '#b9e2ef'
  ),
  'storm-orchard': place(
    'Wind press',
    'Summer lightning',
    2.32,
    -1.4,
    11,
    -3.65,
    4.4,
    [-23, 17, 5],
    '#ffe9c6',
    '#6a7782',
    0.021,
    '#ffdf8b',
    '#bac89a'
  ),
  'star-ferry': place(
    'Orbital dry dock',
    'Jump wake',
    1.7,
    1,
    2,
    4.2,
    -4.95,
    [18, 9, -19],
    '#fff1da',
    '#364562',
    0.004,
    '#62deff',
    '#89a3b9'
  )
}

export function grade(id: JourneyId, x: number, z: number) {
  const { crest, bend } = surveys[id]
  const u = Math.min(1, Math.max(0, (-z - 1) / 10))
  // Shift the contour lines across the width, easing into two level landings.
  const slope = u + bend * 0.34 * Math.sin(x * 0.22 + bend) * u * (1 - u)
  return crest * slope * slope * (3 - 2 * slope)
}

export function stalls(id: JourneyId): [number, number][] {
  const { counter: c, bend, summit } = surveys[id]
  const work: [number, number] = [c, -4]
  const second: [number, number] = [-Math.sign(c) * 9.5, -7 + bend]
  if (['tidewatch', 'observatory', 'museum-1990s', 'star-ferry', 'aurora-post', 'star-deck', 'northern-lights'].includes(id)) return [work]
  if (['none', 'gaussian-workshop', 'datacenter-1970s', 'museum-1980s', 'workshop', 'old-gate', 'concert-stage'].includes(id)) return [work, second]
  return [work, second, [Math.sign(c) * 10, -11 + bend], [-Math.sign(summit) * 9, 6 + bend]]
}
