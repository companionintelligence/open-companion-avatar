import type { JourneyId } from '../environmentTypes'

// In cast order, then the guest at the field location. The owner asks,
// their scene partner answers, and the owner reports back on a later visit.
export type Ambition = {
  goal: string
  routine: [morning: string, afternoon: string, evening: string]
  request: string
  label: string
  answer: string
  later: string
  together: string
  discovery: string
}

function aim(
  goal: string,
  routine: Ambition['routine'],
  request: string,
  label: string,
  answer: string,
  later: string,
  together: string,
  discovery: string
): Ambition {
  return { goal, routine, request, label, answer, later, together, discovery }
}

export const lifeStories: Record<JourneyId, [Ambition, Ambition, Ambition]> = {
  'old-gate': [
    aim(
      'Trace the stone carriers’ path',
      ['Unfolding the quarry maps', 'Walking the old boundary', 'Collecting quarry stories'],
      'My pupils think these stones flew here. Can you trace the cart road with me?',
      'Trace the cart road',
      'I know that bend. Gran said the horses got a bucket of apples there.',
      'I took the class along our route. Halfway up, a pupil spotted two iron rings in the rock.',
      'We asked the carter’s grandson about those rings. He’s taking our next class up the hill.',
      'I found a pupil’s map showing a ramp where the old road ends.'
    ),
    aim(
      'Save Gran’s alphabet for the apprentices',
      ['Sharpening a flat pencil', 'Copying worn letters', 'Practising curves by firelight'],
      'I can feel Gran’s tiny hook on this letter. Will you guide my pencil round it?',
      'Copy the hooked letter',
      'I’ve seen that hook on a school doorstep. I’ll find out who cut it.',
      'I found the hook in three more names. Gran must have taught a whole crew.',
      'We held a lettering lesson. Someone brought a fourth name, cut into a wooden spoon.',
      'I noticed a name cut into the wood of Gran’s pencil.'
    ),
    aim(
      'Find out who drew the tiny fox',
      ['Sorting paper rubbings', 'Tracing shallow cuts', 'Calling the retired masons'],
      'I nearly brushed away an ear. Can we take a rubbing before I touch the rest?',
      'Reveal the fox',
      'I see a second tail under the first. Someone changed their mind.',
      'I showed our fox around the court. A retired mason recognised her first drawing.',
      'We put out paper for the mason. She drew the whole litter from memory.',
      'I found a print below the fox. It fits under my little finger.'
    )
  ],
  'northern-lights': [
    aim(
      'Make a portrait of the night post',
      ['Cleaning frost off the lens', 'Scouting reflections', 'Timing the lantern exposures'],
      'I want the courier and her reflection in one shot. Will you check the lower edge?',
      'Frame the reflection',
      'I can see her boots twice. Even the postbag gets a twin.',
      'I printed our picture upside down by mistake. There’s another face in the ice.',
      'We found the second courier. She’s asked us for a portrait of the whole route.',
      'I took a long exposure. Lanterns appeared where the lake looked empty.'
    ),
    aim(
      'Deliver a letter made of light',
      ['Counting lit windows', 'Drawing the post route', 'Rehearsing lantern signals'],
      'The keeper taught me a flash for home. Can you help me get the pause right?',
      'Time the home signal',
      'I caught it in one exposure. That dark gap looks just like a doorway.',
      'I tried our signal after supper. Three windows answered from across the lake.',
      'We taught the children the reply. Now I get a welcome at every stop.',
      'I heard the keeper’s rhythm coming from an empty cabin.'
    ),
    aim(
      'Leave a lantern for the earliest departure',
      ['Sorting the camp photographs', 'Printing lantern designs', 'Calling the early travellers'],
      'Before the cabin wakes, can you help me find a sheltered spot for this lantern?',
      'Shelter the lantern',
      'I can see it from the bunks. The glow barely reaches the sleepers.',
      'I found a tiny mitten beside our lantern. Someone left a thank-you inside.',
      'We tracked down the little traveller. She wants to make the next lantern herself.',
      'I found a lamp already burning. The wick was braided from three colours.'
    )
  ],
  'star-deck': [
    aim(
      'Give the youngest passengers a view',
      ['Sketching window seats', 'Testing the sightlines', 'Watching the planet rise'],
      'I drew that window standing up. Can you check what a seated child would see?',
      'Check the low sightline',
      'I lose the rings at that height. What if we turned the model towards the glass?',
      'I tried our lower viewpoint with the class. A boy saw the moon in the reflection of the helm.',
      'We built a little viewing mirror. The front row has started naming the moons.',
      'I crouched beside the model. From there the deck looks like a hill.'
    ),
    aim(
      'Raise a second tree from one cutting',
      ['Checking new buds', 'Turning the cutting towards light', 'Counting leaves before dark'],
      'My smallest passenger has a green bump. Will you see if there’s a second one?',
      'Count the new buds',
      'I count two. I’d better leave space for another canopy in my drawing.',
      'I checked our cutting before breakfast. Both buds opened and one leaf is striped.',
      'We asked the school to name the sapling. They’ve sent twelve illustrated suggestions.',
      'I found a leaf turning towards a cabin that never goes dark.'
    ),
    aim(
      'Open the nursery’s first root diary',
      ['Numbering seed trays', 'Comparing root scans', 'Reporting the day’s growth'],
      'I think a root doubled back overnight. Can you follow it on the scanner?',
      'Follow the curled root',
      'I see where it turns. It goes right round the edge of the label.',
      'I moved the label we found. The root has grown straight down ever since.',
      'We let the children design the next tray. Their labels hang outside the glass.',
      'I saw two tiny roots reaching towards a single drop of water.'
    )
  ],
  'concert-stage': [
    aim(
      'Let the balcony test the opening beat',
      ['Listening for loose fittings', 'Testing the drum riser', 'Checking the balcony lights'],
      'I can hear the drum up here. Will you tell me if the light lands with it?',
      'Match the light to the drum',
      'I was a fraction late. Give me four more and I’ll land on the beat.',
      'I tried our timing from the cheapest seat. A whole row tapped the rail together.',
      'We gave the balcony a rehearsal of its own. They want to open the show.',
      'I sat in the back row. The railing hums a beat after the drum.'
    ),
    aim(
      'Give Dad a cue he can call himself',
      ['Drawing light patterns', 'Counting through the smoke', 'Practising Dad’s hand cues'],
      'Dad lifts one finger on four. Can you count me in while I set the lights?',
      'Count Jo in',
      'I saw his finger go up. Hold that last light for him.',
      'I let Dad call our cue. He held it so long the audience started waving back.',
      'We wrote his pause into the show. Dad’s teaching me a second signal for the encore.',
      'I found Dad’s first sketch. He drew a hand over the last cue.'
    ),
    aim(
      'Give the backstage crew a silent check-in',
      ['Sorting the cue sheets', 'Rehearsing at the lighting desk', 'Listening for the last reply'],
      'One short light means ready. Can you watch the wings for the reply?',
      'Watch the wings',
      'I saw the reply from stage left. Stage right needs another moment.',
      'I followed up on that late reply. The costume rack was hiding the lamp.',
      'We moved the rack and tested again. Even the dresser at the far end sees us now.',
      'I counted four replies at an empty rehearsal. Is the lamp reflecting?'
    )
  ],
  kitchen: [
    aim(
      'Teach the night crew to make stock',
      ['Sorting yesterday’s vegetables', 'Browning onions slowly', 'Saving broth for late arrivals'],
      'Dad went by smell. Would you tell me when the onions start to smell sweet?',
      'Check the onions',
      'I can smell them from the door. Save me a ladle before the night crew comes.',
      'I taught our onion trick to the night porter. He brought me a jar of his own stock.',
      'We traded jars at dawn. The porter wants to run a Sunday soup lesson here.',
      'I found Dad’s recipe. The only number he wrote was how many people came.'
    ),
    aim(
      'Trade one jar for a family recipe',
      ['Reading jar labels', 'Picking herbs for a barter', 'Trading recipes on air'],
      'I promised the baker a jar for her dumpling recipe. Which one would tempt you?',
      'Pick a jar for the baker',
      'I’ll give you the big spoon too. Ask her how she gets the edges so thin.',
      'I made the trade! The baker folds every dumpling round the handle of a spoon.',
      'We tried the baker’s fold. The neighbours ate the test batch before we could count it.',
      'I caught the baker at the window trying to read our labels.'
    ),
    aim(
      'Keep a serving for the last stallholder',
      ['Picking market basil', 'Measuring the harvest', 'Calling in the final bowl count'],
      'I’ve got one kettle and a long queue. Will you count the ladles with me?',
      'Count the servings',
      'I make it one short. I can stretch the pot with the rest of the squash.',
      'I saved the last bowl for the flower seller. She gave me a packet of basil seeds.',
      'We sowed the seeds in spare cups. Every stall has a seedling on its counter.',
      'I found a second carved spoon in the box. A child could hold it.'
    )
  ],
  workshop: [
    aim(
      'Bring a discarded wheel back into service',
      ['Checking the spoke tension', 'Straightening a bent rim', 'Putting tools back in order'],
      'I hear a tick every turn. Can you watch where the rim passes the brake?',
      'Find the ticking spoke',
      'I see the wobble. Reckon that wheel’s still got a race in it.',
      'I fixed the spoke you spotted. The wheel’s had two days on a courier bike without a tick.',
      'We put the old wheel on a loan bike. Its first rider asked to learn the repair.',
      'I spun the wheel backwards. The tick stopped.'
    ),
    aim(
      'Organise a first mile for nervous riders',
      ['Counting loan bikes', 'Plotting a gentle first mile', 'Pairing riders for tomorrow'],
      'My first mile was mostly walking. Can we show the new lot a simple wheel check?',
      'Practise a wheel check',
      'I’ll hold the bike steady. Give the wheel a spin and let them hear it.',
      'I tried our check with four beginners. One spotted my loose reflector before I did.',
      'We put that rider in charge of the start. I’ve been demoted to bringing biscuits.',
      'I drew a route on the window. Somebody’s added three little benches.'
    ),
    aim(
      'Make a quiet finish for tired riders',
      ['Sorting the relay panniers', 'Timing the last relay', 'Checking in with late finishers'],
      'Some riders want a little quiet. Will you help me mark the turn before the finish?',
      'Mark the quiet turn',
      'I’ll stand by the clock. A nod will tell me who wants the side lane.',
      'I met three riders at our quiet turn. One asked if she could help next time.',
      'We gave her the last shift. She welcomed the final rider with a flask of tea.',
      'I found a note asking if two riders could finish hand in hand.'
    )
  ],
  observatory: [
    aim(
      'Help the street find its first planet',
      ['Setting the orrery', 'Checking the telescope angle', 'Waiting for the streetlights to dim'],
      'I bet we can spot a planet before the stars come out. Will you line up the model?',
      'Line up the orrery',
      'I’ve got the same angle in my frame. Shall I leave room for the rooftops?',
      'I tried our line from the pavement. A girl on a scooter spotted Venus before I did.',
      'We drew a sky map on the pavement. The whole street came back to check our prediction.',
      'I tracked a point moving against the stars. Who’s holding a mirror?'
    ),
    aim(
      'Catch the owl that stole a comet photograph',
      ['Cleaning the telescope glass', 'Framing the moon globe', 'Watching for wings at dusk'],
      'My owl only shows up when I’m busy. Can you watch the edge of the sky for me?',
      'Watch for the owl',
      'I see two wings and no tail of dust. I think your comet has feathers again.',
      'I enlarged the frame you called out. The owl’s carrying a twig longer than its body.',
      'We compared our pictures. The same owl makes three trips to the roof every dusk.',
      'I checked my old comet photo. A second owl is hiding behind the first.'
    ),
    aim(
      'Print the lake and sky on a single sheet',
      ['Sorting glass negatives', 'Checking the plate viewer', 'Calling in the print times'],
      'Two seconds for the sky, three for the lake. Will you keep count for me?',
      'Time the lake print',
      'I can see the stars twice. There’s one extra light in the water.',
      'I checked that extra light on our print. A boat passed during the third second.',
      'We made a second print for the boatman. He found his own silhouette in the reeds.',
      'I spotted my thumbprint on the negative. There’s a tiny boat beyond it.'
    )
  ],
  'record-shop': [
    aim(
      'Reunite a lost receipt with its owner',
      ['Looking through old sleeves', 'Checking the secondhand bins', 'Playing the last customer’s pick'],
      'Mum kept receipts in sleeves. Can you help me read the faded shop name on this one?',
      'Read the faded receipt',
      'I know that address. We used to broadcast from the room upstairs.',
      'I took the receipt round to that shop. The owner remembered Mum and her Thursday visits.',
      'We invited the owner in. She brought a stack of sleeves with Mum’s notes in the margins.',
      'I found a rent receipt for this shop. Mum paid in advance for a whole year.'
    ),
    aim(
      'Build a radio hour from unexpected pairs',
      ['Hunting for odd records', 'Testing the loudspeakers', 'Cueing the midnight broadcast'],
      'I want a surprise after that quiet side. Will you pick something from the opposite bin?',
      'Pick an unlikely pairing',
      'I’d never put those two together. Listen to the way that second one starts.',
      'I aired our pair at midnight. A night bus driver called to suggest a third.',
      'We handed the last ten minutes to the bus driver. His passengers voted at each stop.',
      'I took a call from the harbour. A tug just answered our midnight broadcast with its horn.'
    ),
    aim(
      'Save the harbour’s last roll call',
      ['Labelling station reels', 'Checking the mixing desk', 'Broadcasting the evening tape'],
      'I need a clean end on the harbour tape. Can you listen for the last name?',
      'Check the last name',
      'I heard a voice under the gulls. Leave another second before the cut.',
      'I kept the extra second. The youngest deckhand says his own name twice.',
      'We took a copy to the pier. The deckhand wants to record the next roll call himself.',
      'I heard a whisper at the end of the tape. Someone is reading the names backwards.'
    )
  ],
  retrofutura: [
    aim(
      'Teach the night shift to read the panel',
      ['Checking the status lamps', 'Explaining the green screen', 'Watching the second tape bank'],
      'I taught my sister binary with pennies. Want to match her first number to the lights?',
      'Match the penny pattern',
      'I put the penny at the wrong end. That explains why I got eight instead of one.',
      'I tried our penny lesson with the new operator. She paid me back in perfectly counted change.',
      'We made a whole till of practice problems. The cleaners cracked the hardest one on their break.',
      'I found two pennies behind the panel. One has my sister’s initials.'
    ),
    aim(
      'Make a reel change foolproof',
      ['Checking the tape edges', 'Practising on the second bank', 'Watching the first run of the shift'],
      'I threaded my first reel backwards. Would you check which way this loose end points?',
      'Check the reel direction',
      'I see the shiny side. Good catch before the night run.',
      'I drew our threading trick beside the drive. The next trainee loaded it right on his first try.',
      'We asked him to draw the steps from memory. His arrows are much clearer than mine.',
      'I spotted an arrow under the spindle. The second bank points the other way.'
    ),
    aim(
      'Give a retired call sign one last shift',
      ['Comparing shift ledgers', 'Checking the dispatch clock', 'Listening for old call signs'],
      'I’ve got an old call sign here with no name. Will you check the late ledger?',
      'Match the call sign',
      'I recognise those initials. She always arrived before the clock lit up.',
      'I found our dispatcher. She still answers to Blue Finch, even at the bakery.',
      'We handed her the radio for a minute. Three old friends answered on the first call.',
      'I heard a retired call sign today. The voice sounded about twelve.'
    )
  ],
  'datacenter-1970s': [
    aim(
      'Show a payroll run in slow motion',
      ['Tracing the RAMAC read head', 'Tracing the plugboard wires', 'Comparing the disk and tape units'],
      'I’m trying to follow one wage slip through the room. Can you find its first stop?',
      'Trace one wage slip',
      'I can feel where that card caught. There’s a crease at the corner.',
      'I photographed each stop on our route. The crease appears a whole frame earlier than I expected.',
      'We made a flipbook from the photos. Visitors now race to spot the crease.',
      'I found a photo strip inside the Alto manual. The last frame is missing.'
    ),
    aim(
      'Find the machine that bent Dad’s card',
      ['Inspecting the tape reel', 'Checking the plugboard contacts', 'Listening to the old cabinets'],
      'Dad’s last card has a bite out of it. Can you see a matching nick on this reader?',
      'Match the bent corner',
      'I can line them up exactly. Someone left a pencil arrow just above the nick.',
      'I followed our pencil arrow under the cover. Dad had dated the repair in his own hand.',
      'We found the repair crew’s log. Dad signed off with a drawing of a tooth.',
      'I heard the same catch in both cabinets. Did Dad fix them both?'
    ),
    aim(
      'Settle the folded entry in the branch books',
      ['Sorting the payroll manifests', 'Rechecking the disputed total', 'Calling the branch office'],
      'I folded this page when the sums disagreed. Will you add the column from the bottom?',
      'Add the column backwards',
      'I get the same total that way. The carry mark looks like another one.',
      'I checked that mark against our copy. The branch had counted the same hour twice.',
      'We printed a wider column for the next run. The clerk has room to initial every correction.',
      'I unfolded a manifest. A second set of sums runs along the crease.'
    )
  ],
  'museum-1960s': [
    aim(
      'Put the night operator back in the tour',
      ['Starting the tape drive', 'Tracing a batch through the reader', 'Reading the printer log'],
      'The printer gets all the applause. Can you find the initials of the woman who fed it?',
      'Find the operator’s initials',
      'I’ve seen that sloping letter before. She wrote the repair times too.',
      'I found our operator’s old rota. She ran the printer and taught the next shift to read the log.',
      'We opened the tour with her first lesson. A visitor recognised her aunt’s handwriting.',
      'I found a star printed on the ribbon. One operator wore a ring like that.'
    ),
    aim(
      'Teach visitors to feel a worn card',
      ['Sorting the practice deck', 'Checking the reader slot', 'Matching cards to printouts'],
      'I can feel a soft edge on the eighth column. Would you compare it with a fresh card?',
      'Feel the eighth column',
      'I get a rough patch right there. I’ll put that one aside for the tour.',
      'I tried the comparison with my eyes shut. I can pick our worn card out of a whole pack.',
      'We built a touch tray. A visitor showed us a second kind of wear we’d missed.',
      'I checked the discarded deck. Every eighth card has the same soft edge.'
    ),
    aim(
      'Tell a clerk’s story without exposing wages',
      ['Sorting carbon copies', 'Reading reversed ink', 'Confirming archive permissions'],
      'I can still read the ink backwards. Could you check the copy for a name showing through?',
      'Check the reverse side',
      'I can just make out the first letter. One more sheet should cover it.',
      'I tried our extra sheet. The family approved the copy and sent a photograph of the wages desk.',
      'We mounted the photograph beside the copy. The clerk’s daughter supplied the caption.',
      'I read the blotter backwards. A clerk left a message for the next shift.'
    )
  ],
  'museum-1970s': [
    aim(
      'Make a puzzle out of the Altair switches',
      ['Setting the Altair switches', 'Testing a puzzle on the Apple', 'Timing the Cray challenge'],
      'I’ve hidden a birthday in these switches. Will you tell me which lights you’d count first?',
      'Decode the birthday',
      'I count seven. That was my first day teaching, if I remember right.',
      'I gave our puzzle to the class. They changed one switch and added ten years to my age.',
      'We let the children set a date for us. It took both of us to guess the school holiday.',
      'I recognised a pattern on the switches. My sister signed her name that way.'
    ),
    aim(
      'Let the quietest pupil teach the next lesson',
      ['Collecting questions by the Apple', 'Testing the class exercise', 'Counting turns at the VAX'],
      'I’ve got thirty questions and one machine. Will you pick the one without a name?',
      'Pick the unsigned question',
      'I like this one. How long would it take the Cray to count all the stairs in the school?',
      'I read our question aloud. The girl who wrote it had already counted the stairs herself.',
      'We gave her the first five minutes. She sent us back to count the steps outside.',
      'I opened the question box. Every slip asks for a turn at the board.'
    ),
    aim(
      'Get the last bus riders into computer club',
      ['Sorting the school kits', 'Checking the club timetable', 'Calling in the last bus'],
      'I know that stop as the Crooked Plum. Can you find its proper name on the board?',
      'Locate the Crooked Plum',
      'I see it just past the school. We can fit in one more turn before the bus.',
      'I tried the new time at our stop. Two brothers stayed long enough to finish their first program.',
      'We asked them to print a timetable. They put both names beside every stop.',
      'I counted the kits on the bus. Someone’s packed one for the driver.'
    )
  ],
  'museum-1980s': [
    aim(
      'Catch a one-frame joke in the twins’ film',
      ['Checking the Micro VAX log', 'Counting frames on the Commodore', 'Comparing the Macintosh copy'],
      'My sister swears a cat winks at her. Can you watch the corner when the title comes up?',
      'Catch the wink',
      'I saw it! Give me a pencil. I want to draw that little crooked eye.',
      'I slowed down our wink. The cat closes its eye exactly when the twins’ initials appear.',
      'We asked the twins about the wink. Now they want to hide a second joke for the next screening.',
      'I ran the title backwards. A pair of eyes opens before the screen goes dark.'
    ),
    aim(
      'Rebuild the colour the old monitor lost',
      ['Sketching on the Macintosh', 'Trying palettes on the Amiga', 'Checking the Commodore stripes'],
      'I remember a row of purple windows. Would you look at this frame from the side?',
      'Try a second viewing angle',
      'I see a stripe of red under the blue. That poor monitor’s doing its best.',
      'I mixed the two stripes we found. The windows finally match the twins’ old poster.',
      'We printed two versions on fanfold paper. Walk past them and the windows seem to open.',
      'I held up a strip of fanfold paper. The stripes line up with the folds.'
    ),
    aim(
      'Restore a missing name to the final reel',
      ['Sorting animation proofs', 'Checking the preview monitor', 'Calling the projection booth'],
      'My sister painted those signs. Can you check whether her name survived the last splice?',
      'Check the last credit',
      'I see the start of a surname right on the cut. Keep that strip.',
      'I joined our strip to the next reel. There’s her name in letters as tall as the title.',
      'We brought her to the screening. She stayed behind to teach us how she shaded the letters.',
      'I felt a splice after the credits. Someone hid a painting there.'
    )
  ],
  'museum-1990s': [
    aim(
      'Send the first class photo between schools',
      ['Opening the NeXT mailbox', 'Resizing pictures on the ThinkPad', 'Checking the iMac inbox'],
      'I’ve got one minute on the school line. Can you pick a crop that keeps everyone in?',
      'Frame the whole class',
      'I can trim the sky off the top. That leaves room for the teacher’s hat.',
      'I sent our smaller photo. The other school recognised the hat and asked who made it.',
      'We put the classes in touch with the hat maker. Her first lesson came through in four tiny pictures.',
      'I found an old class photo. Two teachers are wearing the same enormous hat.'
    ),
    aim(
      'Recover the class’s unfinished letter',
      ['Opening the Pentium drafts', 'Checking dates on the iMac', 'Sorting the NeXT mail queue'],
      'I saved two copies and forgot which was last. Will you look for the one with a goodbye?',
      'Find the final draft',
      'I see a postscript under that goodbye. Save the bit about the school tortoise.',
      'I sent the letter we found. The reply came addressed to the tortoise.',
      'We set up a mailbox for him. He’s already got more mail than the head teacher.',
      'I opened the first draft. Someone typed tiny footprints below the signature.'
    ),
    aim(
      'Teach the science club to hear a busy line',
      ['Checking the classroom disks', 'Testing the dial-up terminal', 'Reporting relay faults'],
      'I can whistle the first three chirps. Will you listen for the one the modem answers with?',
      'Listen for the fourth chirp',
      'I heard it on the second try. The first call ended on your whistle.',
      'I played our two calls for the club. One pupil spotted the click of a phone being picked up.',
      'We put the pupil in charge of the next lesson. She taught the room to sing both halves of the call.',
      'I heard a pupil whistle the greeting. The whole class whistled back.'
    )
  ],
  'gaussian-workshop': [
    aim(
      'Make a scale model of the family chair',
      ['Reading the tape measure', 'Counting the drill holes', 'Checking the armchair proportions'],
      'I can scale the chair from one measurement. Would you check where the arm begins?',
      'Measure the chair arm',
      'I’d start at that worn patch. You can still see where a small elbow rested.',
      'I tried our measurement on the model. The arms fit, but one foot floats above the table.',
      'We slipped a folded scrap under the foot. The family laughed and showed us the original wedge.',
      'I followed the drill holes. This chair used to have much shorter legs.'
    ),
    aim(
      'Separate the fern shadow from the carving',
      ['Following the plant’s shadow', 'Sketching the chair back', 'Measuring the gaps in the pattern'],
      'I think a leaf sneaked into the scan. Can you look for a stem that stops in midair?',
      'Trace the phantom leaf',
      'I see it beside the arm. The wood grain goes right through it.',
      'I traced the leaf we spotted. It lines up with a gap in the fern where a frond broke off.',
      'We made a pair of prints an hour apart. You can tell the time by where that leaf falls.',
      'I saw a stripe cross the seat when someone opened the window.'
    ),
    aim(
      'Find the maker’s hidden bird',
      ['Sorting reference plates', 'Checking the work lamp', 'Asking the family about the scans'],
      'Dad put a bird under every seat. Can you follow the little curve under this one?',
      'Look for the carved bird',
      'I see the tip of a wing. There’s a second curve a little further back.',
      'I looked again where you pointed. Two birds share a branch under the seat.',
      'We sent a print to the family. The twins say Dad carved one for each of them.',
      'I found two cuts under the polish. Dad always began a beak that way.'
    )
  ],
  none: [
    aim(
      'Tell a whole story in three gestures',
      ['Rehearsing a distant wave', 'Clapping the midpoint', 'Timing a closing bow'],
      'I want a wave to mean wait. Can you tell me when it starts to look like goodbye?',
      'Try a slower wave',
      'I nearly waved back. Hold your palm still for one more beat.',
      'I tried our pause with an audience. A man in the front row stopped halfway out of his seat.',
      'We wrote him into the ending. Now he stands up just in time to take the last bow.',
      'I waved with both hands. A visitor thought I wanted a hug.'
    ),
    aim(
      'Invent a dance for two people sharing a shadow',
      ['Clapping a pattern', 'Bowing in slow motion', 'Waving to an imaginary double'],
      'My shadow’s a terrible dancer. Would you clap while I try to get a step ahead of it?',
      'Clap for the shadow',
      'I missed a beat and you caught up. Let’s keep the mistake.',
      'I tried our missed beat again. A child in the audience supplied it with a sneeze.',
      'We left a gap for the audience. Last night a whole row stamped in unison.',
      'I caught a double shadow on the floor. One bows before I do.'
    ),
    aim(
      'Give an accidental stumble a proper ending',
      ['Sorting silent film cans', 'Counting projector frames', 'Calling the last take'],
      'I tripped on take three. Can you mark the frame just before I start to laugh?',
      'Mark the stumble',
      'I see your eyebrows go up. Give them a frame of their own.',
      'I held our frame for an extra beat. The audience laughed before I even fell.',
      'We filmed a second ending. This time I catch my hat and the rest of the cast falls over.',
      'I found a take where my hat rolls back. I couldn’t repeat it in a hundred tries.'
    )
  ],
  'cinder-gate': [
    aim(
      'Give a vanished house a postal address',
      ['Checking names at the arch', 'Counting aqueduct spans', 'Reading numbers by lantern light'],
      'I have a letter for the house with two doors. Will you look for the second hinge?',
      'Find the second hinge',
      'I see three nail holes in a row. The door must have opened towards the water.',
      'I took our hinge sketch to the village. Two families claim the same front door.',
      'We visited both families. One used the door at dawn and the other after dark.',
      'I found a brass number. Reads the same upside down.'
    ),
    aim(
      'Recover the rhythm of Dad’s paper birds',
      ['Studying the lantern flicker', 'Counting echoes under the arch', 'Timing the searchlight sweep'],
      'Dad used to fold on every third tick. Can you count while I try his last crease?',
      'Count three ticks',
      'I heard the wings open. First time a letter’s tried to deliver itself.',
      'I folded a second bird to our count. A pencilled number appeared under its wing.',
      'We matched the number to a postbox. There was a whole flock waiting inside.',
      'I held Dad’s bird to the light. A second wing appeared inside the first.'
    ),
    aim(
      'Return the lightest letter in the yard',
      ['Sorting undelivered letters', 'Checking the counter ledger', 'Calling the far bank'],
      'This envelope barely moves the balance. Will you check for a sheet stuck to the flap?',
      'Check the envelope flap',
      'I can feel a little ridge. Someone folded the paper as thin as a feather.',
      'I eased our sheet free. There’s a map on it, drawn entirely in dots.',
      'We held the dots over a street plan. They mark every house that took in a neighbour after the fire.',
      'I weighed an empty envelope. A seed rolled out on the second try.'
    )
  ],
  tidewatch: [
    aim(
      'Teach a new lookout to read the harbour',
      ['Reading the windsock', 'Checking the boathouse log', 'Sweeping the mouth of the harbour'],
      'Lookout, I see a seam in the water. Can you tell me where the ripples change direction?',
      'Trace the changing current',
      'I see it now. I’ve been staring at the gulls on the wrong side of it.',
      'I marked our seam on the chart. The youngest lookout spotted it moving before the tide turned.',
      'We gave her the morning watch. She’s started drawing the harbour as a series of little arrows.',
      'I watched gulls settle where the current usually runs fastest.'
    ),
    aim(
      'Make a welcome signal for Nell',
      ['Checking the life ring', 'Testing the welcome beam', 'Keeping watch by the boathouse'],
      'My sister teases me for flashing too often. Can you help me practise one short hello?',
      'Practise a short hello',
      'I counted just one. I’ll watch for a flash of orange on the water.',
      'I tried our hello at dusk. Nell dipped her orange sail and every boat behind her copied it.',
      'We painted a tiny orange sail in the log. The next keeper wants a sign for every boat.',
      'I saw orange paint on the door. Nell used to test her colours there.'
    ),
    aim(
      'Map the crew’s secret names for the buoys',
      ['Coiling rescue line', 'Checking the rescue winch', 'Calling the tug crews'],
      'I know the first buoy as Old Boot. Will you point out which one has the crooked cap?',
      'Find Old Boot',
      'I see it on the bend. That cap does look like a boot with the heel worn down.',
      'I asked around about our buoy. Three skippers call it Old Boot and one calls it Mum.',
      'We invited the skippers to label the model. There’s a story under every buoy now.',
      'I found a tiny boot painted under the model. Who beat me to it?'
    )
  ],
  'aurora-post': [
    aim(
      'Measure how the blue ice changes with light',
      ['Studying the ice basin', 'Sorting samples in the field case', 'Comparing notes at the lodge'],
      'I’m seeing two shades of blue. Will you shade the edge and tell me which one stays?',
      'Compare the two blues',
      'I still see the deep one. It’s the colour of Mum’s mixing bowl.',
      'I repeated our test at noon. The deep blue follows a line of bubbles under the surface.',
      'We mapped the bubble line together. It follows the shape of a stream in an old survey.',
      'I compared yesterday’s sketch. The blue patch moved but the shadow stayed still.'
    ),
    aim(
      'Recreate Mum’s first night survey',
      ['Packing the field case', 'Reading old lodge records', 'Lining up the searchlight'],
      'Mum drew a spoon beside this reading. Could you help me find that shape in the ice?',
      'Find the spoon shape',
      'I remember that bend. Follow the handle and see where the ice goes clear.',
      'I checked the handle we found. Mum marked the same clear patch twenty winters ago.',
      'We laid the two sketches together. The handle’s grown a little longer than my whole arm.',
      'I found Mum’s spoon in the field case. There’s a date on the handle.'
    ),
    aim(
      'Identify a new rhythm under the glacier',
      ['Aligning survey prisms', 'Calibrating the prism bench', 'Listening to the camp radio'],
      'I hear two taps and a long gap. Will you count the peaks on the trace?',
      'Count the ice pulses',
      'I see a smaller third one. It comes a moment after the radio goes quiet.',
      'I took our count up the ridge. The extra pulse returns whenever the meltwater starts running.',
      'We made a chart of the pulses. The cook heard the same rhythm under the lodge floor.',
      'I heard a regular tick. It stops whenever the cook closes the door.'
    )
  ],
  'storm-orchard': [
    aim(
      'Save the golden pears for Gran’s lantern supper',
      ['Checking the pears for colour', 'Hanging ribbons near the mill', 'Testing the lantern coil'],
      'Gran loved the pear that went pink on just one cheek. Can you help me spot it?',
      'Pick the pink-cheeked pear',
      'I see it catching the light. Mind if I borrow that colour for a lantern?',
      'I sliced our pear for supper. The pink ran right through to the seeds.',
      'We saved a seed for every guest. Gran’s neighbours want to plant a row by the mill.',
      'I found one pear still glowing at midnight. A firefly was on the stalk.'
    ),
    aim(
      'Build a lantern that turns with the mill',
      ['Checking the spare coil', 'Testing shadows under the pear tree', 'Aiming the searchlight'],
      'I’ve got a slow turn and a short flicker. Would you count the shadows on the branches?',
      'Count the moving shadows',
      'I count four leaves going round the trunk. That tree looks ready to dance.',
      'I changed the winding after our count. Now a single leaf of light makes a full turn.',
      'We cut little leaves for every lantern. At supper the whole table looked alive.',
      'I heard the mill turn after the wind dropped. There’s spring in that winding.'
    ),
    aim(
      'Make a pressing from the storm windfalls',
      ['Sorting spare windings', 'Testing the winding bench', 'Calling in the fruit count'],
      'Gran made me promise to use every good apple. Will you help me count the windfalls?',
      'Count the windfalls',
      'I’ve found a whole basket under the hedge. The storm did half our picking for us.',
      'I pressed our basket separately. The juice came out the colour of the sunset.',
      'We took a jug to supper. The oldest picker recognised a variety we thought we’d lost.',
      'I cut the smallest windfall. The flesh is red right to the core.'
    )
  ],
  'star-ferry': [
    aim(
      'Draw a route home for the ferry cook',
      ['Checking the dish bearing', 'Marking the landing pad', 'Taking bearings from the airlock'],
      'My brother navigates by soup breaks. Will you help me mark where his galley window faces home?',
      'Plot the galley view',
      'I’ve got the angle. He’ll see home halfway through peeling the potatoes.',
      'I sent him our map. He’s drawn a tiny saucepan beside every star he can see.',
      'We printed the map on the menu. Half the passengers have asked for window seats.',
      'I checked the menu. Three meals named after stations we’ve never visited.'
    ),
    aim(
      'Return a postcard to a missing station',
      ['Checking the landing lights', 'Tuning the dish', 'Scanning for station beacons'],
      'Copilot, I’ve got half a postmark and a hunch. Can you check the beacon against this stamp?',
      'Match the postmark',
      'I see the same three bars. That station changed its name when I was small.',
      'I tried the old name we found. A retired dockhand answered and asked who sent the card.',
      'We put the dockhand on the line. He recognised his handwriting from his very first flight.',
      'I held the postcard against the glass. The holes in the stamp match a line of stars.'
    ),
    aim(
      'Give a nervous shuttle crew a steadier approach',
      ['Reviewing flight recorders', 'Checking the manifest terminal', 'Listening for late arrivals'],
      'I want a beat the trainee can follow. Can you tap along with the slow pulse?',
      'Tap the approach beat',
      'I can keep that pace. Leave a little room after the fourth tap for the reply.',
      'I sent our count to the trainee. She kept it steady all the way to the ring.',
      'We asked her to call the next approach. She added a fifth tap to say everyone was home.',
      'I replayed the flight recorder. Someone taps a count between calls.'
    )
  ]
}
