import type { JourneyId } from '../environmentTypes'

export type ExchangeStory = {
  title: string
  object: string
  shape: 'folio' | 'tin' | 'spool' | 'vial' | 'reel' | 'lantern' | 'tool' | 'sample' | 'key' | 'cartridge'
  tint: number
  door: string
  furniture: 'cupboard' | 'locker' | 'hatch' | 'case'
  lead: string
  reply: string
  paired: string
  finish: string
}

// The resident opens the door and offers the object. The local guest accepts.
// They inspect it together before the guest leaves it out and shuts the door.
// These discoveries fit either route through the episode, including a return visit.
export const exchangeStories: Record<JourneyId, ExchangeStory> = {
  'old-gate': {
    title: 'The mason’s shorthand',
    object: 'swallow rubbing',
    shape: 'folio',
    tint: 0xd3a469,
    door: 'mason’s cupboard door',
    furniture: 'cupboard',
    lead: 'Gran used to sign her work with a swallow.',
    reply: 'Pass me the rubbing. Mind that loose corner.',
    paired: 'See the hook under the beak? That’s her G.',
    finish: 'I’ll ask the apprentices to look for more.'
  },
  'northern-lights': {
    title: 'The first post out',
    object: 'trail lantern',
    shape: 'lantern',
    tint: 0xf4ad4d,
    door: 'winter post locker door',
    furniture: 'locker',
    lead: 'One lantern left. The keeper takes the early post.',
    reply: 'Easy. That little latch wakes the whole cabin.',
    paired: 'Hold it there. I can see the lake twice.',
    finish: 'I’ll leave it here for her before dawn.'
  },
  'star-deck': {
    title: 'A passenger in glass',
    object: 'sprout vial',
    shape: 'vial',
    tint: 0x8bd178,
    door: 'nursery hatch',
    furniture: 'hatch',
    lead: 'Our smallest passenger’s outgrown her bunk.',
    reply: 'I’ve got the vial. How many roots yesterday?',
    paired: 'Two. There’s a third curling round your thumb.',
    finish: 'The children get to name her at breakfast.'
  },
  'concert-stage': {
    title: 'One beat of darkness',
    object: 'count-in lamp',
    shape: 'lantern',
    tint: 0xf0606b,
    door: 'stage case door',
    furniture: 'case',
    lead: 'Dad used this little lamp to count me in.',
    reply: 'Give it here. Watch the glass.',
    paired: 'One, two, three… wait. He always made me wait.',
    finish: 'Four. We’ll keep that pause for him tonight.'
  },
  kitchen: {
    title: 'The beans we owe',
    object: 'bean tin',
    shape: 'tin',
    tint: 0xc95639,
    door: 'pantry cupboard door',
    furniture: 'cupboard',
    lead: 'Dad hid the best beans behind the sugar.',
    reply: 'Let’s see that tin. Feels a ladle short.',
    paired: 'There, under the rim. He wrote “for planting”.',
    finish: 'You owe me a row of beans come spring.'
  },
  workshop: {
    title: 'The race to the side gate',
    object: 'cone spanner',
    shape: 'tool',
    tint: 0xe56431,
    door: 'bike tool locker door',
    furniture: 'locker',
    lead: 'Found my lucky spanner. Think it’ll stop that click?',
    reply: 'Can I see? That jaw looks a bit wide.',
    paired: 'A thirteen under all that grease. Front hub!',
    finish: 'I’ll bring the last rider round the side. No fuss.'
  },
  observatory: {
    title: 'A feather on the slide',
    object: 'plate holder',
    shape: 'cartridge',
    tint: 0x657cbb,
    door: 'darkroom cupboard door',
    furniture: 'cupboard',
    lead: 'Where did I put that last plate holder?',
    reply: 'Edges only. I’ve lost a moon to my thumb.',
    paired: 'Look along this edge. Two notches and a feather.',
    finish: 'One owl, two exposures. I’ll print both.'
  },
  'record-shop': {
    title: 'Ten seconds off air',
    object: 'broadcast reel',
    shape: 'reel',
    tint: 0xdb7844,
    door: 'radio archive case door',
    furniture: 'case',
    lead: 'That laugh’s just for us. Where’s the harbour bell?',
    reply: 'Let me check the reel before we go live.',
    paired: 'See my white splice? The laugh ends there.',
    finish: 'I’ll cue the bell. The laugh stays between us.'
  },
  retrofutura: {
    title: 'A key with two shifts',
    object: 'dispatch key',
    shape: 'key',
    tint: 0x57b7ad,
    door: 'dispatch locker door',
    furniture: 'locker',
    lead: 'I logged the same key twice. My fault?',
    reply: 'Hand it over. I know that old call sign.',
    paired: 'Look below the stamp. There’s another bay number.',
    finish: 'Two bays, one key. You’re right on time.'
  },
  'datacenter-1970s': {
    title: 'The bent corner',
    object: 'payroll card box',
    shape: 'tin',
    tint: 0x429697,
    door: 'payroll locker door',
    furniture: 'locker',
    lead: 'Dad’s cards all have the same little crease.',
    reply: 'Pass the box. I’d like a second opinion.',
    paired: 'Here, feel the rim. Sharp as a thumbnail.',
    finish: 'That explains the crease. I’ll check the totals again.'
  },
  'museum-1960s': {
    title: 'A clerk’s signature',
    object: 'carbon copy',
    shape: 'folio',
    tint: 0x719bc0,
    door: 'wages cupboard door',
    furniture: 'cupboard',
    lead: 'This carbon’s so thin I can read through it.',
    reply: 'Let me take it. Keep the wages covered.',
    paired: 'Here’s the last line. Can you read it backwards?',
    finish: '“Typed on nights.” We can show that much.'
  },
  'museum-1970s': {
    title: 'Room on the last bus',
    object: 'school bus key',
    shape: 'key',
    tint: 0xffbd4e,
    door: 'depot locker door',
    furniture: 'locker',
    lead: 'Thirty pupils. How many can your little bus carry?',
    reply: 'Pass the key. The fleet number’s on the tag.',
    paired: 'There’s a seven under that stripe. Good news?',
    finish: 'Old Seven! Thirty seats and one for you.'
  },
  'museum-1980s': {
    title: 'A wink in the credits',
    object: 'title reel',
    shape: 'reel',
    tint: 0xc95f8b,
    door: 'projection case door',
    furniture: 'case',
    lead: 'My sister hid jokes in the titles. Found any?',
    reply: 'Give me the reel. I can feel a splice.',
    paired: 'Right here. She drew eyes over both our names.',
    finish: 'Two dots and a wink. I’ll keep that frame.'
  },
  'museum-1990s': {
    title: 'The class outbox',
    object: 'classroom disk',
    shape: 'cartridge',
    tint: 0x417abc,
    door: 'school disk case door',
    furniture: 'case',
    lead: 'I filed this disk under maths. My mistake.',
    reply: 'Let me see. The science club labelled everything.',
    paired: 'Right here. A phone number in six colours.',
    finish: 'Six children took turns writing it. I remember.'
  },
  'gaussian-workshop': {
    title: 'A feather in the grain',
    object: 'oak offcut',
    shape: 'sample',
    tint: 0xbe804b,
    door: 'wood sample cupboard door',
    furniture: 'cupboard',
    lead: 'This bit of oak fooled the scanner too.',
    reply: 'Let me take it. Dad kept all his offcuts.',
    paired: 'Look where my shadow falls. Is that a feather?',
    finish: 'His practice cut. Save every scratch on this one.'
  },
  none: {
    title: 'The extra beat',
    object: 'silent film reel',
    shape: 'reel',
    tint: 0xa7adba,
    door: 'film vault door',
    furniture: 'case',
    lead: 'You waved a whole beat after I called cut.',
    reply: 'Give me the reel. I can explain everything.',
    paired: 'Look at this tail. We caught the stumble too.',
    finish: 'Excellent. My feet finally got a speaking part.'
  },
  'cinder-gate': {
    title: 'A fold for the journey home',
    object: 'reply envelope',
    shape: 'folio',
    tint: 0xd88859,
    door: 'returned mail cupboard door',
    furniture: 'cupboard',
    lead: 'Dad’s paper birds clicked once. This one clicked twice.',
    reply: 'May I? Two folds can hide a whole letter.',
    paired: 'Hold that edge. There’s a little wing inside.',
    finish: 'Leave it here. I’ll weigh both birds together.'
  },
  tidewatch: {
    title: 'The green buoy’s wink',
    object: 'signal lamp',
    shape: 'lantern',
    tint: 0x3abd87,
    door: 'harbour signal locker door',
    furniture: 'locker',
    lead: 'My sister says I blink faster than this lamp.',
    reply: 'Pass it here. Give me a swell between flashes.',
    paired: 'There’s the green lens. Remember the old buoy’s wink?',
    finish: 'Two quick, one slow. Every tug knows that one.'
  },
  'aurora-post': {
    title: 'The fourth glint',
    object: 'survey prism',
    shape: 'sample',
    tint: 0x85d5ea,
    door: 'glacier survey case door',
    furniture: 'case',
    lead: 'Mum could cut a prism like slicing butter.',
    reply: 'I’ll take the base. Count the glints with me.',
    paired: 'Three… wait, there’s a fourth under your finger!',
    finish: 'Four glints in eight seconds. Let’s time the ice.'
  },
  'storm-orchard': {
    title: 'A turn for Gran',
    object: 'copper winding',
    shape: 'spool',
    tint: 0xd8733f,
    door: 'mill parts cupboard door',
    furniture: 'cupboard',
    lead: 'The mill has one spare winding. Gran made it.',
    reply: 'I’ll take it. Smells like her old cider press.',
    paired: 'See the extra turn? She saved us some slack.',
    finish: 'Enough for a lantern by her chair at supper.'
  },
  'star-ferry': {
    title: 'A rhythm in orbit',
    object: 'flight recorder',
    shape: 'cartridge',
    tint: 0xf97c39,
    door: 'flight deck hatch',
    furniture: 'hatch',
    lead: 'Two ships, one call sign. Fancy a duet?',
    reply: 'Hand me the recorder. I’ll count the pulses.',
    paired: 'Watch that second light. It skips the last beat.',
    finish: 'Three taps and a rest. I’ll answer slowly.'
  }
}

export function exchangeFor(id: string): ExchangeStory | undefined {
  return Object.hasOwn(exchangeStories, id) ? exchangeStories[id as JourneyId] : undefined
}
