import type { JourneyId } from '../environmentTypes'

export type Stop = {
  title: string
  invite: string
  accept: string
  dare: string
  together: string
  contest: string
}

export type VisitStory = {
  to: JourneyId
  stops: [Stop, Stop, Stop, Stop]
}

function stop(title: string, invite: string, accept: string, dare: string, together: string, contest: string): Stop {
  return { title, invite, accept, dare, together, contest }
}

// At each stop the local partner invites the visitor and recounts the result.
// The travelling partner answers. Both branches leave a thread for the next host.
// Hosts alternate, starting at home, crossing both workplaces, then ending at home.
export const visitStories: Record<JourneyId, VisitStory> = {
  kitchen: {
    to: 'storm-orchard',
    stops: [
      stop(
        'The pear nobody buys',
        'Oren brought a sack of bruised pears. Will you taste a spoonful with us before I add the sugar?',
        'I’ll mash one with a fork. Tell me when the pulp feels smooth.',
        'I bet you can pick the bruised ones blind. They’re twice as sweet.',
        'We left the sugar in the jar. A spoonful of pear held its shape like jam.',
        'You picked the ugly pear three times. Oren wants that score on the jar.'
      ),
      stop(
        'A gentle squeeze',
        'Will you help Nell and me set the hilltop press for those soft pears?',
        'I’ll catch the first cup. Save the pulp for my dumplings.',
        'Race you to a full cup with a ladle and a sieve.',
        'We eased off half a turn. The press gave us juice and a whole bowl of filling.',
        'Nell beat my press by a mouthful. My machine is taking it very well.'
      ),
      stop(
        'The last market stall',
        'Can you lure a customer over to try our pear dumplings while Oren pours the juice?',
        'I can make a fine dinner bell out of this empty jug.',
        'I say a free sip will draw a longer queue than a free bite.',
        'Our first customer was the porter. He took a dozen up to the night crew.',
        'The bites won. Nobody could say “pear dumpling” with a straight face after the sixth sample.'
      ),
      stop(
        'Windfall supper',
        'Nell wants to pay the pickers back. Will you help us set a supper beneath Gran’s pear tree?',
        'I’ll pinch a little leaf into each dumpling so they know whose tree it came from.',
        'Try beating me to thirteen bowls. I’ve had practice.',
        'We served the pickers first. They saved a stool for me and left the windfalls on the menu.',
        'Nell had thirteen bowls out before I had twelve spoons. The youngest picker ate with his hands.'
      )
    ]
  },
  'storm-orchard': {
    to: 'workshop',
    stops: [
      stop(
        'The hill nobody rides',
        'Lee’s charity ride ends at our mill. Can you help us trace a kinder climb past the pear tree?',
        'I’ll ride it at walking pace. My slowest rider gets to set the route.',
        'I bet I can get up the long bend before you walk the shortcut.',
        'We found a resting place in the shade. The mill looks close enough to touch from there.',
        'Lee won by a wheel. She stopped under the tree and declared a compulsory picnic.'
      ),
      stop(
        'Lunch on two wheels',
        'Will you help Oren and me pack the relay panniers so the picnic survives the bend?',
        'I’ll weigh the fruit in pairs. The bags should hang like a level beam.',
        'My pears against your bread rolls. Let’s see whose load shifts less.',
        'We tucked the bread round the pears. Nothing rattled, even on the cobbles.',
        'The rolls stayed put. Oren’s prize pear turned up in my shoe.'
      ),
      stop(
        'The press yard stop',
        'Can you judge where Lee and I should put the drinks stop so nobody queues on the slope?',
        'I’ll roll in with full bags. Give me a wide turn by the press.',
        'Time us both round the yard. Last one back fills the jugs.',
        'We tried it loaded. There’s room for two bikes abreast beside the press.',
        'Lee cut inside and won. I filled the jugs and she painted arrows for the turn.'
      ),
      stop(
        'A finish for everyone',
        'Oren’s here with the picnic photos. Will you help us pick one to hang by Theo’s racing wheel?',
        'I like the one where all the riders are looking back down the hill.',
        'I’ll back the last rider against your sprint champion. Let the mechanics vote.',
        'We picked the moment everyone turned to cheer the last rider. You can almost hear it.',
        'The mechanics voted for the last rider. She’s leading next year’s ride.'
      )
    ]
  },
  workshop: {
    to: 'museum-1960s',
    stops: [
      stop(
        'The unpaid mile',
        'Ben found an old courier slip under the workbench. Can you help us read the greasy signature?',
        'Hold the work lamp low. I’ll feel where the pen pressed hardest.',
        'I’ll bet a biscuit that last mark is a wheel.',
        'We made out a wheel beside a name. Whoever signed it delivered the midnight payroll.',
        'Ben earned his biscuit. That little wheel was the courier’s mark on the payroll run.'
      ),
      stop(
        'A carbon copy',
        'Will you help Lee and me match the wheel on that slip to a carbon copy at the river archive?',
        'I’ll check the edges. Riders fold receipts small enough to slip inside a glove.',
        'First one to find a thumbprint in chain oil gets the last biscuit.',
        'We found the fold and the wheel. The courier had signed for two journeys that night.',
        'Lee found the smudge first. Two prints, two trips, one line of pay.'
      ),
      stop(
        'Two trips in the rain',
        'Can you help Ben and me retrace both deliveries from the relay depot before the clock runs out?',
        'I’ll read out the stops and keep my finger on the return time.',
        'I’ll take the return leg. See which of us can keep the old timetable.',
        'We got back soaked. The second run carried the corrected pay packets.',
        'Ben beat the clock coming back. He was carrying half the load and twice the apologies.'
      ),
      stop(
        'A line in the ledger',
        'Lee’s brought both times. Will you help us lay out a corrected payroll line at the printer?',
        'I’ll spell out the rider’s name. That wheel deserves a person beside it.',
        'I reckon my handwritten slip will beat the printer for clarity.',
        'We printed both trips beside the rider’s name. His daughter asked for the first copy.',
        'Lee’s handwriting won. We put her slip beside the printout so visitors can see what went missing.'
      )
    ]
  },
  'museum-1960s': {
    to: 'concert-stage',
    stops: [
      stop(
        'A rhythm in the cards',
        'Jo heard a beat in Dad’s old card reader. Will you count the gaps with us?',
        'Four beats, then a breath. I’ll pencil the long gap into my cue book.',
        'Bet I can clap the pattern before the reader finishes a second pass.',
        'We counted a pause every fourth card. Dad used that gap to straighten the stack.',
        'Jo was a beat ahead until the long pause. That was Dad’s little trick with the stack.'
      ),
      stop(
        'The back row test',
        'Can you sit at the back of the amphitheatre and tell Ben and me when you see that pause?',
        'I’ll hold up the bent card for one extra beat. Watch the light through it.',
        'I’ll wager a raised card reads better from there than your smallest cue light.',
        'We held the light through the holes. You could count the pause from the very last seat.',
        'The cue light won at a distance. Ben’s card cast a beautiful shadow across the front row.'
      ),
      stop(
        'Names in the rests',
        'Jo wants to credit the night crew in the pauses. Will you help us choose names from the river archive?',
        'I’ll fit one name into each gap and leave the long ones a little longer.',
        'You take the ledger. I’ll see how many names I can find on the backs of the copies.',
        'We gave each person a full pause, even the apprentice who worked a single Friday.',
        'Jo found three more names on the back. She won us a whole extra verse.'
      ),
      stop(
        'Four beats for Dad',
        'Will you take Dad’s seat while Ben and I run the night crew tribute from the light board?',
        'I’ll feed the cards in order. Give me a nod when Dad’s name comes up.',
        'Try to catch me slipping an extra beat in before the last name.',
        'We ran it twice. Dad came in on the third pass and counted us all in with his fingers.',
        'You caught the extra beat. Dad liked it so much he asked us to keep it as a bow.'
      )
    ]
  },
  'concert-stage': {
    to: 'none',
    stops: [
      stop(
        'The unsounded encore',
        'Rose wants to film a silent encore. Can you help us make a drum solo out of shadows?',
        'I’ll frame the hands and leave the sticks just outside the picture.',
        'I bet my bare hands can steal the scene from your whole drum kit.',
        'We kept the sticks out of frame. The shadows looked like two swallows chasing each other.',
        'Rose won with a little flutter of her thumbs. Everyone saw a bird.'
      ),
      stop(
        'A bird in the trees',
        'Will you sit with Jo and me at the woodland screening and point out where our shadow bird vanishes?',
        'I’ll mark the fade in my notebook. Even a bird needs an exit cue.',
        'Race you to spot the very last wingtip against the leaves.',
        'We lost the bird just as a real one landed on the screen. I’m keeping that frame.',
        'Jo spotted one more wing than I did. A real bird had joined the cast.'
      ),
      stop(
        'The empty spotlight',
        'Can you help Rose and me aim the amphitheatre light where the real bird landed in our film?',
        'Let’s leave an empty patch of light there. Someone in the crowd might fill it.',
        'My bet is a child will fly into that light before either of us does.',
        'We left the spot open. Three little pairs of hands flew into it from the front row.',
        'Rose called it. A small boy beat us to the light with his coat spread wide.'
      ),
      stop(
        'A credit for the audience',
        'Jo’s got the last shot. Will you help us invent a silent credit for the children in the studio?',
        'I’ll open my cue book like wings and let the children answer.',
        'I challenge you to get a bigger wave than my four-count bow.',
        'We ended on a whole flock of waving hands. The children named the film Our Turn.',
        'You won the wave. Jo’s bow is still in the picture, almost hidden under all those hands.'
      )
    ]
  },
  none: {
    to: 'record-shop',
    stops: [
      stop(
        'A scene for radio',
        'Liv wants my silent film for her radio show. Can you help us describe a handshake without words?',
        'You do the hands. I’ll listen for the sleeves brushing together.',
        'I can get a better handshake out of two record sleeves. Close your eyes.',
        'We heard a rustle, a pause, then a tap. The pause sounded almost shy.',
        'Liv won with two paper sleeves. The second one hesitated before it answered.'
      ),
      stop(
        'A sound off the water',
        'Will you help Rose and me record a reply to that shy handshake in the harbour yard?',
        'I’ll wait for the water to slap the wall twice. It’s a very patient actor.',
        'I’ll take the water, you take the horn. Whose reply will sound more welcoming?',
        'We caught two soft slaps against the wall. Even the harbour took its time answering.',
        'The water won. The horn sounded like somebody wanted their hand back.'
      ),
      stop(
        'A pause in the woods',
        'Can you help Liv and me line the harbour sounds up with the woodland screening?',
        'I’ll start the reel on the first glance. Wait for the hands.',
        'You watch the film. I bet I can find the handshake with my eyes shut.',
        'We let the water answer a beat late. The whole audience reached out at once.',
        'Liv missed by one beat. The audience laughed, so we kept the delay.'
      ),
      stop(
        'Side B for two',
        'Rose has the final cut. Will you help us choose a record to follow the handshake on air?',
        'Pick a sleeve with a pair of faces. I’ll look for the same little pause in the grooves.',
        'I bet the oddest record in your bins will get the most calls.',
        'We played a duet. Two old friends rang from opposite sides of the harbour.',
        'Rose’s oddball pick won. Our first caller wanted to know who played the sea.'
      )
    ]
  },
  'record-shop': {
    to: 'museum-1990s',
    stops: [
      stop(
        'The sleeve with an address',
        'Sol spotted a school address on my first borrowed record. Can you help us read the faded ink?',
        'I’ll turn it towards the neon. Check whether the last character is a zero.',
        'I’ll bet the last character is a letter. Loser has to write to the school.',
        'We found the school initials under a price sticker. The record belonged to its radio club.',
        'Sol won by one small letter. I owe the school radio club a very late reply.'
      ),
      stop(
        'One minute online',
        'Will you help Liv and me squeeze a greeting for the radio club through the coastal relay?',
        'I can say hello in ten seconds. Use the rest for the crackle of their record.',
        'Bet my little voice clip gets through before your picture of the sleeve.',
        'We sent a hello and a little crackle. The school asked for the other side.',
        'Liv’s hello won. By the time my picture arrived they were asking for side B.'
      ),
      stop(
        'Two coasts on air',
        'Can you count Sol and me in at the broadcast yard so the school can join us for side B?',
        'I’ll watch for their return signal. I’ve learned to check which way the reel turns.',
        'I bet I can call their first reply closer than the station clock can.',
        'We left the line open. The children introduced side B in their own words.',
        'Sol guessed to the second. A whole classroom shouted over my introduction.'
      ),
      stop(
        'A home page for the club',
        'Liv saved the introductions. Will you help us put the club’s first page together on the iMac?',
        'Put a question above the sleeve. Who’s borrowing it next?',
        'My hand-drawn button against your neat little arrow. Let the class choose.',
        'We added a borrowing list. By lunch a pupil had signed up to run the show.',
        'Liv’s crooked button won. Click it and the class introduces the next borrower.'
      )
    ]
  },
  'museum-1990s': {
    to: 'northern-lights',
    stops: [
      stop(
        'A picture too big to send',
        'Erik wants to send a photo to the retiring keeper. Can you help us crop it on the ThinkPad?',
        'Keep the last lit window. She’ll know how far I walked to get that picture.',
        'I bet I can tell you the village from a single square of that photograph.',
        'We saved the window and a sliver of sky. The file finally fit on one disk.',
        'Erik named the village from a yellow dot. We kept that dot and trimmed the sky.'
      ),
      stop(
        'The dark pane',
        'Sol spotted a dark window in the crop. Will you help us match it to a cabin from lantern camp?',
        'I’ll line up the roof edges. I was looking at the picture backwards earlier.',
        'You count windows. I’ll race you using just the shapes of the roofs.',
        'We matched it to the keeper’s empty cabin. Her last round had already begun.',
        'Sol found it first by the crooked chimney. The keeper had left for her last round.'
      ),
      stop(
        'The last delivery',
        'Will you help Erik and me send the picture through the relay before the keeper gets back?',
        'I’ll write the greeting. She carried my first letter, so this one has to count.',
        'I’ll take the short note. You send the picture. Let’s see which crosses the coast first.',
        'We tucked the note under the picture. The keeper’s neighbour printed both for the window.',
        'The note won. Her neighbour put it up, then squeezed the picture in beside it.'
      ),
      stop(
        'One more lit window',
        'The keeper’s back. Can you help Sol and me frame her cabin under the northern lights?',
        'I’ll leave room at the bottom this time. We can fit her reply under the picture.',
        'I’ll try a close view. Bet she likes her own handwriting better than all that sky.',
        'We caught her holding the picture to the glass. She’d stamped “Delivered” across the back.',
        'Sol’s close view won. She’d written “Your route now” in big blue letters.'
      )
    ]
  },
  'northern-lights': {
    to: 'aurora-post',
    stops: [
      stop(
        'A blue line in the snow',
        'Bram saw a blue stripe in my lake photo. Will you help us find it among the ice crystals?',
        'I’ll hold a crystal up like Mum holds a glass of water. Try a low angle.',
        'I can make that stripe with one crystal before you get the camera ready.',
        'We tilted the crystal together. There was the stripe, thin as a line of blue ink.',
        'Bram had two stripes before the shutter opened. He wants to show his mum.'
      ),
      stop(
        'The cutter’s angle',
        'Can you help Erik and me find Mum’s favourite cut with the prism mount at glacier camp?',
        'I’ll mark the angle on the back of the photo each time we find a stripe.',
        'I’ll trust my eye against your measuring marks. Closest to blue wins.',
        'We found the angle she calls a slice of pie. The blue ran right across Erik’s photograph.',
        'Erik was closer. Mum laughed when I told her I’d measured the wrong edge of the pie.'
      ),
      stop(
        'The lantern print',
        'Will you help Bram and me make a print of that blue stripe at lantern camp?',
        'I’ll steady the glass. Mum says a good cut should throw a straight shadow.',
        'Try your longest exposure. I’ll try one quick flash of lantern light.',
        'We printed the stripe beside the keeper’s route. It ran like a river between the cabins.',
        'The quick flash won. Bram’s blue line picked out every cabin on my old route.'
      ),
      stop(
        'A slice for Mum',
        'Erik brought the print back. Can you help us set it beside Mum’s sample at the ice basin?',
        'I’ll write the names of the cabins along the edge, like addresses on a letter.',
        'I bet your mum can recognise that cut before she reads our label.',
        'We labelled the print together. Mum traced the blue with her finger and named her first cabin.',
        'Erik was right. Mum knew her cut instantly and asked to teach it on my next shift.'
      )
    ]
  },
  'aurora-post': {
    to: 'observatory',
    stops: [
      stop(
        'The extra moon',
        'Finn caught two moons above my tripod. Will you help us find the second one in the ice basin?',
        'I’ll lower the camera. An accidental moon deserves a decent portrait.',
        'I bet I can make a third moon before you find the second.',
        'We found it on the wet rim of the basin. One small ripple made it wink.',
        'Finn made three with a drop of water. Mine winked, which ought to count for something.'
      ),
      stop(
        'A ripple on glass',
        'Can you help Bram and me catch that wink on a glass negative by the lake?',
        'I’ll tap the water with the tip of my pencil. You call the count.',
        'I’ll bet one drop from my glove gives you a sharper wink than the whole lake.',
        'We caught a perfect crescent under the round moon. It looks like the lake is smiling.',
        'The glove won. One drop drew a silver smile beneath the moon.'
      ),
      stop(
        'A bowl of sky',
        'Will you help Finn and me repeat the lake trick for the night crew at glacier camp?',
        'I’ll lay the negative beside the prism. Anyone can try matching the smile.',
        'Give me a soup spoon. I bet it holds a better moon than your field prism.',
        'We passed the glass around. The cook found the same smile in a bowl of water.',
        'Finn won with the cook’s spoon. Nobody wanted to stir the soup after that.'
      ),
      stop(
        'The moon in a spoon',
        'Bram brought the cook’s spoon. Will you help us frame it beside the moon globe for the crew?',
        'I’ll tilt the handle till the little moon sits right over the big one.',
        'I bet my mum can tell which moon is in a spoon even if you hide the handle.',
        'We lined them up. The cook asked for a copy to hang over the sink.',
        'His mum spotted the scratch on the spoon. We sent her the print and a polishing cloth.'
      )
    ]
  },
  observatory: {
    to: 'museum-1980s',
    stops: [
      stop(
        'An owl between stars',
        'Rose thinks my owl photo hides a second bird. Will you help us trace the gap beside its wing?',
        'I’ll draw the empty spaces on fanfold paper. That’s where the shy ones hide.',
        'Give me ten dots. I bet you’ll see the other bird before I draw a beak.',
        'We traced a tiny beak in the gap. My accidental portrait is a family photograph.',
        'Rose needed seven dots. Now I can’t look at the picture without seeing the chick.'
      ),
      stop(
        'The missing wingbeat',
        'Will you help Finn and me slip the little owl into a missing frame at the outdoor cinema?',
        'I’ll lend you the negative. Leave the blur on the wingtips.',
        'I bet the audience spots the blur before they notice a single feather.',
        'We let the blur spill over the edge. A child in the front row flapped back.',
        'Finn called it. The audience saw a flutter and demanded a second look.'
      ),
      stop(
        'A seat by the lake',
        'Can you help Rose and me set the lake camera where the little owl might come into focus?',
        'I’ll draw the branch as it looks from here. Save a space for the chick.',
        'My sketch against your photograph. First to catch a wing wins.',
        'We lined up with the empty fork. The chick landed squarely inside Rose’s pencil marks.',
        'Rose caught the wing first. I got the landing and a thoroughly surprised face.'
      ),
      stop(
        'A bird in eight squares',
        'Finn brought the landing shot. Will you help us turn it into a tiny owl on the Amiga?',
        'I’ll take the eyes. Make one a square wider for the surprise.',
        'I’ll try eight squares. See if you can make that face with fewer.',
        'We gave the chick one enormous eye. Now it blinks at the end of every screening.',
        'You did it in six squares. Finn spent the last two on a little branch.'
      )
    ]
  },
  'museum-1980s': {
    to: 'star-deck',
    stops: [
      stop(
        'A tree from memory',
        'Tess remembers a tree from a lost orchard. Will you help us sketch its outline on the Macintosh?',
        'I’ll start with the low fork. That’s where I used to sit with a book.',
        'I’ll draw it from the fork. You draw it from the ground. Let’s see whose looks taller.',
        'We made a crooked fork with room for a reader. Tess remembered a cutting just like it.',
        'Tess won by a mile. From the fork the little cutting in her sketch reached the stars.'
      ),
      stop(
        'A passenger with roots',
        'Will you help Rose and me match that crooked fork to a cutting in the orbital nursery?',
        'I’ll hold the outline against the light. Turn each tray a quarter turn.',
        'I’ll use shadows. You read the labels. First to find the fork gets naming rights.',
        'We found our passenger in the last tray. She’d grown a third leaf since breakfast.',
        'Rose won with a shadow. She named the little passenger Bookmark.'
      ),
      stop(
        'A year in a minute',
        'Can you help Tess and me animate the cutting’s first year for the cinema audience?',
        'I’ll show you where the new buds go. Give each one time to unpack.',
        'Bet I can tell which leaf you drew upside down from the last row.',
        'We gave every bud a frame of its own. Somebody applauded the first apple.',
        'Tess found the upside-down leaf. We turned it into a very persistent butterfly.'
      ),
      stop(
        'Room for a reader',
        'Rose has the last frame. Will you help us pick a spot for the cutting near the deck tree?',
        'I’ll check the view from book height. A reader needs a patch of sun.',
        'Let’s compare our spots at noon. The longest patch of reading light wins.',
        'We left a gap beside the tree. A child brought a book and read to both passengers.',
        'Rose found the sunniest spot. My little passenger now has a daily story hour.'
      )
    ]
  },
  'star-deck': {
    to: 'tidewatch',
    stops: [
      stop(
        'A berth for a seed',
        'Kit wants a garden at the lighthouse. Will you help us pick a seed that can travel in his pocket?',
        'Something small, please. I’ve already got a pocket full of spare buttons.',
        'Bet I can pick out a seed smaller than the tiniest button on my coat.',
        'We chose a pinch of cress. Kit tucked the seeds inside an envelope meant for buttons.',
        'Kit won with a speck of cress. I packed a few dozen friends for the voyage.'
      ),
      stop(
        'A garden out of the spray',
        'Can you help Tess and me find a sheltered patch for the cress on the outer breakwater?',
        'I’ll watch where the wind leaves the dry leaves. Seeds like the same seats.',
        'My leaf against your windsock. Which finds a quiet spot first?',
        'We found a dry ledge behind the wall. Even my spare buttons stayed put.',
        'The leaf won. It landed on the one ledge I’d never thought to check.'
      ),
      stop(
        'A little tide in orbit',
        'Kit brought a sketch of the ledge. Will you help us try a watering tray in the nursery?',
        'I’ll mark high and low water. Finally, a tide I can manage with a teaspoon.',
        'Race you to the first green shoot. I’ll try a damp scrap of cloth.',
        'We kept the water below the top mark. By breakfast the cress was standing to attention.',
        'Kit’s cloth sprouted first. The new passengers travelled home wrapped in it.'
      ),
      stop(
        'The keeper’s first harvest',
        'Tess says our cress is ready. Will you help us cut the first handful by the boathouse?',
        'I’ll leave the small shoots standing. They’ve only just arrived.',
        'I can make one handful feed the whole watch. How many sandwiches can you manage?',
        'We left half the little garden growing. Everyone on watch got a peppery bite.',
        'Tess stretched a handful to twelve sandwiches. I made four and quietly ate the evidence.'
      )
    ]
  },
  tidewatch: {
    to: 'star-ferry',
    stops: [
      stop(
        'A postcard without a port',
        'Ada’s postcard shows a lamp just like ours. Will you help us match the view from the signal post?',
        'I’ll line up the railing. Watch for a gap where the last bollard ought to be.',
        'Bet I can prove it’s a ferry port before you find the matching railing.',
        'We lined up the gap. A ring of lights was floating above the rail in the picture.',
        'Ada won. I’d mistaken a glowing docking ring for a life ring.'
      ),
      stop(
        'The old transfer bay',
        'Copilot, can you help Kit and me find that postcard angle from the transfer ring?',
        'I’ll count the lights. I get nervous halfway round, so check my count.',
        'I bet the gap in the lights gives us the answer faster than your flight recorder.',
        'We counted seven lights and a gap. The old crew used it to mark the mail bay.',
        'Kit had the mail bay picked out before I got the recorder open.'
      ),
      stop(
        'A stamp from the sea',
        'Can you help Ada and me make a reply card from the breakwater for the old mail crew?',
        'I’ll frame the life ring. Put your lamp right in the middle.',
        'I bet the crew will pick your sea spray over my perfect circles.',
        'We caught the lamp through the life ring. It looked just like a tiny transfer bay.',
        'The crew voted for the spray. Ada asked for a dry copy to tuck into her log.'
      ),
      stop(
        'A return address',
        'Kit’s reply needs a destination. Will you help us look up the old mail crew at the ferry console?',
        'I’ll read the names aloud. I’d hate to leave someone off the list.',
        'Bet I can spot the keeper’s call sign before your console finishes searching.',
        'We sent a card to every name. One came straight back with a new port to visit.',
        'Kit won by a blink. The keeper wrote back asking us to start a postcard exchange.'
      )
    ]
  },
  'star-ferry': {
    to: 'retrofutura',
    stops: [
      stop(
        'Two tickets for one seat',
        'Sol found a duplicate seat on my last flight. Will you help us check both tickets at the console?',
        'I’ll read the numbers from the right this time. I’ve made that mistake before.',
        'Bet I can catch the odd digit before you finish counting passengers.',
        'We checked twice. Same seat, same passenger, two different departure dates.',
        'Sol found a date I’d missed. Our mystery passenger had booked the same seat two nights running.'
      ),
      stop(
        'The missing departure',
        'Ada wants both nights accounted for. Can you help us check the dispatch ledgers?',
        'I’ll take the late departures. A pilot remembers a long wait.',
        'I’ll race your dispatch clock. Bet the missing flight is on tomorrow’s page.',
        'We found the first flight under delays. The clock had rolled past midnight.',
        'Ada won. One minute past midnight put the first flight on a fresh page.'
      ),
      stop(
        'A voice in the delay',
        'Will you help Sol and me find the midnight announcement on the transfer ring recorder?',
        'I’ll mark the start with my finger. Listen for a passenger asking to stay.',
        'You listen for the pilot. I’ll bet a passenger explains the delay first.',
        'We heard a passenger give up her seat for a stranded family. She’d waited a whole night.',
        'Sol picked out a passenger offering her seat before the pilot could finish asking.'
      ),
      stop(
        'The seat we kept',
        'Ada brought a thank-you for that passenger. Will you help us file it with the right tape?',
        'I’ll write both dates on the sleeve. She earned them.',
        'I bet my little postcard will catch the next operator’s eye before your green screen does.',
        'We filed both dates together. The next shift left a note promising her the window seat.',
        'The postcard won. Every operator signed the back before we put it beside her reel.'
      )
    ]
  },
  retrofutura: {
    to: 'datacenter-1970s',
    stops: [
      stop(
        'A name on the leader',
        'Ben spotted initials on my backwards reel. Can you help us read them by the green screen?',
        'I’ll hold the clear strip flat. Those scratches feel like letters.',
        'Bet my fingers can read the marks before your screen warms up.',
        'We read the initials together. They belonged to the operator who rescued my first shift.',
        'Ben felt the letters first. I knew the handwriting once he said the name.'
      ),
      stop(
        'A box above the snowline',
        'Will you help Sol and me find the same initials on a manifest at the mountain depot?',
        'I’ll check both ends of the box. Operators turn them round on night shifts.',
        'I’ll try the misfiled boxes first. Bet I find the signature before you do.',
        'We found the signature on a box of spare reels. Each one had a little arrow.',
        'Sol’s long shot paid off. A box under the wrong date held a reel marked with an arrow.'
      ),
      stop(
        'An arrow for midnight',
        'Can you help Ben and me try that arrow on the dispatch reels with the labels turned away?',
        'I’ll cut the shape from stiff card. You should be able to feel which way it points.',
        'My raised arrow against your ink mark. Try both in the dimmest corner.',
        'We could feel the arrow through our gloves. I finally know why she made those marks.',
        'Ben’s raised arrow won easily. I’d managed to smudge mine before the first test.'
      ),
      stop(
        'A lesson for the late shift',
        'Sol brought the marked reel. Will you help us teach a new operator to load the tape unit?',
        'Let me tell her about my first night. She can laugh at the backwards bit.',
        'Bet she can spot my deliberate mistake before you finish explaining the arrow.',
        'We let her try it alone. She felt the mark, turned the reel and grinned.',
        'She caught Sol before he sat down. He handed her the reel and asked for a lesson.'
      )
    ]
  },
  'datacenter-1970s': {
    to: 'cinder-gate',
    stops: [
      stop(
        'A letter in the card tray',
        'Bea found a folded note among the punch cards. Will you help us open it along the old creases?',
        'Wait two ticks. Dad folded his paper birds with a little catch under the wing.',
        'Bet I can make it flap before you get the last crease flat.',
        'We eased the catch open. A message for the Friday shift was tucked inside the wing.',
        'Bea got a flap out of it. A tiny Friday pay slip fell into my hand.'
      ),
      stop(
        'The bird with no stamp',
        'Can you help Ben and me work out which box that paper bird belongs in at the far bank?',
        'I’ll check the number on the fold against the payroll sacks.',
        'I’ll follow the holes in the paper. Bet they beat your sorting dial.',
        'We matched the holes to a sack for the mountain crew. Somebody had paid the postage in advance.',
        'Ben’s holes led straight to the mountain sack. My dial was still ticking.'
      ),
      stop(
        'A receipt in the folds',
        'Will you help Bea and me match the paper bird to a Friday entry at the records depot?',
        'I’ll count the ticks beside each name. Dad used one for every week away.',
        'I bet the oldest slip in that bundle has the same fold. You try the newest.',
        'We matched nine ticks to nine Fridays. A porter had sent his first wages home.',
        'Bea picked the oldest slip. It was the porter’s first payday and his first letter home.'
      ),
      stop(
        'An answer with wings',
        'Ben brought news of the porter. Can you help us fold a reply by the gate lantern?',
        'I’ll press the folds with the edge of a card. Show me how to tuck the wing in.',
        'Let’s see whose bird stands up longest on the plinth.',
        'We folded a bird together. The porter’s grandson heard the wings and came running.',
        'Ben’s bird stood all night. Mine got a lift home in the grandson’s pocket.'
      )
    ]
  },
  'cinder-gate': {
    to: 'old-gate',
    stops: [
      stop(
        'A stone address',
        'Lena says a mark on my sealed letter is a street name. Will you help us read it under the lantern?',
        'I’ll copy it with Gran’s pencil. Keep the seal turned towards the light.',
        'I bet I can name the street from the first three strokes. You take the last three.',
        'We traced a tiny arch with a chipped foot. It marked the old masons’ lane.',
        'Lena got the lane from three strokes. I got a perfectly good picture of a boot.'
      ),
      stop(
        'The chipped foot',
        'Can you help Bea and me match that little arch to the rubbings in the masons’ court?',
        'I’ll line up the left edges. A chip is as good as a missing tooth in a gear.',
        'I’ll count the chips. You trace the curves. First match gets the pencil.',
        'We found a chipped arch on a stonecutter’s rubbing. Her workshop stood at number six.',
        'Bea found number six by the chip. I lent her the pencil to mark it.'
      ),
      stop(
        'Six letters for six',
        'Lena found the house number. Will you help us sort the rest of the bundle at the far bank?',
        'I’ll read out each signature. Someone took real care with these names.',
        'Bet I can find six different hands before you finish sorting by date.',
        'We found six letters, each from an apprentice thanking the same woman.',
        'Lena won. Six apprentices had written to the stonecutter on the same day.'
      ),
      stop(
        'A teacher under the arch',
        'Bea brought the six letters. Will you help us find the teacher’s mark on the broken column?',
        'I’ll tap six times when I find that chipped foot. Listen for me.',
        'Bet I can find the chip by touch before you spot it in the firelight.',
        'We found her mark beneath all six names. For once I got to read the teacher’s name first.',
        'Bea felt it first. The six smaller marks round it made a whole class in stone.'
      )
    ]
  },
  'old-gate': {
    to: 'gaussian-workshop',
    stops: [
      stop(
        'A wing in the stone',
        'Rose knows a chair with this same wing. Can you help us take a rubbing beside the old gate?',
        'I’ll hold the paper sideways. Sometimes a wing looks more like a leaf from here.',
        'One pass of your pencil against one photograph. Which catches more feathers?',
        'We turned the paper sideways. A little leaf appeared between two feathers.',
        'The pencil won by a leaf. My rubbing caught a detail the camera missed.'
      ),
      stop(
        'A shadow under the seat',
        'Will you help Lena and me line the rubbing up with a chair silhouette in the daylight court?',
        'I’ll hold the leaf against the edge. Watch the direction of the grain.',
        'I bet I can find the leaf by touch before the light reaches it.',
        'We lined up the leaves. The chair’s wing faced the other way.',
        'Lena felt the leaf first and laughed. The chair had a left wing to the gate’s right.'
      ),
      stop(
        'A pair on paper',
        'Can you help Rose and me bring the two wings together on the table in the masons’ court?',
        'I’ll turn the chair study over. The light should come through both sheets.',
        'I’ll try leaving a gap. Bet the space between them makes a better picture.',
        'We joined the feathers. A tiny chair appeared where the two leaves met.',
        'Rose won with a gap exactly the width of a chair. The smallest apprentice spotted it.'
      ),
      stop(
        'The maker’s seat',
        'Lena has the paired wings. Will you help us choose an angle for a portrait of the armchair?',
        'I’ll set the drawing beside the leg. Leave room for the maker’s name.',
        'I bet the view from the floor tells you more than the view from the seat.',
        'We framed the two marks together. Mira recognised her family’s first workshop sign.',
        'Lena won from floor level. Mira saw the sign her family used before they had a shop.'
      )
    ]
  },
  'gaussian-workshop': {
    to: 'museum-1970s',
    stops: [
      stop(
        'A chair for thirty',
        'Tom shared one machine among thirty pupils. Will you help us measure a seat for the smallest one?',
        'I’ll take the height. You see how far a small hand can reach from the armrest.',
        'I bet I can find the right reach with a length of string before you finish measuring.',
        'We marked the reach on the tape. The shortest arm would barely reach the first switch.',
        'Tom’s string won. It fell one hand short of the switch in our sketch.'
      ),
      stop(
        'A lesson at arm’s length',
        'Will you help Rose and me try a nearer row of switches on a school kit in the assembly court?',
        'I’ll draw the new row on paper first. Let the pupils move it about.',
        'My paper switches against your chalk marks. Which row will the class choose?',
        'We let the pupils place the row. One girl moved the last switch to the left for her friend.',
        'The paper row won. The pupils carried the last switch round to the other side.'
      ),
      stop(
        'The pupil’s point of view',
        'Can you help Tom and me capture the revised desk from a child’s height in the daylight court?',
        'I’ll sit low. Tell me when I can see the last switch without stretching.',
        'Try the tall view. I bet I can spot something from down here that you’ll miss.',
        'We lowered the camera. A thick rail was hiding the labels, so we drew them above it.',
        'Tom spotted a whole row of hidden labels. He got to write the new ones in his best capitals.'
      ),
      stop(
        'The first turn',
        'Rose has the new labels. Will you help us talk the quietest pupil through a turn at the Altair?',
        'I’ll point to each mark and let her choose the first switch.',
        'I bet she can set the pattern faster than I can draw it.',
        'We waited. She set the switches herself and stayed to teach the next pupil.',
        'She beat Rose by three switches. Then she drew a fresh pattern for the rest of us.'
      )
    ]
  },
  'museum-1970s': {
    to: 'kitchen',
    stops: [
      stop(
        'The lunch program',
        'Nell has twelve dumplings and thirteen neighbours. Can you help us model lunch on the Apple Two?',
        'I’ll count the hungry people. Make that fourteen if I stay.',
        'I bet I can stretch lunch faster with a spoon than you can with a keyboard.',
        'We counted Nell in. The class suggested enough broth to turn twelve dumplings into fourteen bowls.',
        'Nell won with a spoonful of broth. Even the computer got a place at the table.'
      ),
      stop(
        'A market arithmetic lesson',
        'Will you help Tom and me spend our last two coins on soup ingredients at the lantern market?',
        'I’ll ask the class to price the roots. See what the gardener will throw in.',
        'I’ll take one coin. Let’s see who comes back with the heavier bag.',
        'We bought a bundle of roots and Hugo threw in the herb tops. The class kept the receipt.',
        'Tom came back with a cabbage the size of a drum. My little bag of herbs smelled better.'
      ),
      stop(
        'A queue of bowls',
        'Nell brought the soup to school. Will you help us work out a fair serving order in the court?',
        'I’ll hand the ladle to the smallest pupil. Someone tall can hold the pot steady.',
        'Your list against my circle of bowls. Let’s see who gets everyone fed first.',
        'We put the smallest pupil in charge. She gave everyone a little, then went round again.',
        'Nell’s circle won. Nobody had to wait for me to pronounce a single surname.'
      ),
      stop(
        'One bowl to spare',
        'Tom’s class sent us a recipe. Can you help us test it on Maya’s stove for the next late arrival?',
        'I’ll follow the steps exactly. Even the one that says to taste it twice.',
        'I’ll use the printed quantities. Bet you can’t guess the last ladle by eye.',
        'We kept one bowl warm. The night porter came in just as Tom was giving it a third taste.',
        'I won by half a ladle. Tom wrote “allow for tasting” on the recipe and served the porter.'
      )
    ]
  }
}

// The destination partner hosts both finales. A running score gives the pair
// one last chance to make peace or to settle the matter on their own terms.
export const rivalFinales: Record<JourneyId, Stop> = {
  kitchen: stop(
    'The last pear on the tree',
    'Nell and I both claim the last pear. Will you help us decide what to make of it under the mill?',
    'Truce. Halve it and I’ll show you how to fold your own dumpling.',
    'One half each, one hungry picker. Let her judge the better bite.',
    'We folded two crooked dumplings together. Nell gave me the prettier one.',
    'The picker chose Nell’s half. I’ve put my name on next year’s first pear.'
  ),
  'storm-orchard': stop(
    'The slowest race',
    'Oren says I left him behind on the climb. Will you time us on the workshop bike at walking pace?',
    'Put the watch away. Teach me to ride beside you without wobbling.',
    'Slowest steady wheel wins. Even my old mill can turn slower than your pedals.',
    'We spent an hour on balance. Next ride I’m taking the long bend with Oren.',
    'Oren won by half a turn. He wants a slow race on every charity ride now.'
  ),
  workshop: stop(
    'A disputed signature',
    'Lee wants her wheel on the corrected slip. Will you help us decide who signs at the printer?',
    'We both chased that missing mile. Put our marks side by side.',
    'Give us each one line. Whichever tells the whole story gets the signature.',
    'We signed together, then left the largest space for the rider who earned it.',
    'Lee won in seven words. I’ve asked for a rematch on a narrower strip of paper.'
  ),
  'museum-1960s': stop(
    'The stolen downbeat',
    'Ben keeps taking my first beat. Will you count us in for one more run at the drum kit?',
    'I’ll wait for your hand this time. Let the cards follow the drums.',
    'I’ll play the cards off the beat. Let’s see who makes your dad tap his foot first.',
    'We shared the count. Ben took his eyes off the cards and looked straight at me.',
    'Dad tapped for Ben first. I’ve booked him for another round when the lights go down.'
  ),
  'concert-stage': stop(
    'The cut we fought over',
    'Jo and I each want the last shot of the bird. Will you help us rehearse both endings here?',
    'I’ll give up my bow. Let your bird settle on my open hand.',
    'One take each. Whoever gets the longer silence keeps the last shot.',
    'We let the bird land. Jo held out her hand long after I called cut.',
    'Jo held the room for twelve seconds. I want another take with the door closed.'
  ),
  none: stop(
    'A scratch on the handshake',
    'Rose calls the crackle on my record a mistake. Will you listen to both cuts with us at the turntable?',
    'I’ll admit I miss it. Put one little crackle just before our hands meet.',
    'Play mine clean. Let’s count how many callers hear the difference.',
    'We kept one crackle. Rose called it the sound of working up the courage to say hello.',
    'Nine callers picked the clean cut. I’ve challenged Rose to try a street recording next.'
  ),
  'record-shop': stop(
    'The last byte',
    'Liv wants music on our school page and I want a photo. Can you help us test the last bit of disk space?',
    'Let’s share it. One tiny picture and a second of my favourite crackle.',
    'Give us equal space. First file to open on the old laptop wins.',
    'We got both onto the disk. Liv let me record the crackle myself.',
    'Liv’s clip opened first. Next week I’ll try a picture with fewer colours.'
  ),
  'museum-1990s': stop(
    'The keeper’s choice',
    'Sol and I still argue about that crop. Will you hold both prints against the ice lanterns?',
    'I trimmed your route too far. Let me put the windows back along the bottom.',
    'Cover the captions. I bet the keeper picks my single window over the entire lake.',
    'We pieced the route back together. Sol wrote my name where the road begins.',
    'The keeper chose one window. I’ve asked Sol to try finding his way back with it.'
  ),
  'northern-lights': stop(
    'The crooked blue line',
    'Erik says my prism’s crooked. Can you check it with us beside Mum’s sample on the stand?',
    'I’ll level the camera first. Some of that slant might be mine.',
    'One stripe each. Straightest line across the sample wins the print.',
    'We each straightened one leg of the tripod. Erik gave me the print to take home.',
    'Erik won by a hair. Tomorrow I’m borrowing Mum’s best prism for the return match.'
  ),
  'aurora-post': stop(
    'A moon apiece',
    'Bram wants sole credit for our extra moon. Will you help us stage the shot again beside the telescope?',
    'You found the light. I found the angle. I’ll write both names on the glass.',
    'One reflection apiece. Whoever catches the thinner crescent gets top billing.',
    'We signed the glass together. Bram drew a third little moon for the cook.',
    'Bram won by a sliver. My camera’s staying out until the moon comes round again.'
  ),
  observatory: stop(
    'A vote for the owl',
    'Finn wants a photograph where I want pixels. Will you switch between our owls on the Amiga?',
    'Keep your pixels. I’ll lend you my owl’s surprised blink for the last frame.',
    'Give each owl one second. Let’s see which one the children can draw from memory.',
    'We gave the pixel owl a real blink. Finn and I both blinked back.',
    'Every child drew my squares. Finn has demanded another round with the owl facing forwards.'
  ),
  'museum-1980s': stop(
    'An orchard in dispute',
    'Rose says I remember the fork wrong. Will you compare our sketches with the tree by the helm?',
    'I drew it from above. Let’s turn the page and see what you saw from the ground.',
    'Pick a branch. We’ll each draw it blind and see who remembers the forks.',
    'We turned the page together. For the first time Rose could see where I used to sit.',
    'Rose got every fork. I challenged her to draw it again after the next leaf opens.'
  ),
  'star-deck': stop(
    'The keeper’s crooked crop',
    'Tess blames my watering for the leaning cress. Will you check our trays by the lighthouse lamp?',
    'I owe you an apology. My little passengers may just be leaning towards the light.',
    'Turn one tray round. Bet mine stands straight before the watch changes.',
    'We turned the trays together. Tess gave me the title of assistant gardener back.',
    'Her cress straightened first. I’ve put the next tray on a little revolving stand.'
  ),
  tidewatch: stop(
    'A pilot’s second guess',
    'Kit disputes my postcard caption. Can you help us line up the ferry beacon with the old photograph?',
    'I might have mixed up the lamps. Let’s write the caption from both shores.',
    'Hide the port name. I’ll race your console to identify the beacon by its flashes.',
    'We wrote two lines on the card. Kit signed mine and I signed his.',
    'Kit named the beacon in three flashes. I’m saving a harder card for his next crossing.'
  ),
  'star-ferry': stop(
    'The midnight appeal',
    'Ada wants my midnight entry changed. Will you help us replay the delay at the tape bank?',
    'Keep the original time. I’ll add a pilot’s note explaining the passenger’s wait.',
    'I’ll time the pilot’s pause. You watch the shift clock. Nearest to midnight wins.',
    'We kept the time and added her note. Ada let me sign the correction with her.',
    'Ada was one tick closer. She’ll have to defend that record on the night shift.'
  ),
  retrofutura: stop(
    'The blind reel test',
    'Sol keeps score of every reel I turn round. Will you mix up the spare reels for our last test?',
    'I’ll tear up the scorecard. Show me how to feel the arrow through a glove.',
    'Three reels each. First clean stack gets to teach the next shift.',
    'We shared a pair of gloves. Sol stopped counting mistakes and started teaching the trick.',
    'Sol took all three. I’ve set aside a box of left-handed spools for his next lesson.'
  ),
  'datacenter-1970s': stop(
    'A bird on the dial',
    'Ben says my paper bird always tips over. Will you set our two replies on the gate dial?',
    'I pressed your folds too hard. Give me a wing and we’ll balance it together.',
    'One full turn of the dial. Last bird standing carries the porter’s reply.',
    'We eased the crease together. Our bird stood long enough for both of us to sign it.',
    'Mine stayed up for two turns. Ben wants another go when the wind changes.'
  ),
  'cinder-gate': stop(
    'The seventh mark',
    'Bea counts seven pupils and I count six. Will you trace the marks with us beneath the arch?',
    'I counted the teacher twice. Let’s put her name above the six so nobody else does.',
    'You take the pencil. I’ll count by touch. First to find a seventh pupil wins.',
    'We put the teacher’s name first. Bea folded a tiny bird for each of the six pupils.',
    'Bea found a seventh mark, a bird. We’re still arguing whether a bird counts as a pupil.'
  ),
  'old-gate': stop(
    'The left wing wager',
    'Lena insists the chair wing faces left. Can you help us check the carving under the armrest?',
    'I was looking at the rubbing from behind. Let’s draw an arrow on the front together.',
    'One look each, then we draw from memory. Mira can pick the truer wing.',
    'We marked the front together. Lena let me borrow her grandmother’s pencil.',
    'Mira chose Lena’s drawing. I want a second round with the chair turned upside down.'
  ),
  'gaussian-workshop': stop(
    'The thirty-first turn',
    'Rose says I hog the Altair when I teach. Will you time us explaining one switch to a pupil?',
    'We can both step back. Let the pupil show us what she’s figured out.',
    'Fewest words wins. I can teach that switch with a single sketch.',
    'We gave her the floor. She taught the whole lesson while Rose and I took notes.',
    'Rose won without a word. I’ve asked her to teach me to draw before the rematch.'
  ),
  'museum-1970s': stop(
    'A very exact ladle',
    'Tom says I skimped on his soup. Will you help us measure the last pot against Maya’s bowls?',
    'I counted my own helping twice. Let’s share the last bowl and call it even.',
    'I’ll try your ladle against my sums. Closest to fourteen equal shares wins.',
    'We split the last bowl. Tom slipped me the bigger dumpling when he thought I wasn’t looking.',
    'Tom got fourteen dead level. I’ve invited him back for a harder round with noodles.'
  )
}
