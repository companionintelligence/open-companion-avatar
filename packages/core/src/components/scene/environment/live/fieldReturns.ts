import type { JourneyId } from '../environmentTypes'
import type { ReturnStory } from './homecoming'

type Offer = [label: string, line: string, reply: string, result: string]

// One decision takes shape at the workbench. The other depends on a call
// outside the grounds. Both require the crew to complete the physical finale.
function returnTo(question: string, bench: Offer, call: Offer): ReturnStory {
  const offer = (first: string, [label, line, reply, result]: Offer) => ({
    label,
    first,
    last: 'start-beacon',
    line,
    reply,
    result
  })
  return { question, options: [offer('start-desk', bench), offer('start-radio-post', call)] }
}

export const fieldReturns: Record<JourneyId, ReturnStory> = {
  retrofutura: returnTo(
    'The last dispatcher retires at dawn. What should the next crew inherit?',
    [
      'Stamp a first shift',
      'I found the dent his old clock left in the cards.',
      'Let the new starter make the next impression beside it.',
      'We kept both stamps. Each new dispatcher adds a mark to the first shift card.'
    ],
    [
      'Save his call sign',
      'I can still hear him saying Seven, come in.',
      'I’ll ask the relief crew to answer one last time.',
      'We gave his call sign to the relief desk. Someone answers Seven every night.'
    ]
  ),
  kitchen: returnTo(
    'A market stall has fallen vacant beside the dinner bell. What shall we put there?',
    [
      'Open a seed exchange',
      'I can weigh out little packets on these scales.',
      'Leave me a blank label. I’ll draw the flower for the youngest gardeners.',
      'We opened a seed exchange. The first packet went home with a child who brought us beans.'
    ],
    [
      'Invite the late growers',
      'I keep hearing the growers unload just as we’re packing up.',
      'I’ll call them now. Ring twice so they know supper’s still hot.',
      'We gave the stall to the late growers. Two bells mean they can come straight in.'
    ]
  ),
  workshop: returnTo(
    'The finish lane is free on Sunday. Who gets the first lap?',
    [
      'Time a personal best',
      'I can hide the rankings and leave just the rider’s own time.',
      'Good. I’d like to race the person I was last month.',
      'We turned the clock around for solo laps. The rider decides who sees the time.'
    ],
    [
      'Call the sweep riders',
      'I’ve never seen the riders at the back cross to a cheer.',
      'I’ll get the whole route crew on the line. They can take the front for once.',
      'We gave the sweep riders the opening lap. The regular winners waited at the line to cheer.'
    ]
  ),
  observatory: returnTo(
    'The lake blind is closing. What should go in its last exhibition window?',
    [
      'Print the accidents',
      'I can see a thumb, a petal and the tip of a wing on these plates.',
      'Keep the edges. I want to count everyone who helped make the picture.',
      'We hung the imperfect prints. Visitors circle new details on a sheet beside the glass.'
    ],
    [
      'Invite a night watch',
      'I want to hear what the watch saw between our exposures.',
      'I’ll call the blind. They’ve kept a log since the very first frost.',
      'We paired the last exposure with the night watch log. Their words fill the gaps between frames.'
    ]
  ),
  'record-shop': returnTo(
    'There are ten seconds left on the harbour broadcast. Who gets the sign-off?',
    [
      'Mix the shop sounds',
      'I’ve got rain, a key turning and someone shutting the till.',
      'Leave the door open at the end. I want them to hear the street.',
      'We closed with the sounds of the shop. That little doorbell now ends our Friday show.'
    ],
    [
      'Put the pier on air',
      'I can hear the pier crew gathering round one microphone.',
      'Ask them for the names of the people still out at sea.',
      'We read the names with the pier crew. Families add a new name before each broadcast.'
    ]
  ),
  'datacenter-1970s': returnTo(
    'The vault is about to close. What evidence would help the next clerk catch a duplicate?',
    [
      'Keep a practice batch',
      'I can mark the rehearsal cards with a corner cut.',
      'Give me a mixed stack. Let’s see if I can find them by touch.',
      'We saved a marked practice deck. New clerks learn the corner cut before their first payroll.'
    ],
    [
      'Arrange a read-back',
      'I’d like the far branch to read its count before we seal the batch.',
      'I’ll take the last column first. That’s where I missed one.',
      'We agreed on a two-way count. Both branches now sign the same total before the vault closes.'
    ]
  ),
  'museum-1960s': returnTo(
    'The archive will lend one teaching copy. What should students learn from it?',
    [
      'Reveal the erased line',
      'I can make out the pressure marks with the lamp behind the sheet.',
      'Cover the name. I’ll show them how one line nearly disappeared.',
      'We lent a masked copy. Students use the light table to recover the missing line themselves.'
    ],
    [
      'Record the clerk’s words',
      'I’d like to ask the clerk how she read that backwards writing.',
      'Give her time. She’s finding the blotter she used to practise on.',
      'We put the clerk’s account beside the copy. Her mirror writing opens the lesson.'
    ]
  ),
  'museum-1970s': returnTo(
    'The school can offer one extra computer class this term. When should the bell ring?',
    [
      'Teach at lunchtime',
      'I can fit six short turns between lunch and the next lesson.',
      'Make the last turn mine. I’ll bring a problem the class can solve together.',
      'We reserved lunch for short turns. Each group leaves one puzzle for the next.'
    ],
    [
      'Ask for a late bus',
      'I’ve got parents who finish work just after the last bus leaves.',
      'I’ll ask the driver to loop back past the school on Fridays.',
      'We arranged a Friday bus. Families ride home together after the evening class.'
    ]
  ),
  'museum-1980s': returnTo(
    'The cinema has room for one short before the feature. Which part of the sisters’ work should we show?',
    [
      'Run the pencil test',
      'I can hold the first drawing beside the finished frame on the monitor.',
      'Let it wobble a bit. That’s how she found the movement.',
      'We screened the pencil test. Local artists bring their first drafts to the cinema now.'
    ],
    [
      'Give the booth a voice',
      'I’d like the projectionist to talk us through that strange little jump.',
      'I’ll give him the microphone while the picture is still dark.',
      'We invited the projectionist to introduce the reel. His story earned the booth its first applause.'
    ]
  ),
  'museum-1990s': returnTo(
    'The coastal link has room for one small message each morning. How should the classes stay in touch?',
    [
      'Send a daily puzzle',
      'I can fit a whole riddle in one line of the outbox.',
      'Leave tomorrow’s line free. They’ll want to set us one back.',
      'We started a riddle exchange. The class with the answer gets to send the next puzzle.'
    ],
    [
      'Pair the school bells',
      'I want to ask them what their playground sounds like at nine.',
      'I’ll hold the relay open for a few seconds after the bell.',
      'We linked the two morning bells. Both classes stop to listen to the other playground.'
    ]
  ),
  'old-gate': returnTo(
    'A single drawing can hang inside the return arch. What should the next visitor see?',
    [
      'Trace the tool marks',
      'I can fit the small chisel cuts inside the outline of the wing.',
      'Keep them full size. Let every apprentice lay a finger beside one.',
      'We hung a full-size rubbing inside the arch. Apprentices trace the marks without touching the stone.'
    ],
    [
      'Collect the nicknames',
      'I know what the payroll called them. What did the masons call each other?',
      'I’ll ask the oldest crew. There’s a story behind every name.',
      'We added the workshop nicknames. The families now lead a tour from the return arch.'
    ]
  ),
  'northern-lights': returnTo(
    'The last winter print is still drying. Which tradition should outlive the lake post?',
    [
      'Print a cabin album',
      'I can make a little print for every address inside that glove.',
      'Leave the last page blank. Next winter someone else gets to hold the camera.',
      'We sent the album around the cabins. A different household makes the final picture each winter.'
    ],
    [
      'Plan a lantern night',
      'I want to hear the last cabin answer us once more.',
      'I’ll call them. When the bell rings, each window can light the next.',
      'We started a lantern night. The farthest cabin gives the first light every year.'
    ]
  ),
  'star-deck': returnTo(
    'The mirror has one spare daylight slot. Who gets to choose where the light falls?',
    [
      'Reward the night shift',
      'I found a patch that catches the first light just as the night shift ends.',
      'I’ll put two chairs there. They deserve breakfast in the sun.',
      'We saved a sunny breakfast corner. The night crew now eat beside the growing beds.'
    ],
    [
      'Let the pupils steer',
      'I’d like the school deck to tell us where the shadows fall.',
      'I’ll call the class. They’ve drawn a map in hand spans.',
      'We used the pupils’ map to set the mirror. Each class takes a turn planning the next sunrise.'
    ]
  ),
  'concert-stage': returnTo(
    'The crowd wants a final bow. How can everyone share the cue?',
    [
      'Pass a light along',
      'I can send the light from the wings to the back in four long sweeps.',
      'I’ll wait until the last row raises a hand before we bow.',
      'We passed a light through the crowd. The performers wait for the last raised hand now.'
    ],
    [
      'Give the audience four',
      'I can hear the back row stamping through the floor.',
      'I’ll call for four slow beats. Let them tell us when to bow.',
      'We let the audience count us in. The whole company bowed on the fourth stamp.'
    ]
  ),
  'cinder-gate': returnTo(
    'A mailbag has room for a single extra page. What should go to the far bank?',
    [
      'Copy the old watermark',
      'I can see the two halves line up through the paper.',
      'Trace them for me. The children can look for the same mark in their letters.',
      'We sent a copy of the watermark. Children on both banks now compare the marks on their post.'
    ],
    [
      'Ask for a return list',
      'I’d like to hear the names still waiting for a reply.',
      'I’ll call the other office. Leave room for the names I can’t spell.',
      'We exchanged the waiting lists. Each ferry now carries a page of names back across the river.'
    ]
  ),
  tidewatch: returnTo(
    'The relief crew take over at dusk. What should we leave for their first watch?',
    [
      'Teach the rope signal',
      'I can feel that little pause through the winch handle.',
      'Give me the line. I’ll repeat it until we agree on the count.',
      'We taught both crews the same rope signal. The first watch practises it on the slip.'
    ],
    [
      'Record the tug skipper',
      'I want the new crew to hear how the skipper counts the quiet gaps.',
      'I’ll ask her to talk through one crossing from the wheelhouse.',
      'We saved the skipper’s commentary. The relief crew play it with the channel chart open.'
    ]
  ),
  'aurora-post': returnTo(
    'One survey instrument can stay at the winter camp. What question should it answer?',
    [
      'Keep a light journal',
      'I can line up the fourth streak on a strip of paper every morning.',
      'I’ll mark where the sun was. We can compare them when winter ends.',
      'We left a prism journal at camp. Each survey team adds one morning of light.'
    ],
    [
      'Link the ridge clocks',
      'I’d like to know whether that double beat reaches the ridge first.',
      'I’ll call for a time check. We can compare the next two traces.',
      'We paired the camp clocks. The next team can compare both recordings to the second.'
    ]
  ),
  'storm-orchard': returnTo(
    'The spare winding can light one place after the press stops. Where would it help most?',
    [
      'Keep the sorting bench',
      'I can still see good fruit in the bottom of that bin.',
      'Give me a pool of light here. I’ll save the soft ones for tomorrow’s press.',
      'We kept the sorting bench lit. The last crate now goes into the morning press.'
    ],
    [
      'Light the cottage path',
      'I’d like to ask Gran which turn she loses sight of after dark.',
      'I’ll ring the cottage. She can tap when the bend comes into view.',
      'We lit the bend below the cottages. Gran walks down to meet the last pickers now.'
    ]
  ),
  'star-ferry': returnTo(
    'The transfer ring has one spare display. Who needs to see the next arrival?',
    [
      'Show the waiting families',
      'I can fit every landing time on this screen without a single passenger name.',
      'Give the little rescue boat a line of its own. Someone’s waiting for it too.',
      'We gave families a public arrival board. Even the smallest boat gets a line.'
    ],
    [
      'Give pilots a time check',
      'I want the ferry to call out the next pulse as it reaches the bridge.',
      'I’ll mark the delay. The relief pilot can compare it with the dock clock.',
      'We gave pilots a shared timing display. They check for old echoes before each docking.'
    ]
  ),
  'gaussian-workshop': returnTo(
    'One more plate can travel with the reconstruction. What will make it feel like home?',
    [
      'Keep the moving shadow',
      'I can tilt the lamp until the fern shadow reaches the armrest.',
      'Leave it there. That’s exactly where the afternoon used to fall.',
      'We sent a second view with the fern shadow. The family called it four o’clock.'
    ],
    [
      'Ask about the maker',
      'I’d like to hear how the maker started each carved wing.',
      'I’ll call the conservator. She still has the little bird he practised on.',
      'We added the maker’s practice carving beside the chair. The family can see how he learned.'
    ]
  ),
  none: returnTo(
    'The audience is still sitting in the dark. What should follow the final frame?',
    [
      'Hold the empty screen',
      'I can leave a little clear film after the last wave.',
      'Keep the projector turning. Let’s see who waves first.',
      'We held the empty screen. The first wave from the audience became our closing shot.'
    ],
    [
      'Call the actors back',
      'I want to hear those footsteps once more, this time from behind the seats.',
      'I’ll cue the cast. Watch the space between the last two rows.',
      'We brought the actors back through the audience. The walk to the screen is part of the ending now.'
    ]
  )
}
