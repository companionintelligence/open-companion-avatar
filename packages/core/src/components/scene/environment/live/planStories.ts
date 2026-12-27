import type { JourneyId } from '../environmentTypes'

export type PlanStory = {
  title: string
  proposal: string
  reply: string
  challenge: string
  together: string
  contest: string
}

function plan(
  title: string,
  proposal: string,
  reply: string,
  challenge: string,
  together: string,
  contest: string
): PlanStory {
  return { title, proposal, reply, challenge, together, contest }
}

// The lead asks the partner, the partner asks the local host, then the host asks the lead.
// The person who made the proposal comes back to tell the story of the finished piece.
export const planStories: Record<JourneyId, [PlanStory, PlanStory, PlanStory]> = {
  kitchen: [
    plan(
      'Copper pan rack',
      'Can we hang Dad’s copper pans where the porter can reach his favourite one?',
      'The dented one? I’ll put the hook low enough for him to lift it one-handed.',
      'I say he’ll pick the little one. Loser scrubs the lot after Sunday soup.',
      'We hung the pans low. He took down the dented one and told us how Dad dropped it.',
      'Our rack’s up. He reached for the little pan and handed me a scrubbing brush.'
    ),
    plan(
      'Soup bowl shelf',
      'Could we put a shelf up for the bowls people leave here after supper?',
      'I’ve got a piece of the old allotment gate. It’ll hold a whole street’s worth.',
      'Let’s each pack half the shelf. I bet I can fit one more serving on mine.',
      'We put the shelf up together. Three families recognised a missing bowl.',
      'I won the shelf bet by one tiny bowl. The baker’s baby ate from it tonight.'
    ),
    plan(
      'Hanging herb rack',
      'Can you help me hang the flower seller’s herbs above the market bench?',
      'I’ll tie them by the stems so she can pinch a leaf off as she passes.',
      'Give me half the herbs. Whoever dries the sweetest mint gets the first cup.',
      'We hung the herbs together. She found us by following the smell of mint.',
      'We hung two racks. She brewed a pot from each and quietly filled her flask from mine.'
    )
  ],
  workshop: [
    plan(
      'Racing wheel display',
      'Can we put the old racing wheel up so beginners can see how a spoke sits?',
      'I’ll bring the photo of the rider who finished on it. Look at that grin.',
      'I bet I can spot the bent spoke on the wall before you can hear it on the stand.',
      'We mounted the wheel. The rider came in for air and stayed to teach a class.',
      'The wheel’s up. I heard the click first but I still owe a rematch in a noisy room.'
    ),
    plan(
      'Workshop tool rail',
      'Could you help me set out a tool rail that a rider can use with one hand?',
      'Let’s leave space between the handles. My winter gloves are a good test.',
      'Gloves on. Let’s see who can get a ring spanner off the rail first.',
      'We spaced out the hooks. A rider with an arm in plaster fixed her own puncture.',
      'My glove caught on the rail. I moved three hooks and demanded another race.'
    ),
    plan(
      'Finish clock',
      'Can we give the last rider a clock at the depot that stays up till everyone’s in?',
      'I’ll fit it where the two at the back can see it side by side.',
      'I’ll set a second clock. Closest guess for the last arrival wins the spare bun.',
      'We left our clock up. The last rider made a speech about her first ten miles.',
      'We put up both clocks. Neither of us guessed the last two would finish holding hands.'
    )
  ],
  observatory: [
    plan(
      'Brass star chart',
      'Could we lay out the stars in brass so the neighbours can find them by touch?',
      'I’ll bring the long exposure. You can follow the trails with a finger.',
      'I’ll bet you a clear night at the lens that my little niece finds the Bear faster than you.',
      'We set out the brass chart. A neighbour traced the stars she used to see from her cot.',
      'I lost my night at the lens. The little astronomer found the Bear on our chart in seconds.'
    ),
    plan(
      'Owl nesting box',
      'Will you help me make a quiet box for the owl away from the crowd at the telescope?',
      'One entrance in the shade. I can check it from the darkroom without disturbing her.',
      'You say she’ll move in tonight. I say she’ll spend a week inspecting the roof first.',
      'We fitted the box. A small face peeped out just as we packed away the cameras.',
      'The owl likes the roof of the new box. I owe someone a week of washing prints.'
    ),
    plan(
      'Lakeside star wheel',
      'Can we set a star wheel above the lake bench so I can match the sky to its reflection?',
      'I’ll take the sky half. You know the lake better than I do.',
      'Build yours for the water and I’ll build mine for the sky. First to find the planet wins.',
      'Our wheel lined up at dusk. The boatman’s daughter found the same star twice.',
      'Both wheels are in. A ripple cost me the race by half a turn.'
    )
  ],
  'record-shop': [
    plan(
      'Vinyl listening display',
      'Will you help me put Mum’s Thursday records out where a stranger might pick one?',
      'I’ll put a rainy-night favourite beside her sunniest sleeve. See who takes both.',
      'I get one sleeve, you get one. First request on air settles who knows this street.',
      'We laid out the records. Two of Mum’s old friends turned up on Thursday with biscuits.',
      'Our records are out. The night bus asked for mine before the show even started.'
    ),
    plan(
      'Headphone rack',
      'Can we get these headphones onto a rack before another guest trips on a cord?',
      'I’ll sort the leads. Leave the lowest hook for our young announcer.',
      'Time me hanging up after a show. I reckon I can beat your tidy record by ten seconds.',
      'We fitted the rack. Our youngest guest hung up his own pair after his first sign-off.',
      'The rack’s in. I won by a second and spent a minute untangling my sleeve.'
    ),
    plan(
      'Harbour broadcast horn',
      'Could we put a horn over the yard bench so the returning crews can hear their names?',
      'I’ll try the roll call from the far end of the quay. Mum used to listen from there.',
      'Let’s aim a horn each. First one to get a wave from the ferry wins.',
      'We aimed the horn down the quay. The last crew answered us in chorus.',
      'We fitted two horns. The ferry cook waved a ladle at mine.'
    )
  ],
  retrofutura: [
    plan(
      'Night shift tape archive',
      'Could we save a reel from each night operator and keep them together?',
      'I’ll start with the one you helped me thread on my first shift.',
      'Let’s each pick a reel for the first lesson. The trainees can decide who tells it better.',
      'We shelved the tapes together. Our first trainee wanted to meet the woman on the late shift.',
      'The archive’s open. I lost the vote to a reel with a splendid tangle in it.'
    ),
    plan(
      'Shift clock',
      'Can we put up a clock so I stop handing the room over three minutes early?',
      'I’ll set it by the dispatch bell. Those three minutes are the best part of my tea break.',
      'I’ll call the hour without looking. If I’m closer than you, I get the window seat.',
      'We hung the clock and used the extra minutes for a proper introduction to the next crew.',
      'The clock’s up. I missed the hour by a breath and lost the window seat.'
    ),
    plan(
      'Dispatch clock',
      'Can we give the annex its own clock for the last Blue Finch call?',
      'Let’s set it together when the relief crew picks up the line.',
      'Two clocks, one call. Let’s see whose second hand meets the first chirp.',
      'We set the annex clock to the first call from the new Blue Finch.',
      'Both clocks are running. Mine caught the chirp, but the other one caught the answer.'
    )
  ],
  'old-gate': [
    plan(
      'Mason’s compass',
      'Can we set a mason’s compass by the gate so my class can try the curve of the arch?',
      'I’ll trace the first arc. Gran taught me to steady the point with my thumb.',
      'You draw it from a book. I’ll use Gran’s trick. Let’s see whose arch meets in the middle.',
      'We set the compass out. A pupil traced the arch and found the mason’s starting mark.',
      'The compass is in place. My two halves missed by a thumb. Gran would have laughed.'
    ),
    plan(
      'Dedication bell',
      'Will you help me hang a bell for every apprentice whose name we read out?',
      'I’ll check the stone for cracks first. Let’s give the unnamed ones a turn too.',
      'I can tell which apprentice is pulling the bell with my eyes shut. Can you?',
      'We hung the bell. Someone rang it once more for the girl who carried the water.',
      'The bell’s up. I recognised three apprentices by their timing and still lost.'
    ),
    plan(
      'Carved wing crest',
      'Could we carve a wing for the court from the feather marks on that old stone?',
      'I’ll ask the pupils to trace the feathers. There’s a whole bird in those scratches.',
      'We’ll each carve a wing. Let the youngest pupil tell us which one could fly.',
      'We carved the wing together. An old mason recognised his sister’s way of cutting feathers.',
      'Both wings are up in the court. The class chose mine for flight and the other for landing.'
    )
  ],
  'northern-lights': [
    plan(
      'Trail lanterns',
      'Can we light the trail with lanterns for the keeper’s last walk home?',
      'I’ll space them like the lit windows on my first winter round.',
      'I bet I can light a trail you’ll recognise in a photograph with your eyes half shut.',
      'We set out the lanterns. The keeper named a family for each pool of light.',
      'I recognised the lantern pattern in a blurred print. I owe the post runner a hot drink.'
    ),
    plan(
      'Snow gauge',
      'Could we put up a snow gauge before the next bag of winter letters goes out?',
      'I’ll keep the morning readings in the hut. You can tell me what fell on the way back.',
      'Make a guess before you read the gauge. Closest to the mark gets the warm socks.',
      'We set the gauge together. The first drift reached the height of my old postbag.',
      'I guessed a bootful. Our new gauge says I’ve lost a pair of socks by two fingers.'
    ),
    plan(
      'Cabin lantern',
      'Will you help me hang a cabin lantern for the child who leaves before dawn?',
      'I’ll photograph the glow from outside so the other children can see what she made.',
      'One light each. Let her choose the one she can find through a frosted window.',
      'Our lantern was lit before dawn. She waited outside to wave at her own shadow.',
      'We hung both lanterns. She chose the one that turned the frost into a forest.'
    )
  ],
  'star-deck': [
    plan(
      'Deck solar clock',
      'Can we make a solar clock so the children know when the tree gets its turn in the sun?',
      'I’ll mark the hour its first leaf uncurls. It’s usually awake before I am.',
      'I’ll back my sapling against your clock. First one to notice sunrise wins.',
      'We set the solar clock together. The children now call the first bright hour breakfast for trees.',
      'The clock’s installed. That sapling leaned into the light before the shadow moved.'
    ),
    plan(
      'Seedling nursery',
      'Can we give the little cuttings their own nursery on deck?',
      'I’ll keep a root diary for the smallest. It nearly disappeared behind the big one.',
      'Pick a cutting. I’ll back the smallest in a race to put out a second leaf.',
      'We opened the nursery. A child has been reading the root diary to the seedlings at bedtime.',
      'Our nursery has two new leaves. I had to concede when I saw the dates in that diary.'
    ),
    plan(
      'Vertical seed garden',
      'Can we grow a garden in tiers so the younger crew can tend the bottom row?',
      'I’ll start the bottom trays with peas. They’re big enough for little hands.',
      'I’ll plant one column, you plant the other. First shoots get to name the next moon.',
      'We built the garden in tiers. Three small hands went up for watering duty.',
      'Both columns are sprouting. I won by a day and named a moon after a pea.'
    )
  ],
  'concert-stage': [
    plan(
      'Balcony spotlight rig',
      'Can we rig a row of spots so your dad can see the count from his seat?',
      'I’ll use the four beats he taught us. He still counts with his left hand.',
      'Let’s each cue the balcony. Whoever gets Dad to tap on the first beat calls the show.',
      'We set the spots together. My old teacher gave the count straight back from the balcony.',
      'We tried both cues on the new rig. I lost the first beat to my own teacher’s daughter.'
    ),
    plan(
      'Cymbal stand',
      'Can we put a cymbal on a stand where Dad can see its edge move?',
      'I’ll check the angle from his seat. A little tilt could catch the light.',
      'You try a light cue and I’ll try the cymbal. We’ll see which one the crew catches first.',
      'We tilted the cymbal on its new stand. Dad saw it move and brought the whole balcony in.',
      'The stand’s up. Wardrobe caught the cymbal before my light. I want another go after dark.'
    ),
    plan(
      'Backstage cue light',
      'Could we put a cue light by the riverside bench for the wardrobe crew?',
      'I’ll wire in a long pause for the last button on that impossible coat.',
      'Give me one lamp for sound and you take wardrobe. First crew ready picks the interval snacks.',
      'We put up the cue light. The dresser asked for time and got every button through.',
      'We fitted a lamp each. Sound won while I was still doing up a sleeve.'
    )
  ],
  'datacenter-1970s': [
    plan(
      'Payroll signal tower',
      'Can we add a signal tower so visitors can see when a payroll run stalls?',
      'I’ll bring Dad’s bent card. That little crease ought to stop the whole procession.',
      'I’ll race your lights. I can hear a bad feed before a single lamp comes on.',
      'We fitted the tower. A child spotted the stalled payment and followed it all the way back.',
      'The tower works. I lost the race to a pair of ears and a very faint click.'
    ),
    plan(
      'Tape reel library',
      'Can we start a reel library for the repair jobs that never made the branch books?',
      'I’ll match each reel to a clerk’s note. Some of us kept the rough copies.',
      'I’ll take the books, you take the reels. First to find your dad’s missing hour wins.',
      'We built the library. A note tucked behind a reel gave Dad’s apprentice the credit at last.',
      'Our library’s open. The books beat the reels by a minute and proved Dad worked the extra hour.'
    ),
    plan(
      'Depot data reels',
      'Can we mount a sample reel at the depot to show where a correction goes?',
      'I’ll slow the demonstration down. Tell me when the folded entry comes round.',
      'Let’s mount two and race to spot the change. No peeking at the paper copy.',
      'We mounted the reel together. The new clerk found her first correction without opening a ledger.',
      'We put up two reels. I spotted the change first and offered my rival reading glasses.'
    )
  ],
  'museum-1960s': [
    plan(
      'Punched card exhibit',
      'Could we put the night operator’s cards out where visitors can feel the worn corners?',
      'I’ll bring a fresh card for comparison. Close your eyes and try the edge.',
      'I bet I can pick the oldest card by touch faster than you can read the dates.',
      'We opened the card exhibit. A former operator found her own little notch by touch.',
      'Our cards are on display. I was still reading the year when the oldest card came out.'
    ),
    plan(
      'Payroll clock',
      'Can we put up the payroll clock where people can see how long a missed punch took to fix?',
      'I’ll reconstruct the clerk’s afternoon. We can use my hours and leave her wages private.',
      'I bet I can balance a whole shift on paper before you get that minute hand to move.',
      'We set the clock to the lost afternoon. The clerk’s daughter stayed to see the last minute.',
      'The clock runs beautifully now. I lost the bet to a stub of pencil and a very fast clerk.'
    ),
    plan(
      'River archive ledger display',
      'Will you help me display a ledger page without showing anyone’s pay?',
      'I’ll find the training book. We used to pay ourselves in imaginary biscuits.',
      'Let’s each show a sample page. See whose handwriting fools the retired clerks.',
      'We put the training ledger on display. A retired clerk spotted her first ever entry.',
      'We mounted both pages. Mine fooled the clerks until they saw the perfect arithmetic.'
    )
  ],
  'museum-1970s': [
    plan(
      'Classroom switchboard',
      'Can we make a switchboard that lets the whole class set one number together?',
      'Give the pupil at the back the switch worth the most. He’s been waiting all week.',
      'I’ll let the children set a number for each of us. First to read it gets the chalk.',
      'We fitted the board. The quiet boy at the back switched the whole room from one to nine.',
      'The new board says thirty-two. I said twenty-three out loud and had to hand over the chalk.'
    ),
    plan(
      'Computer club cassette display',
      'Could we show the cassettes the computer club made for pupils on the late bus?',
      'I’ve kept my first one. You can hear a dozen children helping me sound out a word.',
      'I’ll bring a bus recording if you bring a lesson. Let’s see which tape the pupils ask for.',
      'We set out the cassettes. An old pupil recognised her own voice helping the driver.',
      'The tapes are on display. My finest lesson lost to a recording of a bus in reverse.'
    ),
    plan(
      'Schoolyard bell',
      'Can we put a bell in the court so the last bus riders know when club starts?',
      'I’ll get the operators to listen for it too. Someone ought to meet the late arrivals.',
      'Give us a bell each. I bet I can get the club to answer mine in binary.',
      'We mounted the bell. The club came out to meet the bus before I could ring it twice.',
      'We put up two bells. I got a cheer but the other bell got a very clever answer in pairs.'
    )
  ],
  'museum-1980s': [
    plan(
      'Pixel mosaic',
      'Could we rebuild that missing frame from the twins’ film as a mosaic?',
      'Let’s fit their two halves of a heart together. Each twin drew a different side.',
      'I bet I can make a rocket with fewer squares than you. The twins can judge.',
      'We finished the mosaic. Neither twin will admit how well their two halves match.',
      'We put the winning rocket on the wall. Mine lost by one square. I still say it needed a window.'
    ),
    plan(
      'Synthesizer keys',
      'Can we put out some keys so visitors can play a sound for each colour?',
      'I’ll ask my sister which note goes with the gold she used on cinema signs.',
      'I can make a better thunderstorm on three keys than you can on the whole row.',
      'We fitted the keys. A girl played the purple windows and the whole class joined in.',
      'The keys are in place. Three notes beat my storm when the children ducked under the table.'
    ),
    plan(
      'Cinema film reel',
      'Can we mount a film reel at the cinema to show where my sister’s title went missing?',
      'I’ll lend you a viewer. We can count backwards from her last painted letter.',
      'Let’s put a reel each on the bench and race to find the lost frame.',
      'We mounted the reel. My sister recognised her own thumbprint on the edge of the title.',
      'Both reels are up. I found the join first. My rival found the missing name.'
    )
  ],
  'museum-1990s': [
    plan(
      'School network map',
      'Can we draw a map of all the stops that first class photo made on its way inland?',
      'I’ll add the school office. I had to ask them three times to hang up.',
      'I bet I can trace the route on the map faster than you can do the modem noises.',
      'We hung the map. Two classes at opposite ends have started exchanging school photos again.',
      'The map’s up. I got through the last squeal before my opponent reached the coast.'
    ),
    plan(
      'Floppy disk display',
      'Can we show the disks the class used to save its letters when the line went down?',
      'I’ve still got the disk with the tortoise’s address on it. That one belongs in front.',
      'Pick one disk to save the class mascot. I bet mine has a better picture than yours.',
      'We put the disks on display. The tortoise’s pen friend recognised the handwriting on one.',
      'The display’s ready. I picked a perfect portrait and lost to a tortoise wearing a tiny hat.'
    ),
    plan(
      'Coastal satellite dish',
      'Could we mount a dish by the relay bench so the science club can practise aiming it?',
      'I’ll bring the school globe. They can work out why the dish points past the boats.',
      'Set a second dish for the night shift. I bet we find the signal before your club.',
      'We mounted the dish together. The children took turns explaining the angle to the fishermen.',
      'Both dishes are up. My science club found the signal while the night shift was still pouring tea.'
    )
  ],
  'gaussian-workshop': [
    plan(
      'Chair turning tools',
      'Could we display the turning tools that left those rings on the chair legs?',
      'I’ll take a print of the grooves. You can line each one up with its tool.',
      'I can match the tools to the legs by shadow alone. You can have the whole scan.',
      'We set the tools out. A visitor matched a very narrow groove to her grandfather’s gouge.',
      'The tools are up. I enlarged the scan six times and still lost to a shadow.'
    ),
    plan(
      'Carved rosette',
      'Will you help me carve a rosette from the curve of Gran’s fern?',
      'I’ll leave the veins a little uneven. My father always said that’s how you recognise a leaf.',
      'I’ll carve half from memory if you copy the print. Let’s see which side the family prefers.',
      'We finished the rosette. At four o’clock the real fern lends it another layer of leaves.',
      'The rosette’s finished. Gran’s family picked the wonky half I’d spent an hour trying to correct.'
    ),
    plan(
      'Chair silhouette',
      'Could we put a silhouette of the old chair in the court to catch its shadow at noon?',
      'I’ll take the measurements. I’m keeping that little lean on the left.',
      'Make one by eye and I’ll make one to scale. We’ll let the noon shadow judge.',
      'We stood the silhouette in the sun. Even its shadow has that familiar lean.',
      'Our two silhouettes are in place. My eye beat the ruler by the width of a shaving.'
    )
  ],
  none: [
    plan(
      'Rehearsal stage lights',
      'Can we hang lights for the silent scene so people can read the wave at the back?',
      'Give me a second angle. I want the shadow to say goodbye before the hand does.',
      'Light your half and I’ll light mine. Let’s see who gets a wave back first.',
      'We set the lights together. The shadows waved first and the back row answered.',
      'The lights are up. My hand got a laugh and the other hand got a standing wave.'
    ),
    plan(
      'Opening clapperboard',
      'Could we make a clapperboard we can see from the floor for our seated dancer?',
      'I’ll give it a broad stripe. A flick of the wrist ought to be enough to call the start.',
      'I can start the scene with one finger. Let’s see whether the cast follows me or your board.',
      'We made the board. Our dancer called the first take without leaving her chair.',
      'We finished the board. The cast watched it so closely they missed the famous one-finger cue.'
    ),
    plan(
      'Striped end board',
      'Can we give the woodland show an end board so my double gets time to take a bow?',
      'I’ll hold it down until both pairs of feet are back on the ground.',
      'Hold up your ending and I’ll hold up mine. Whoever gets the longer laugh takes the last bow.',
      'We put up the end board. My double bowed so low the audience thought he’d fallen again.',
      'We made two end boards. Showing both at once got the longest laugh of the evening.'
    )
  ],
  'cinder-gate': [
    plan(
      'Mail sorting rack',
      'Can we add a rack for the letters that remember a door but have forgotten the street?',
      'I’ll sort the folds. Dad’s birds always had one wing tucked in tighter.',
      'I bet I can sort by fold faster than you can read the postmarks.',
      'We put the rack up. Two letters with different addresses folded into the same front door.',
      'Our rack’s ready. I had three envelopes left when the last paper bird found its place.'
    ),
    plan(
      'Postal bell',
      'Could we hang a bell to let the yard know when a letter finds its family?',
      'I’ll listen from the far bank. Give the ones that took years an extra ring.',
      'Let’s see which rings farther, your clockmaker’s tap or my postmaster’s pull.',
      'We hung the bell. I heard someone answer the extra ring from across the lake.',
      'The bell’s up. My light tap crossed the water. That mighty pull woke the whole village.'
    ),
    plan(
      'Far bank letter box',
      'Can we put up a letter box in the yard for people who want to write back?',
      'I’ll do the last collection myself. I’ve waited twenty years for one reply.',
      'Let’s put up a box each. I wager the first reply will be addressed to a house that’s gone.',
      'We put up the box. The first envelope was addressed to the person who kept trying.',
      'The two boxes filled overnight. I lost the wager to a letter addressed to the lake itself.'
    )
  ],
  tidewatch: [
    plan(
      'Rescue buoy stand',
      'Could we give the practice buoy its own stand for the new lookout’s lessons?',
      'I’ll leave space for the line. Nell can show us how she coils it on a small boat.',
      'I can have the buoy off that stand before you finish your count. Time me.',
      'We set the buoy on its stand. The young lookout stayed behind to teach the next watch.',
      'The stand is in. I barely got to two before the practice buoy landed at my feet.'
    ),
    plan(
      'Harbour signal flags',
      'Can we hang the flags where Nell can see a welcome from the borrowed boat?',
      'I’ll check the view from the tug. She always looks up just beyond Old Boot.',
      'Let’s each pick a flag for the welcome. I know which one your sister will answer.',
      'We hung the flags together. Nell recognised the welcome and answered with her orange scarf.',
      'Our flags went up side by side. My sister saluted the tug first. I’m asking for a rematch.'
    ),
    plan(
      'Breakwater life ring',
      'Can we mount a life ring at the breakwater bench for the crew’s Sunday practice?',
      'I’ll bring the lookout along. She’s been asking to take a turn with the crew.',
      'Set out a ring each. The tug crew against the pilots, best of three.',
      'We mounted the ring. On Sunday the lookout got her first invitation aboard the tug.',
      'Both rings are in place. My crew won two throws and the pilots won breakfast.'
    )
  ],
  'aurora-post': [
    plan(
      'Glacier weather station',
      'Can we put up a weather station to compare the blue ice readings with the wind?',
      'I’ll copy Mum’s way of taking notes. One line for the weather and one for the colour.',
      'I bet Mum’s spoon can tell me which way the wind’s blowing before your instruments do.',
      'We set up the station. The first calm hour gave us the same blue as the old survey.',
      'The weather station’s up. A spoon on a string caught the first gust before my gauge did.'
    ),
    plan(
      'Survey guide lantern',
      'Could we hang a lantern for the cook coming back from the survey table?',
      'I’ll check the sightline from the listening post. The cook always takes the long way back.',
      'You guide the cook by lantern and I’ll tap the old rhythm. Let’s see who gets thanked first.',
      'We hung the lantern. The cook spotted it from the long path and brought us both hot soup.',
      'Our lantern was lit in time. The cook thanked the drummer first and gave me the bigger bowl.'
    ),
    plan(
      'Survey prism mount',
      'Can we fix the prism on a mount at camp so I can keep time while you read the light?',
      'I’ll find the angle that splits the light across the old survey marks.',
      'Let’s each try a mount. First one to land all three beams on the marks wins.',
      'We fitted the prism together. The three beams met the old marks on my fourth tap.',
      'Both mounts are up. I lost by a hair and learned a better way to turn the glass.'
    )
  ],
  'storm-orchard': [
    plan(
      'Harvest basket',
      'Can we set out a special basket for the pears Gran used to pick for supper?',
      'I’ll make sure the handle sits flat. She always carries the basket against her hip.',
      'You pick by colour, I’ll pick by scent. Gran can judge the best pear over supper.',
      'We filled the basket for Gran. She sent it back with a slice of tart for each of us.',
      'The basket’s in place. Gran picked my golden pear and gave me the honour of washing up.'
    ),
    plan(
      'Mill wind vane',
      'Can we put up a vane so I know which way to turn Gran’s lantern before the wind arrives?',
      'I’ll watch from the press. The first windfalls always land on the same side of the hill.',
      'My pears can tell you more than a vane. Let’s see who calls the first change.',
      'We fitted the vane. I turned the lantern just in time for Gran to see the light from home.',
      'The vane’s up. I lost the first round to a pear rolling the wrong way up the hill.'
    ),
    plan(
      'Press yard wind rotor',
      'Could we set a little rotor over the press bench to catch the breeze off the last tree?',
      'I’ll watch for it turning from Gran’s window. She misses the noise of pressing day.',
      'I’ll make one for the orchard wind. You make one for the hill. First to turn gets a bottle.',
      'We set the rotor above the bench. Gran sent word she could see it turning all afternoon.',
      'Both rotors are spinning. The orchard breeze won and my best bottle’s gone back up the hill.'
    )
  ],
  'star-ferry': [
    plan(
      'Docking lights',
      'Can we set out docking lights the cook can recognise from his little window?',
      'I’ll space them like the portholes on his first ferry. He still sends me pictures of it.',
      'Try your neat little line of lights against my crooked one. I know what home looks like to him.',
      'We fitted the lights. The cook recognised his old ferry before he could read the dock number.',
      'Our lights are up. The cook chose the crooked line. Apparently the old ferry had a dent.'
    ),
    plan(
      'Ferry departure clock',
      'Can we put up a departure clock so the dockhand has time to finish that postcard?',
      'I’ll give him the last four beats before I call the crew aboard.',
      'I’ll race the minute hand. I can get the crew seated before you’ve signed the card.',
      'We hung the clock. The dockhand got his card aboard with two whole beats to spare.',
      'The new clock settled it. I was still picking a stamp when the last passenger sat down.'
    ),
    plan(
      'Transfer docking ring',
      'Will you help me mount a docking ring at the transfer bench for the trainee’s first run?',
      'I’ll mark the approach from the cook’s window. He’s drawn it on half my charts.',
      'One ring each. Let’s see whether a pilot’s rhythm or a map gets a steadier approach.',
      'We mounted the ring together. The trainee took a slow breath and lined it up on the first try.',
      'Both rings are ready. My four-count won the first run. The map won the return trip.'
    )
  ]
}

export const traditions: Record<JourneyId, [string, string, string]> = {
  kitchen: [
    'Shall we let the night porter give a Sunday soup lesson with Dad’s copper pans?',
    'Can we invite everyone with a bowl on the shelf to bring a new neighbour to supper?',
    'Could we make the flower seller a pot of tea from the mint on the market rack?'
  ],
  workshop: [
    'Can we teach the next rider to hear a loose spoke on the racing wheel?',
    'Shall we use the tools on the rail to run a puncture clinic before the charity ride?',
    'Can we stay by the finish clock and welcome the last two riders home?'
  ],
  observatory: [
    'Could we show the street how to find a planet using the brass chart and a fingertip?',
    'Shall we take turns counting quiet departures from the owl box tonight?',
    'Can we invite the boatman’s daughter to try the star wheel on a night without ripples?'
  ],
  'record-shop': [
    'Could we let a new listener pick Thursday’s record from Mum’s display?',
    'Can we fill every pair on the rack with the same live harbour broadcast?',
    'Shall we give the youngest deckhand a go at calling his crew over the yard horn?'
  ],
  retrofutura: [
    'Shall we let the cleaners choose a tape from the archive for their break tonight?',
    'Could we give a trainee five minutes on the shift clock to change a reel?',
    'Can we use the annex clock to time a surprise call for the old Blue Finch?'
  ],
  'old-gate': [
    'Shall we see how many different arches my pupils can draw with the mason’s compass?',
    'Could we ring the bell each time an apprentice adds a letter to Gran’s alphabet?',
    'Can we invite the old masons to tell us which bird our carved wing belongs to?'
  ],
  'northern-lights': [
    'Shall we photograph the trail lanterns through the keeper’s frosted window?',
    'Could we read the gauge at the same hour on every post run this week?',
    'Can we let the youngest traveller light the cabin lantern for tomorrow’s first departure?'
  ],
  'star-deck': [
    'Can we give the children a turn at calling breakfast by the solar clock?',
    'Could we hold a naming day in the nursery for the first sapling with stripes?',
    'Can we give a new passenger the bottom row of the seed garden to look after?'
  ],
  'concert-stage': [
    'Could we let the balcony call the first beat with our new spots?',
    'Can we ask Dad to cue the encore the moment the cymbal tilts on its stand?',
    'Shall we rehearse a silent costume change by the riverside cue light?'
  ],
  'datacenter-1970s': [
    'Could we slow the signal tower down and let a family trace one payment together?',
    'Can we invite Dad’s apprentice to pick a reel from the library for the next tour?',
    'Shall we ask the new clerk to show a correction on the depot reels without my help?'
  ],
  'museum-1960s': [
    'Can we invite a night operator to teach the card exhibit by touch?',
    'Could we give visitors one turn of the payroll clock to put a lost hour back?',
    'Can we borrow a clerk’s mirror and practise reading the ledger display backwards?'
  ],
  'museum-1970s': [
    'Could we leave a birthday number on the switchboard for tomorrow’s class?',
    'Shall we let the late bus riders pick a cassette for the first club meeting?',
    'Can we teach the club to answer the school bell in binary on Fridays?'
  ],
  'museum-1980s': [
    'Can we let the twins hide a different joke in the pixel mosaic each week?',
    'Could we play the colours of the twins’ film on the keys at the next opening?',
    'Shall we invite the new sign painter to find my sister’s lettering on the cinema reel?'
  ],
  'museum-1990s': [
    'Could we trace the route of a different class letter on the network map every Monday?',
    'Shall we invite the tortoise’s pen friend to choose a disk from the display?',
    'Can we give the school secretary a turn at pointing the relay dish at the sky?'
  ],
  'gaussian-workshop': [
    'Could we match the turning tools on display to the grooves in another family chair?',
    'Shall we photograph the fern crossing the carved rosette at four every Friday?',
    'Can we measure the chair silhouette’s shadow each month and make a calendar?'
  ],
  none: [
    'Can we try telling a whole story with just our hands and the stage lights?',
    'Could our seated dancer use the clapperboard to call the first take today?',
    'Shall we hold the end board back until every double has had a bow?'
  ],
  'cinder-gate': [
    'Could we pick a letter from the rack and walk its old street together each evening?',
    'Shall we ring the postal bell for the next paper bird that gets a reply?',
    'Can we make a Sunday collection at the yard letter box for anyone who’s still waiting?'
  ],
  tidewatch: [
    'Can we take the practice buoy off the stand and give the lookout a lesson at low tide?',
    'Could we let Nell choose the welcome flags for the next boat in?',
    'Shall we give the new tug crew a Sunday turn with the breakwater life ring?'
  ],
  'aurora-post': [
    'Could we start a blue ice diary with a reading from the weather station at every dawn?',
    'Can we put the guide lantern on for the cook’s evening walk?',
    'Shall we turn the mounted prism a fraction at each tap until we get the old survey colours?'
  ],
  'storm-orchard': [
    'Could we fill the harvest basket with one pear from each of Gran’s favourite trees?',
    'Can we teach the neighbours to turn the lantern by the wind vane?',
    'Shall we call everyone to the press for a tasting when the rotor starts spinning?'
  ],
  'star-ferry': [
    'Can we invite the cook to tell his first ferry story by the docking lights?',
    'Shall we set aside five minutes on the departure clock for letters home?',
    'Could we offer a quiet practice run at the docking ring for every new pilot?'
  ]
}
