import type { JourneyId } from '../environmentTypes'
import type { Flower } from './botany'

// The director, dialogue and renderer refer to the same specimen. Keep this
// table free of Three imports so the hosted story worker can also use it.
function sighting(
  label: string,
  kind: 'butterfly' | 'moth' | 'dragonfly' | 'fish',
  color: number,
  flower: Flower,
  line: string
) {
  return { label, kind, color, flower, line }
}

export const wildlife: Record<JourneyId, ReturnType<typeof sighting>> = {
  'old-gate': sighting(
    'Silver Y moths', 'moth', 0xb69e7d, 'thrift',
    'There’s a silver Y on each wing. Arthur was about to copy it onto his drawing of the lintel.'
  ),
  'northern-lights': sighting(
    'Lake whitefish fry', 'fish', 0xb7d3de, 'flax',
    'The fry turn together when the lantern swings. Niko slips a shade over the tank to settle them.'
  ),
  'star-deck': sighting(
    'Pearl danios', 'fish', 0x83c6cb, 'nasturtium',
    'Watch the danios hold position against the current. Leo checks that before he trusts the flow meter.'
  ),
  'concert-stage': sighting(
    'Scarlet darters', 'dragonfly', 0xe55734, 'coneflower',
    'A red dragonfly landed on the cue light. Mara checks the switch twice before she signals the band.'
  ),
  kitchen: sighting(
    'Painted ladies',
    'butterfly',
    0xe67332,
    'nasturtium',
    'The painted ladies keep finding the nasturtiums. Dad always left a few flowers for them, even on market day.'
  ),
  workshop: sighting(
    'Red admirals',
    'butterfly',
    0xe64624,
    'coneflower',
    'A red admiral has the same bright stripe as Lee’s race ribbon. From the bend I thought the rider was back.'
  ),
  observatory: sighting(
    'Luna moths',
    'moth',
    0xbcdf8b,
    'flax',
    'That pale green shape in the long exposure has two tails. A luna moth flew across the lens.'
  ),
  'record-shop': sighting(
    'Common blues',
    'butterfly',
    0x55a6ed,
    'thrift',
    'The blue butterflies vanish when they fold their wings. Liv remembers that trick from the sleeve of her aunt’s first record.'
  ),
  retrofutura: sighting(
    'Tiger moths',
    'moth',
    0xf2c889,
    'rudbeckia',
    'A tiger moth has found the apron lights. The night crew used to count their visits between deliveries.'
  ),
  'datacenter-1970s': sighting(
    'Brimstones',
    'butterfly',
    0xf1e353,
    'flax',
    'The yellow butterflies are back at the loading bay. Ben marked their first visit on a spare punch card.'
  ),
  'museum-1960s': sighting(
    'Blue dragonflies',
    'dragonfly',
    0x38cbee,
    'thrift',
    'Look at the blue dragonflies over the reeds. June drew one in the margin the day they carried the ledgers upstairs.'
  ),
  'museum-1970s': sighting(
    'Cabbage whites',
    'butterfly',
    0xfff3bf,
    'nasturtium',
    'The children planted nasturtiums beside their lettuces. Today the cabbage whites have given them something new to count.'
  ),
  'museum-1980s': sighting(
    'Emperor moths',
    'moth',
    0xc18563,
    'coneflower',
    'Those eyes on the wings belong to an emperor moth. Rose’s sister sketched them in the light from the projection booth.'
  ),
  'museum-1990s': sighting(
    'Scarlet darters',
    'dragonfly',
    0xec5430,
    'thrift',
    'A scarlet darter is patrolling the grass. Its red tail is almost as bright as the warning light on the relay.'
  ),
  'cinder-gate': sighting(
    'Peacock butterflies',
    'butterfly',
    0xcd3a20,
    'rudbeckia',
    'See the eyespots on that peacock butterfly? Bea knows a stamp with exactly those markings.'
  ),
  tidewatch: sighting(
    'Coastal skimmers',
    'dragonfly',
    0x6bdacf,
    'thrift',
    'The skimmers stay low behind the reeds. Kit says the pilot looks for the same pockets of still air.'
  ),
  'aurora-post': sighting(
    'Arctic char fry',
    'fish',
    0x81b9bf,
    'flax',
    'Young Arctic char are swimming below the lettuce. Suri logged every hatchling before the long night began.'
  ),
  'storm-orchard': sighting(
    'Swallowtails',
    'butterfly',
    0xffd34f,
    'coneflower',
    'A swallowtail has found Gran’s flower strip. Jun still leaves this patch uncut when the fruit comes in.'
  ),
  'star-ferry': sighting(
    'Golden barbs',
    'fish',
    0xff982b,
    'nasturtium',
    'The golden barbs live beneath the basil. Ada checks the pump at every handover so both tanks keep circulating.'
  ),
  'gaussian-workshop': sighting(
    'Banded demoiselles',
    'dragonfly',
    0x37c9b2,
    'flax',
    'A banded demoiselle hovered between the ferns. Those matching dark streaks in the scan are its wings.'
  ),
  none: sighting(
    'Hawk moths',
    'moth',
    0xdba3af,
    'rudbeckia',
    'Watch how the hawk moth hangs in the air. Davi practised holding still like that for the last shot.'
  )
}
