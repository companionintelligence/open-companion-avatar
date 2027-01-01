import type { LocusId } from '../../../gallery/locusScenes'
import type { layouts } from './layouts'

interface Story {
  room: keyof typeof layouts
  view: string
  sight: string
  clue: string
  response: string
  question: string
  words: readonly string[]
  answer: string
}

export const stories = {
  'ocean-line': {
    room: 'ocean-line-car',
    view: 'ocean-line',
    sight: 'rails',
    clue: 'See where the rails disappear under the water? My sister takes the ferry across that stretch every afternoon.',
    response: 'There. If she spots our light through the carriage window, she’ll know we caught the train.',
    question: 'Why does your sister take the ferry?',
    words: ['sister', 'ferry', 'crossing'],
    answer: 'She sketches the train from the deck. I’ve got a whole stack of drawings of this carriage with a tiny dot for me.'
  },
  'crescent-shore': {
    room: 'horizon-atelier',
    view: 'sunlit-bay',
    sight: 'sea stacks',
    clue: 'From the sand, those two rocks look like one. My nephew keeps asking where he has to stand to see the gap.',
    response: 'Now he can spot our terrace from the beach. This is the angle I wanted to show him.',
    question: 'What does your nephew see?',
    words: ['nephew', 'gap', 'rocks'],
    answer: 'A doorway, he says. He’s drawing a map of all the places you can only reach at low tide.'
  },
  'atrium-clouds': {
    room: 'atrium-loft',
    view: 'celestial-cloud-sea',
    sight: 'window desk',
    clue: 'I’ve been trying to paint this sunset from the desk. Every time I mix the right pink, the clouds have changed.',
    response: 'That gives us a steady patch of light to compare the paint against. Which colour would you start with?',
    question: 'Why paint the same sunset twice?',
    words: ['paint', 'painting', 'sunset', 'twice'],
    answer: 'The first picture was all sky. In the second I want that little reflection in the glass that tells you someone’s home.'
  },
  fireworks: {
    room: 'hilltop-villa',
    view: 'tropical-shallow-bay',
    sight: 'fireworks',
    clue: 'Watch the water just after a burst. That’s where my family looks for the colours from our old fishing boat.',
    response: 'That steady light is ours. They can pick out our terrace between bursts.',
    question: 'Who’s on the fishing boat?',
    words: ['boat', 'fishing', 'family'],
    answer: 'My uncle and the twins. One counts the colours and the other counts every reflection as a second firework.'
  },
  totality: {
    room: 'moon-viewing-tea-deck',
    view: 'celestial-cloud-sea',
    sight: 'cloud blanket',
    clue: 'Watch the light on the clouds as the eclipse unfolds. I promised the tea club a sketch of the changing shadows.',
    response: 'Let’s use this glow as our reference. How dark do the clouds look beside it now?',
    question: 'What’s in the tea club sketch?',
    words: ['sketch', 'tea club', 'shadow', 'eclipse'],
    answer: 'Three tiny squares of sky, one for each cup of tea. The middle one should be the darkest.'
  },
  'rainy-crescent': {
    room: 'courtyard-gallery',
    view: 'sunlit-bay',
    sight: 'rainy bay',
    clue: 'Look past the wet glass to the rocks. The painter who works here drew the same shore twice and hid one version in a reflection.',
    response: 'Try following the light back toward the glass. Where would you hide a second shoreline?',
    question: 'How did the painter hide it?',
    words: ['painter', 'painting', 'hide', 'reflection'],
    answer: 'She turned the canvas upside down to paint the water. The clouds in the reflection belong to a different afternoon.'
  },
  reef: {
    room: 'horizon-atelier',
    view: 'sunvault',
    sight: 'reef',
    clue: 'See the gap between the fronds? That’s the start of our turtle count, and the far edge of the coral is the finish.',
    response: 'Our counting station is open. Let’s count each turtle only when it clears the gap.',
    question: 'Why count the turtles here?',
    words: ['count', 'turtle', 'turtles', 'kelp'],
    answer: 'One turtle keeps doubling back. If we both watch the same stretch of kelp, we stand a chance of agreeing on the total.'
  },
  winter: {
    room: 'christmas-cabin-living-room',
    view: 'snowy-alpine-ridge',
    sight: 'snowy ridge',
    clue: 'The last bend in the trail is just below that ridge. My cousins always look up for a light in this window.',
    response: 'They’ll know we saved them a place by the fire. Which mug should we leave for the youngest?',
    question: 'What’s in the mugs?',
    words: ['mugs', 'cocoa', 'youngest', 'cousins'],
    answer: 'Cocoa with a pinch of cinnamon. The youngest insists you can tell who made it by how much cinnamon settles at the bottom.'
  },
  aurora: {
    room: 'moon-viewing-tea-deck',
    view: 'aurora-black-ice-shore',
    sight: 'northern lights',
    clue: 'Follow the lowest fold of green over the ice. My friend on the other shore is waiting to sketch it at the same moment.',
    response: 'That’s our cue to start drawing. Would you draw the sky first or its reflection?',
    question: 'Why sketch from opposite shores?',
    words: ['sketch', 'shores', 'drawing', 'friend'],
    answer: 'We swap sketches over breakfast. Last time we both drew a fox in the same fold of light.'
  },
  'cloud-garden': {
    room: 'cloud-garden-cabin',
    view: 'cloud-garden-isles',
    sight: 'floating islands',
    clue: 'Look beyond the porch for the waterfall. The gardener uses it to find this cabin on the way back from the islands.',
    response: 'With our light beside the waterfall, she can tell which porch has the spare seedlings.',
    question: 'What are the seedlings for?',
    words: ['seedlings', 'gardener', 'waterfall', 'plants'],
    answer: 'She’s planting a trail of blue flowers from the bridge to the pavilion. I’d put a few by our steps, too.'
  },
  'cloud-villa': {
    room: 'hilltop-villa',
    view: 'celestial-cloud-sea',
    sight: 'cloud sea',
    clue: 'Can you tell where the pool ends and the clouds begin? Our dinner guests keep stopping at the door to work it out.',
    response: 'Now they can find our end of the terrace. I’ve left the sunset seat for you.',
    question: 'Who’s coming for dinner?',
    words: ['dinner', 'guests', 'seat'],
    answer: 'The neighbours from the next terrace. They bring a loaf of bread and a new name for the colour of the sky.'
  },
  'tidal-veranda': {
    room: 'tidal-veranda',
    view: 'tropical-shallow-bay',
    sight: 'surf',
    clue: 'Watch how far each line of foam gets up the beach. We’re picking a spot for the family sandcastle contest.',
    response: 'That’s the starting signal. I’d build up near the veranda and give the waves a long moat to fill.',
    question: 'Who won the last contest?',
    words: ['contest', 'sandcastle', 'won', 'moat'],
    answer: 'My aunt built a whole village of upside-down cups. The tide took the castle first, and her tiny town was still standing.'
  },
  'shallow-bay-lighthouse': {
    room: 'lighthouse-lantern-room',
    view: 'tropical-shallow-bay',
    sight: 'lens',
    clue: 'See the rings around the lamp? The keeper used to teach apprentices how the lens worked with a much smaller light.',
    response: 'That’s our practice lamp. Compare its glow with the big lens above us.',
    question: 'What do the rings do?',
    words: ['rings', 'apprentices', 'practice lamp', 'keeper'],
    answer: 'Each ring bends light toward the beam. The steps let the lens do its job with much less glass.'
  },
  'cloud-promenade': {
    room: 'cloud-promenade-terrace',
    view: 'celestial-cloud-sea',
    sight: 'columns',
    clue: 'Try counting the columns around that bend. I lost my place twice looking for the bench where I promised to meet a friend.',
    response: 'Our bench has a landmark now. If you were giving directions, which column would you count from?',
    question: 'Why meet at this bench?',
    words: ['bench', 'directions', 'friend'],
    answer: 'It’s where we traded our first postcards. We come back every year to see who’s found the stranger view.'
  },
  'starry-night': {
    room: 'horizon-atelier',
    view: 'tropical-shallow-bay',
    sight: 'Milky Way',
    clue: 'Follow that pale band down toward the bay. Our little astronomy club meets here, and the last pair are still on the beach.',
    response: 'They can find the terrace now. When you’re ready to stargaze, ask me to turn off the signal.',
    question: 'Why wait in the dark?',
    words: ['stargaze', 'stargazing', 'astronomy club', 'dark'],
    answer: 'Your eyes gradually adjust to the dark. I like to see who can spot the first faint streak between the bright stars.'
  },
  orbit: {
    room: 'free-capsule',
    view: 'low-orbit-earth',
    sight: 'coastline',
    clue: 'Try tracing that coastline across the window. Every crew gets one chance to choose a view for the next shift.',
    response: 'The viewing station’s ready for the handover. Which stretch of coast should we tell them to look for?',
    question: 'What did the last crew choose?',
    words: ['last crew', 'choose', 'shift', 'handover'],
    answer: 'A thin strip of land that looked like a sleeping dragon. I’ve been looking for its tail ever since.'
  },
  'event-horizon': {
    room: 'horizon-atelier',
    view: 'black-hole-ring',
    sight: 'bright ring',
    clue: 'Look at the band of light curving above the dark centre. I want to show you why our sketch needs a straight line for comparison.',
    response: 'Use the lamp and the edge of the deck as a reference. Where does the band start to bend?',
    question: 'Why does the light bend?',
    words: ['bend', 'gravity', 'black hole', 'curves'],
    answer: 'Gravity bends the path light takes around a black hole. Some light from the far side of the disc reaches us over the top.'
  }
} as const satisfies Record<LocusId, Story>
