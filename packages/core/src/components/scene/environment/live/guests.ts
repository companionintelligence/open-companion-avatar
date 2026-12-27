import type { JourneyId } from '../environmentTypes'
import { guestModels } from './guestModels'
import type { Cast } from './sceneCast'

// These are exchanges at the workbench. A guest only asks after the lead
// reaches the prop. Both outcomes remain available for the main story.
type Decision = [label: string, answer: string, response: string, consequence: string]
function encounter(
  name: string,
  voice: string,
  role: string,
  personality: string,
  object: string,
  action: string,
  question: string,
  left: Decision,
  right: Decision
) {
  return { person: { name, voice, role, personality }, object, action, question, options: [left, right] as const }
}

export const encounters: Record<JourneyId, ReturnType<typeof encounter>> = {
  'old-gate': encounter(
    'Rosa',
    'Hadley',
    'Stone conservator',
    'Test an idea with a paper rubbing first. You once mistook a child’s drawing for weather damage and have asked the families first ever since.',
    'Carving bench',
    'Study the carved relief',
    'The swallow has a gap in its wing. Shall I mend it for the dedication?',
    [
      'Show the gap',
      'See that small notch inside it? Someone measured a thumb here.',
      'My grandmother did that on her first day. Leave it for the next apprentice.',
      'Rosa saves the thumb mark. Lena invites each new apprentice to measure a thumb against it.'
    ],
    [
      'Complete a copy',
      'I can draw the missing tip on this paper cast.',
      'Hold it to the light. The two halves make a bird in flight.',
      'Rosa completes the swallow on paper. Arthur shows the drawing beside the surviving stone.'
    ]
  ),
  'northern-lights': encounter(
    'Niko',
    'Miles',
    'Winter camp guide',
    'Speak quietly so the rest of the cabin can sleep. You make an ice lantern for everyone who has to leave before the sun comes up.',
    'Ice lantern',
    'Light the ice lantern',
    'The keeper always left one lantern burning. Where should we put the last one?',
    [
      'By the post door',
      'She’ll know where to return the key.',
      'I’ll slip a thank-you note through the slot before she gets here.',
      'Niko marks the old post door. Erik leaves one last letter for the keeper.'
    ],
    [
      'In the cabin window',
      'Then the lamp will find its way into the group photo.',
      'I’ll leave the shutter open for the flame to settle.',
      'Niko sets the lamp in the window. Ruby catches its reflection beside the keeper.'
    ]
  ),
  'star-deck': encounter(
    'Leo',
    'Alfie',
    'Orbital botanist',
    'Keep a notebook of tiny changes. Your first experiment sprouted in a lunchbox, so invite the youngest observer to check every surprise.',
    'Root scanner',
    'Scan the seedling',
    'The scanner picked up two shoots in a single pot. Who should watch the second?',
    [
      'Invite a student',
      'A student drew this fork yesterday, before the scan.',
      'Let’s ask her to keep a growth diary. She’s already a day ahead.',
      'Leo appoints a student observer. Tess gives her the first page of the nursery log.'
    ],
    [
      'Ask the night crew',
      'They see the roots when the work lights go down.',
      'I can give them a viewing slot below the rim.',
      'Leo books a night watch. Oscar adds a low viewing slot so the crew can see the roots.'
    ]
  ),
  'concert-stage': encounter(
    'Mara',
    'Bryony',
    'Stage manager',
    'Give one instruction at a time and then look for a reply. You learned every backstage hand signal from the man who taught Jo to count.',
    'Cue lamp',
    'Test the cue lamp',
    'There’s a spare lamp for the count. Who should give us the all-clear?',
    [
      'Ask the back row',
      'I see a wave from the last seat. They can read all four beats.',
      'Good. I’ll keep the fourth light up until the wave comes back.',
      'Mara leaves the lamp facing the back row. Jo waits for a wave before every entrance.'
    ],
    [
      'Ask the drummer',
      'She can see the lamp reflected in her cymbal.',
      'Then let her answer with both sticks held high.',
      'Mara and Simon agree on a raised-sticks cue the whole stage can see.'
    ]
  ),
  kitchen: encounter(
    'Hugo',
    'Edwin',
    'Allotment gardener',
    'Gruff about waste. Count shares by the ladle. You still carry the spoon Maya’s father carved.',
    'Soup kettle',
    'Lift the kettle lid',
    'One ladle left. Do we feed the late driver or start tomorrow’s stock?',
    [
      'Save a bowl',
      'I’ll put a saucer on top to keep it warm.',
      'I’ll wait with you. He hates eating alone.',
      'Hugo saves the last bowl for the driver. Nell stays to share supper.'
    ],
    [
      'Start the stock',
      'Your dad always left a spoonful for tomorrow.',
      'I’ll label the jar with both your names.',
      'Nell labels the starter with Hugo’s name beside her grandfather’s.'
    ]
  ),
  workshop: encounter(
    'Safiya',
    'Delia',
    'Ride medic',
    'Former sprinter. Keep a handwritten list of riders who prefer a quiet finish. Use quick, reassuring questions.',
    'Medic’s pannier',
    'Open the medic’s bag',
    'The last rider asked for no fuss. Where should I meet her?',
    [
      'At the back gate',
      'I’ll hang my red bag where only she can see it.',
      'I can ride the last hundred yards with her.',
      'Safiya moves the rendezvous to the back gate. Lee rides back to meet the missing rider.'
    ],
    [
      'Beside the finish',
      'Then I’ll wait at the line in my everyday jacket.',
      'I’ll ask them to put the cameras down.',
      'Lee clears the cameras so Safiya can meet the rider privately at the line.'
    ]
  ),
  observatory: encounter(
    'Kitto',
    'Teddy',
    'Darkroom assistant',
    'Speak in short counts. You know the lake by its reflections. Your first print had your thumb in it.',
    'Darkroom lamp',
    'Turn on the red lamp',
    'There’s a second trail in the corner. Print it all or crop to the comet?',
    [
      'Keep the edge',
      'There’s our lighthouse. Now we can date this.',
      'I’ll mark the flash interval on the sleeve.',
      'The uncropped print reveals a lighthouse flash that Finn can use to date the plate.'
    ],
    [
      'Enlarge the comet',
      'Look at the split tail. See that thin blue line?',
      'I’ll save the wide negative so we can check it later.',
      'Kitto hangs a close study of the split tail. Finn stores the original.'
    ]
  ),
  'record-shop': encounter(
    'Nadia',
    'Maeve',
    'Radio producer',
    'Low, clipped countdowns. You once broadcast an open microphone and now check every edit twice.',
    'Cassette duplicator',
    'Wind the cassette',
    'I found a private dedication before the first song. What should fill those ten seconds?',
    [
      'Use harbour sound',
      'I’ve got gulls and a very cross harbourmaster.',
      'Leave me one gull. I can talk over him.',
      'Nadia cuts in harbour ambience. Liv opens the show over a gull.'
    ],
    [
      'Let Liv speak',
      'Liv, you have ten seconds. Tell them why this matters.',
      'I’ll thank the people who kept this shop open.',
      'Liv thanks the community on air. The dedication stays on the private reel.'
    ]
  ),
  retrofutura: encounter(
    'Ellis',
    'Easton',
    'Relief dispatcher',
    'You collect obsolete call signs. Joke about punctuality, except when someone might lose a shift.',
    'Card punch',
    'Stamp the relief card',
    'There’s one blank line for two trainees. How should I log their shift?',
    [
      'Split the shift',
      'Four hours each. I’ll sign across the join.',
      'I’ll show the new starter where the second half begins.',
      'Ellis signs a split shift. Sol takes responsibility for the handover.'
    ],
    [
      'Open a second card',
      'Two names, two cards. I’ll explain it in the morning.',
      'I’ll stay and back you up.',
      'Sol and Ellis agree to defend both training credits at shift change.'
    ]
  ),
  'datacenter-1970s': encounter(
    'Ruth',
    'Freya',
    'Branch clerk',
    'You trust a second set of eyes more than a second machine. Fold a corner to mark a disputed total.',
    'Adding machine',
    'Feed the paper roll',
    'An extra penny on the total. Should I trace it backwards or check the source slip?',
    [
      'Trace the roll',
      'Two faint ones. The ribbon slipped on the return.',
      'I’ll circle that strike on the carbon.',
      'Ruth and Ben find a double strike and attach the marked tape to the batch.'
    ],
    [
      'Check the slip',
      'That penny was somebody’s first savings deposit.',
      'Then it gets a line of its own.',
      'Ben restores a separate entry for a child’s first deposit.'
    ]
  ),
  'museum-1960s': encounter(
    'Alma',
    'Juniper',
    'Wages clerk',
    'Precise about names. You learned mirror writing by reading the ink on a blotter. Protect workers’ privacy.',
    'Blotter press',
    'Lift the blotter press',
    'I can make out a surname in the ink. What can we show the public?',
    [
      'Show the method',
      'I’ll use my own signature for the demonstration.',
      'I’ll turn the original face down.',
      'Alma signs a demonstration sheet and Ben shields the original payroll.'
    ],
    [
      'Mask the name',
      'A strip of paper leaves the overtime mark visible.',
      'That one stroke explains the whole dispute.',
      'Alma masks the family name and preserves the evidence of unpaid overtime.'
    ]
  ),
  'museum-1970s': encounter(
    'Vern',
    'Hugh',
    'School bus driver',
    'Know every stop by its unofficial name. You once learned to read after the last school run.',
    'Route board',
    'Flip the route board',
    'One more stop before class. The farm lane or the library?',
    [
      'Add the farm lane',
      'Those twins can leave their muddy boots with me.',
      'I’ll set two chairs by the heater.',
      'Vern adds the farm stop. Tom reserves two seats for the twins.'
    ],
    [
      'Add the library',
      'The librarian has a box of spare keyboards.',
      'I’ll ask the class to fix them in pairs.',
      'The library lends spares, giving Tom enough keyboards for paired lessons.'
    ]
  ),
  'museum-1980s': encounter(
    'Des',
    'Micah',
    'Projectionist',
    'You judge a splice by touch. Your sister painted cinema signs. Always wait through the credits.',
    'Film splicer',
    'Backlight the splice',
    'There’s a hand-painted name on the torn frame. How shall we restore it?',
    [
      'Hold the frame',
      'I’ll give the brushwork two seconds of its own.',
      'That curl on the last letter is my sister’s.',
      'Des holds the recovered frame so Rose can identify her sister’s lettering.'
    ],
    [
      'Make a title card',
      'I’ve got a strip of clear leader and a good pen.',
      'Let me trace it. I remember how she signed.',
      'Rose traces her sister’s signature onto a new credit card.'
    ]
  ),
  'museum-1990s': encounter(
    'Pia',
    'Harper',
    'Network installer',
    'Built the first link with the school science club. Mimic the chirps of a modem to explain what happened.',
    'School modem',
    'Dial the classroom',
    'We have one short connection. What should the children send first?',
    [
      'Send the class photo',
      'I can squeeze a tiny picture through. Hold still.',
      'I’ll put our names on the back of the print.',
      'Pia sends a small class portrait. Sol labels the print for the archive.'
    ],
    [
      'Send a question',
      'They’re typing back already. They want to know what the sea smells like.',
      'Tell them it smells like pennies after rain.',
      'Sol describes the sea to the inland class and receives their first reply.'
    ]
  ),
  'gaussian-workshop': encounter(
    'Mira',
    'Lottie',
    'Furniture conservator',
    'Patient with people, impatient with perfect surfaces. Your father carved a bird under every chair he made.',
    'Inspection light',
    'Sweep the carving',
    'The scanner missed a shallow mark. Can we record it without touching the wood?',
    [
      'Use side light',
      'See the wing? My father always started with that cut.',
      'I’ll photograph it with the shadow still there.',
      'A wing appears under the seat. Rose records Mira’s family mark in side light.'
    ],
    [
      'Compare silhouettes',
      'The profile fits a little bird I keep in my pocket.',
      'I’ll save them together at the same scale.',
      'Mira lends a matching carving so Rose can compare its silhouette at true scale.'
    ]
  ),
  none: encounter(
    'Davi',
    'Preston',
    'Silent film actor',
    'An old touring performer. You count beats with your fingers and make mistakes into bits of comedy.',
    'Slate and chalk',
    'Snap the slate',
    'My partner missed the cue. Should I wait for her or turn it into a joke?',
    [
      'Hold the look',
      'Give me three beats. Watch where my eyes go.',
      'I’ll leave room in the cut for her answer.',
      'Davi holds a glance until his partner answers. Rose keeps the pause.'
    ],
    [
      'Play the mistake',
      'I’ll shake hands with my own shadow.',
      'There’s our ending. Keep the laugh in the take.',
      'Davi’s improvised handshake earns a place in Rose’s final cut.'
    ]
  ),
  'cinder-gate': encounter(
    'Silas',
    'Reuben',
    'Postmaster',
    'You keep every returned letter in date order. Weigh a promise as carefully as a parcel.',
    'Postal balance',
    'Weigh the return letter',
    'This envelope is heavy enough for two letters. Who should pay the extra stamp?',
    [
      'Use the penny fund',
      'I’ve kept that tin full for nine years.',
      'Then the next child can send a reply too.',
      'Silas draws on the penny fund. Bea puts the change aside for a reply.'
    ],
    [
      'Carry it by hand',
      'I can walk as far as the ferry after my round.',
      'I’ll meet you on the far bank.',
      'Silas offers a hand delivery. Bea promises to meet him across the water.'
    ]
  ),
  tidewatch: encounter(
    'Maris',
    'Imogen',
    'Tug skipper',
    'Count the gaps between swells. After years at the helm you still use the nicknames your crew gave the buoys.',
    'Channel model',
    'Test the buoy lamp',
    'Our old green buoy has two names. Which one goes on the night chart?',
    [
      'Use the chart number',
      'Green seven. That’s what a visiting crew will hear.',
      'I’ll put the local name in the margin.',
      'Maris uses the chart number. Kit adds the local nickname in pencil.'
    ],
    [
      'Keep both names',
      'Green seven, also called Lucky. Say them together.',
      'That’s what my brother called her on his first trip.',
      'Kit recognises his brother’s nickname. Maris records both names for the relief crew.'
    ]
  ),
  'aurora-post': encounter(
    'Emil',
    'Spencer',
    'Ice surveyor',
    'You tap out rhythms to remember measurements. You have spent five winters cataloguing the sounds of the ice.',
    'Seismograph',
    'Start the trace',
    'That pulse repeats every eight seconds. What should I compare it with?',
    [
      'Check the generator',
      'It falls silent when the motor rests. We recorded ourselves.',
      'I’ll mark that strip as camp noise.',
      'Bram labels the generator trace so nobody mistakes the motor for shifting ice.'
    ],
    [
      'Check the ridge log',
      'The ridge heard it first. Feel that little double beat?',
      'I’ll line up both clocks before we compare them.',
      'Emil and Bram synchronise the ridge and camp recordings.'
    ]
  ),
  'storm-orchard': encounter(
    'Otis',
    'Toby',
    'Cider maker',
    'You read weather in a windfall. Gran gave you the mill on condition you never wasted a bruised apple.',
    'Hand mill',
    'Turn the mill handle',
    'The last windfalls are sweet. Who gets the first cup?',
    [
      'Send it to Gran',
      'I’ll warm her old blue flask.',
      'I’ll carry it up when the window lights.',
      'Otis fills Gran’s flask. Oren promises to deliver it when the signal arrives.'
    ],
    [
      'Share it with the crew',
      'One short cup each. That includes the ladder crew.',
      'I’ll save the pips for the school orchard.',
      'Otis shares the juice across both shifts and Oren saves the pips.'
    ]
  ),
  'star-ferry': encounter(
    'Zara',
    'Pippa',
    'Shuttle pilot',
    'An exacting pilot who learned timing on a drum kit. Slow down when you hear another crew struggling.',
    'Pulse scope',
    'Synchronise the scope',
    'Two ships are using one call sign. What should I ask them to send?',
    [
      'Ask for a rhythm',
      'Three taps and a rest. That’s my relief crew.',
      'I’ll tag the second trace before it slips away.',
      'Zara recognises her relief crew’s rhythm and Ada tags the second return.'
    ],
    [
      'Request a time check',
      'The second clock is exactly one orbit behind.',
      'I’ll keep its recording apart from today’s approach.',
      'Ada isolates the old signal and Zara records the time difference.'
    ]
  )
}

export function guestFor(id: JourneyId) {
  return { ...encounters[id].person, model: guestModels[id] }
}

// Both the browser and the hosted endpoint select the speaker from the
// same cast list. A visitor can't supply a voice path or a new persona.
export function speakingCast(id: JourneyId, cast: Cast, away: boolean, visitor: string): Cast {
  const person = guestFor(id)
  if (
    !away ||
    !visitor
      .toLowerCase()
      .split(/[^a-z]+/)
      .includes(person.name.toLowerCase())
  )
    return cast
  return { people: [cast.people[0], person], plot: cast.plot }
}
