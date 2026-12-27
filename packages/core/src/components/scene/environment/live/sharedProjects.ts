import type { JourneyId } from '../environmentTypes'

export type FollowUp = {
  goal: string
  request: string
  label: string
  answer: string
  later: string
  together: string
}

function project(
  goal: string,
  request: string,
  label: string,
  answer: string,
  later: string,
  together: string
): FollowUp {
  return { goal, request, label, answer, later, together }
}

// In the same order as lifeStories. Either first outing can lead to this invitation.
export const sharedProjects: Record<JourneyId, [FollowUp, FollowUp, FollowUp]> = {
  'old-gate': [
    project(
      'Find a wheelchair route up the cart road',
      'One pupil’s chair won’t take those steps. Can you trace the gentler bend above the rings?',
      'Trace the gentler bend',
      'That bend passes the old horse trough. There’s room to turn a cart there.',
      'I took the long bend with my pupil. He beat me to the trough and got to ring the school bell.',
      'We let him lead the walk. His classmates voted to take the long bend every spring.'
    ),
    project(
      'Make room in Gran’s alphabet for a new hand',
      'My apprentice cuts left-handed. Would you try Gran’s hook from the other end?',
      'Reverse the pencil stroke',
      'Look at that tail. The pencil lifts clean away from the stone.',
      'I showed the apprentice our stroke. She signed her first stone this morning.',
      'We put both hooks in the lesson book. She drew the left one twice as big as mine.'
    ),
    project(
      'Decide where the mason’s fox belongs',
      'The mason wants her fox at child height. Will you check the view from down here?',
      'Check the low carving',
      'I can see the tail from here. A little further left and there’s the nose.',
      'I held the rubbing low at the gate. A boy touched noses with the fox.',
      'We gave the mason a low strip of wall. Her grandchildren have drawn a den round it.'
    )
  ],
  'northern-lights': [
    project(
      'Include a camera-shy courier in the route portrait',
      'One courier hates posing. Could we frame the lake so only her lantern shows?',
      'Frame the moving lantern',
      'I’d know that double swing anywhere. She carries the heavy bag on her left.',
      'I let her choose the print. She picked the one where her light skips all the way across the ice.',
      'We made the couriers a strip of lantern portraits. She could name the whole shift by their stride.'
    ),
    project(
      'Reach the keeper behind the frosted window',
      'The keeper missed my last hello. Can you watch for a glow above that frosted pane?',
      'Watch the upper pane',
      'I see the light on the ceiling. Try holding it there for a count of two.',
      'I got a reply on my first round. The keeper saw our glow from his chair by the stove.',
      'We tried the high glow from every stop. The keeper drew a little star by the best one.'
    ),
    project(
      'Let a young traveller design the dawn light',
      'A child drew a mitten for the next lantern. Can you check if the thumb casts a shadow?',
      'Test the mitten silhouette',
      'I see a fist. Leave a sliver of light where the thumb joins the palm.',
      'I sent her a picture of our lantern. She sent back a left mitten to keep it company.',
      'We hung her design by the bunks. At dawn every departing child held up a hand to match it.'
    )
  ],
  'star-deck': [
    project(
      'Give both rows a turn at naming a moon',
      'The front row calls every moon first. Can you find one that only the back row sees?',
      'Scan the rear sightline',
      'There’s a pale one just clear of the helm. I lose it when I lean forward.',
      'I kept that moon a secret till the back row arrived. They named it Peek.',
      'We paired the rows for a moon hunt. Each pair needed two different views to finish the map.'
    ),
    project(
      'Find a keeper for the striped sapling',
      'My class leaves at the next stop. Can you help me show the new keeper which bud opened first?',
      'Find the oldest leaf',
      'The curled edge gives it away. Shall I trace it for the handover?',
      'I gave the new keeper our tracing. He’s promised the class a picture every time a leaf opens.',
      'We held a handover by the tree. The outgoing class sang all twelve names they’d tried on it.'
    ),
    project(
      'Save the smallest seedling from being overlooked',
      'The shortest root gets dropped from the chart. Will you follow it down the side of the tray?',
      'Trace the short root',
      'It takes a left turn under the rim. There’s almost a whole second length in there.',
      'I drew the whole bend in the diary. The child tending that tray has asked for a longer ruler.',
      'We gave the children string to measure bends. Their tiniest plant won the longest root prize.'
    )
  ],
  'concert-stage': [
    project(
      'Give the balcony the first beat of opening night',
      'The drummer’s agreed to follow the balcony. Can you pick out their first tap above the chatter?',
      'Listen for the rail tap',
      'I heard two taps together. I’ll drop the lights on the second one.',
      'I took my opening beat from the rail. The drummer stood to applaud the back row.',
      'We traded places at rehearsal. Our drummer’s never had so much fun with a length of railing.'
    ),
    project(
      'Let Dad end the encore from his seat',
      'Dad’s hand gets tired holding the cue. Will you watch for the moment he lets it fall?',
      'Catch the release',
      'There. Even in the smoke I can see his sleeve settle.',
      'I faded the lights on Dad’s release. For once he had both hands free to clap.',
      'We taught the front row his cue. Dad let the little girl beside him call the final blackout.'
    ),
    project(
      'Give the wardrobe apprentice a way to ask for time',
      'Our new dresser needs a signal for one more minute. Can you spot two short replies?',
      'Spot the double reply',
      'Two from stage right. I’ll keep the curtain down till the single light.',
      'I waited for her second signal. She got the last button through just as the curtain rose.',
      'We rehearsed a whole costume change in silence. The apprentice called us back to fix my collar.'
    )
  ],
  kitchen: [
    project(
      'Put the night porter in charge of Sunday soup',
      'The porter’s shy about teaching. Will you be his first pupil and check the colour of the onions?',
      'Check the onion colour',
      'Just gold at the edges. I’d say he’s ready for a roomful of pupils.',
      'I stood at the back of his lesson. He told everyone the onions were ready before I could ask.',
      'We gave him a Sunday class. By the last pot even the baker was calling him chef.'
    ),
    project(
      'Teach the baker’s fold to little hands',
      'My niece can’t hold that big spoon. Will you try the dumpling fold round a thinner handle?',
      'Try the smaller fold',
      'The seam held. I’ll keep the little spoon out for her.',
      'I showed my niece our fold. She made twelve tiny dumplings and ate the evidence.',
      'We asked the baker to judge both sizes. She wants a tray of the little ones for market day.'
    ),
    project(
      'Give the flower seller a taste of her own harvest',
      'Her basil’s ready and she’s closing late again. Can you help me pick the tender tops?',
      'Pick the basil tops',
      'These smell like her whole stall. Save a sprig for the very last bowl.',
      'I took the soup to her stall. She recognised her basil before I lifted the lid.',
      'We laid a place for every late seller. The flower seller brought cuttings for the empty tables.'
    )
  ],
  workshop: [
    project(
      'Let the next rider diagnose a fault by ear',
      'A courier wants to learn on the old wheel. Will you spin it so she can hear a quiet turn?',
      'Listen to a quiet turn',
      'I can hear the freewheel now. That’s the sound I’d want her to remember.',
      'I tried our listening test at the depot. She picked out a loose mudguard on my bike.',
      'We ran a listening class at closing time. The couriers brought six bikes and a squeaky pram.'
    ),
    project(
      'Plan a return ride for the beginner who turned back',
      'One rider turned round at the hill. Will you trace a way home with a bench halfway?',
      'Plot the bench stop',
      'That turn runs past the bakery. I could meet her there on foot.',
      'I rode the short loop with her. On the second lap we only stopped to share a bun.',
      'We started the group at the bench. She led us over the hill on the way home.'
    ),
    project(
      'Welcome the last two riders side by side',
      'Two friends want to finish together in the quiet lane. Could you check the width at the turn?',
      'Check the quiet lane',
      'Two bikes fit if I stand back by the clock. I can still see the nod from here.',
      'I waited back by the clock. They crossed abreast after a year of training on different shifts.',
      'We gave them the lane to themselves. They came back with tea for the people still on duty.'
    )
  ],
  observatory: [
    project(
      'Give the street a sky map that works from bed',
      'A pupil’s stuck upstairs with a bad ankle. Will you line up Venus with the upstairs chimney?',
      'Check the upstairs view',
      'I’d move the mark one chimney along. She’s got the corner room.',
      'I sent up our sketch. She flashed her bedside light the moment she spotted Venus.',
      'We passed her window on our sky walk. She called out the next planet before we’d turned the corner.'
    ),
    project(
      'Keep the owl’s evening flight clear of spectators',
      'A crowd wants to see the owl. Can you find a view that leaves the roof to her?',
      'Find a distant lookout',
      'From the far wall I get the whole flight against the moon. Nobody needs to go up there.',
      'I took one quiet picture from our spot. A second owl was waiting for her under the eaves.',
      'We set the class up by the wall. They counted six flights without a word between them.'
    ),
    project(
      'Give the boatman’s daughter a print she can read',
      'She knows her dad by his hat. Can you hold the lake exposure till the brim comes through?',
      'Bring out the hat brim',
      'There’s the turned-up side. The stars are just starting to fade.',
      'I printed our frame for her. She put it beside a portrait of him in the very same hat.',
      'We taught her to print the lake herself. She caught the tip of his oar on her third try.'
    )
  ],
  'record-shop': [
    project(
      'Recover Mum’s Thursday listening club',
      'The shopkeeper remembers six regulars on Thursdays. Can you check the sleeves for a sixth name?',
      'Find the sixth regular',
      'Same green ink on three sleeves. I know a Thursday regular who still writes like that.',
      'I called the sixth regular. He used to mind my pram while Mum picked the first side.',
      'We put six chairs out on Thursday. Four of the old crowd came and brought their grandchildren.'
    ),
    project(
      'Keep the night bus tuned in through the tunnel',
      'Our driver loses the signal underground. Can you time the gap between his two stops?',
      'Time the tunnel gap',
      'Enough for a station break. Save his passengers’ pick till the bus comes out.',
      'I waited out the tunnel. The driver rang from the terminus to say nobody got off early.',
      'We rode the midnight bus with a radio. The passengers cheered when their pick came in clear.'
    ),
    project(
      'Let the youngest deckhand call his first crew',
      'He’s afraid he’ll say his own name twice again. Will you cue the breath before his turn?',
      'Cue the deckhand',
      'Right after the gulls. That gives him a moment to look up from the list.',
      'I played him our cue. He read the whole roll in one take and asked to keep the old one too.',
      'We recorded the call on the pier. His mates said his name twice for luck.'
    )
  ],
  retrofutura: [
    project(
      'Make a first lesson for the cleaners on break',
      'The cleaners get ten minutes between floors. Will you set a penny problem they can finish in five?',
      'Set the five-minute puzzle',
      'That pattern makes the number of our floor. I’d keep a second puzzle handy.',
      'I timed the cleaners on our problem. They had eight minutes left to set one for me.',
      'We ran the lesson twice so both crews could come. They paid us in chocolate coins.'
    ),
    project(
      'Stop the second drive catching out a new operator',
      'My trainee’s changing banks tonight. Can you check which way the second reel feeds?',
      'Check the second feed',
      'It’s a mirror image. He’ll need to turn that lovely drawing round.',
      'I held our drawing up backwards. He loaded the second bank and grinned all the way through the run.',
      'We asked him to draw both banks side by side. The old hands have taken copies home.'
    ),
    project(
      'Find a successor for Blue Finch',
      'Blue Finch wants to lend her name to a trainee. Will you listen for the younger voice on dispatch?',
      'Listen for the trainee',
      'Same clipped finish as the original. I’d know that little whistle anywhere.',
      'I passed along her offer. The trainee picked Green Finch so they can still call each other.',
      'We gave them the dawn shift together. At six sharp the whole depot broke into birdsong.'
    )
  ],
  'datacenter-1970s': [
    project(
      'Show what a creased card cost one family',
      'A visitor says her mum waited a week for that slip. Will you find the frame where it leaves the run?',
      'Find the missing pay slip',
      'There’s a second tray by the reader. Somebody checked those cards by hand.',
      'I showed her the tray in our photo. She remembered walking there with her mum every Friday.',
      'We added her account to the tour. Visitors now ask who emptied that tray on payday.'
    ),
    project(
      'Credit the apprentice who helped Dad with the repair',
      'There’s smaller writing below Dad’s date. Can you make out the initials beside the arrow?',
      'Read the small initials',
      'I’ve seen those letters in the training book. That was the youngest fitter on nights.',
      'I found the fitter. She held the lamp for Dad and kept the broken tooth as a souvenir.',
      'We asked her to tell the repair story. Dad spent an hour looking for a screw in his own pocket.'
    ),
    project(
      'Help the branch clerk explain the extra hour',
      'The clerk’s worried they’ll blame her for the double count. Will you compare the two copies?',
      'Compare the carry marks',
      'Both marks are there on the first copy. The branch got it that way.',
      'I sent our comparison to the office. The clerk rang back to say she’d finally slept through the night.',
      'We had the clerk teach the check. She caught my deliberate extra hour before I finished the example.'
    )
  ],
  'museum-1960s': [
    project(
      'Put the night operator’s voice on the tour',
      'Her family lent me a recording of a lesson. Can you time her first words against the printer?',
      'Time the operator’s voice',
      'The printer drowns out her name. Start the lesson while it’s still winding up.',
      'I played the lesson before the machine started. The whole group said good morning back to her.',
      'We invited her old pupils to the tour. They finished every sentence along with the recording.'
    ),
    project(
      'Build a handling test a visitor can win by touch',
      'A visitor found a second rough edge. Can you sort the deck by which side feels worn?',
      'Sort the deck by touch',
      'This pile catches my thumb. The other one rubs against my palm.',
      'I tried the two piles on a school group. Their best sorter used the back of one finger.',
      'We asked our visitor to set the test. She slipped in one perfect card and fooled both of us.'
    ),
    project(
      'Let the clerk’s daughter hear a familiar voice',
      'She remembers a joke her dad wrote after work. Will you check the margins for a punchline?',
      'Read the margin joke',
      'I see a drawing of a penny running away. That explains the bit about chasing change.',
      'I read the joke to his daughter. She laughed in exactly the spot where he’d drawn the penny.',
      'We asked her to read the joke for the archive. She kept his long pause before the last word.'
    )
  ],
  'museum-1970s': [
    project(
      'Leave a birthday puzzle for the next class',
      'The class wants to leave a hint. Could you try the puzzle with just the month showing?',
      'Test the month clue',
      'That cuts it down to three birthdays. One more light would give the game away.',
      'I left our month clue on the panel. The next class solved it by singing through the register.',
      'We put the two classes together. They built a calendar of birthdays out of switch patterns.'
    ),
    project(
      'Give the stair counter a fair hearing',
      'The class disputes her total. Could you count the outside steps separately for her?',
      'Count the outside steps',
      'I get her extra three. The caretaker opens a different door when it rains.',
      'I took our count to class. She wrote two answers on the board and drew a cloud over one.',
      'We helped her run a wet day test. The class made a program that asks about the weather first.'
    ),
    project(
      'Give the bus driver a turn at computer club',
      'The brothers brought a kit for their driver. Will you find him a slot between school runs?',
      'Find the driver’s slot',
      'He waits twelve minutes at the Crooked Plum. We could bring the lesson out to him.',
      'I took a kit to the stop. He made his first program count the change in his pocket.',
      'We held club on the parked bus. The driver made the brothers sit up front and teach.'
    )
  ],
  'museum-1980s': [
    project(
      'Make the cat wink for the children in the back',
      'The little ones missed the twins’ joke. Can you hold the wink for two frames this time?',
      'Hold the wink',
      'I saw it from the door. Any longer and that cat will look sleepy.',
      'I tried our longer wink at the matinee. A little girl winked back through the entire film.',
      'We screened both cuts for the twins. They want a slow wink for mornings and a quick one after tea.'
    ),
    project(
      'Let the twins disagree about the purple windows',
      'One twin remembers a redder purple. Will you compare the window with the edge of the poster?',
      'Check the unfaded edge',
      'The edge under the frame is almost plum. The sun got to the middle first.',
      'I showed her the covered edge. She remembers mixing the paint in a jam jar.',
      'We let each twin colour half the street. By the last house they’d swapped paints.'
    ),
    project(
      'Teach a new painter the family lettering trick',
      'My sister wants an apprentice. Can you spot where she starts the shadow on the first letter?',
      'Find the first brushstroke',
      'Just under the curl. See the tiny pool of paint where the brush came down?',
      'I sent our close-up to a student. She wrote my sister’s name the whole length of her desk.',
      'We held a lettering class after the show. My sister hired the pupil who painted the exit sign.'
    )
  ],
  'museum-1990s': [
    project(
      'Make a tiny hat lesson fit one call',
      'The hat maker has four pictures and a minute on the line. Can you find two steps that fit together?',
      'Pair the sewing steps',
      'The fold and the first stitch fit side by side. I can still see the thread.',
      'I sent our little lesson in one call. A photo came back of a tortoise in a paper hat.',
      'We tried teaching both schools at once. One class made the crowns and the other sent us brims.'
    ),
    project(
      'Keep the tortoise’s pen friend over the holidays',
      'His pen friend thinks he’s gone quiet. Will you help me find the farewell he walked across?',
      'Find the tiny footprints',
      'Four little marks after goodbye. I’d accept that as a signature.',
      'I sent our signed note. His friend replied with a map of the best dandelions near school.',
      'We set up a holiday rota for letters. The caretaker took the first week and signed with a paw print.'
    ),
    project(
      'Give the school office a turn on the line',
      'The secretary keeps picking up mid-call. Can you tell me when the modem finally goes quiet?',
      'Time the quiet interval',
      'There’s a clear gap after the long hiss. I’ll tell the club to hold off on the next call.',
      'I saved the gap for the secretary. She got through to the coach in time to book our school trip.',
      'We made a timetable with the office. The secretary now whistles the club back onto the line.'
    )
  ],
  'gaussian-workshop': [
    project(
      'Keep the family wobble in the finished model',
      'They want the chair to rock like the real one. Can you measure the gap under the short foot?',
      'Measure the wobble',
      'Just the thickness of a folded ticket. I’ve got the same gap in the scan.',
      'I left our gap in the model. The youngest grandson knew exactly where to slip a ticket.',
      'We made a tiny copy of the wedge. The family asked us to hide it under the cushion as usual.'
    ),
    project(
      'Recreate the hour when the chair belonged to Gran',
      'Gran always read here at four. Can you line up the fern’s shadow with the arm of the chair?',
      'Find the four o’clock leaf',
      'The tip falls just short of the elbow mark. She’d have had light on the whole page.',
      'I sent the family our afternoon view. They could almost see Gran turning a page.',
      'We printed the shadow for every hour. Her grandson found the one when she’d put the book down.'
    ),
    project(
      'Settle which twin got which bird',
      'Both twins claim the bird on the left. Will you look for Dad’s little mark under the other wing?',
      'Check the other wing',
      'That looks like half a heart. Is the other half on the first bird?',
      'I showed the twins our mark. They turned the print round and found a heart between the birds.',
      'We made each twin a print of the whole branch. They hung them facing one another across the hall.'
    )
  ],
  none: [
    project(
      'Let a late arrival join the silent story',
      'People at the door think the bow means it’s over. Can you try the waiting wave from there?',
      'Wave from the doorway',
      'I’d come in for that. Keep the palm up while I make room.',
      'I caught a latecomer with our wave. He bowed to the whole room before sitting down.',
      'We opened a new scene at the door. The last person in now gets the first bow.'
    ),
    project(
      'Give a dancer who stays seated the lead',
      'My new partner dances with her hands. Will you watch for the clap she leaves out?',
      'Follow the silent clap',
      'Her fingers open right on the missing beat. I can follow that from the back.',
      'I followed her hands for a whole dance. For once my feet kept up with my shadow.',
      'We taught her hand dance to the front row. The shadows on the wall looked like a flock of birds.'
    ),
    project(
      'Let the double take a bow for the fall',
      'My double does the hard fall and I get the laugh. Can you freeze the moment we trade places?',
      'Catch the handover',
      'There are two hands on that hat. Hold it there and we’ll see both faces.',
      'I kept our frame in the cut. My double’s mum picked him out for the first time.',
      'We gave him a curtain call. He faked a stumble and the whole front row reached out to catch him.'
    )
  ],
  'cinder-gate': [
    project(
      'Deliver one invitation to both door families',
      'Both families want the house number on the invitation. Can you check how it reads from each side?',
      'Read both sides of the door',
      'The number works both ways. Put a little sun beside the morning address.',
      'I posted two copies with our little sun and moon. Both families came to the arch at twilight.',
      'We met the families at the hinge marks. They agreed to share an address and take turns hosting tea.'
    ),
    project(
      'Send a paper bird back to Dad’s old postbox',
      'I want a reply to fit under the wing. Will you fold with me and see if the number stays clear?',
      'Fold a reply',
      'The last digit’s tucked under the beak. Leave that crease a little shorter.',
      'I sent our bird to the number. A postman wrote back that Dad taught him the very same fold.',
      'We folded a bird for every box on the row. The postman brought us a whole sack of replies.'
    ),
    project(
      'Thank the household behind the faintest dot',
      'One dot’s almost worn away. Can you hold the map to the light and find the house by the water?',
      'Locate the faint dot',
      'There it is on the bank. I remember a family there who kept spare blankets by the door.',
      'I took our map to the bank. The woman who answered still has the guest book from the fire.',
      'We brought the neighbours to the water. They wrote their thanks on the last page of the guest book.'
    )
  ],
  tidewatch: [
    project(
      'Back the young lookout’s first prediction',
      'The old hands doubt her tide chart. Can you watch the seam while she calls the turn?',
      'Check her prediction',
      'There goes the first ripple. She called it before the gulls even moved.',
      'I put her time in the log. The oldest skipper came up the steps to shake her hand.',
      'We gave her the chart at breakfast. By lunch the old hands were copying her arrows onto their maps.'
    ),
    project(
      'Welcome Nell on a borrowed boat',
      'Nell’s orange sail is in for repairs. Will you look for the way she dips the bow?',
      'Spot Nell’s bow dip',
      'That little double dip by the boathouse. She’s waving her orange scarf now.',
      'I caught her dip from our spot. She laughed all the way up the steps when I waved first.',
      'We lined the quay with orange scarves. Nell wants to borrow the boat again next week.'
    ),
    project(
      'Find the woman behind Old Boot’s other name',
      'One skipper calls that buoy Mum. Can you check the old crew list for someone who worked the bend?',
      'Check the bend crew',
      'There’s his surname beside the winch. She served on the first crew to paint that buoy.',
      'I asked him about our list. His mum used to tuck a note in his boot before every trip.',
      'We invited her to the model room. She painted a pair of bright yellow boots on the base.'
    )
  ],
  'aurora-post': [
    project(
      'Show the old surveyor where the stream went',
      'Our surveyor remembers a fork here. Will you follow the bubbles until the blue line splits?',
      'Trace the frozen fork',
      'I see a thin arm running back towards the lodge. It disappears under the white patch.',
      'I sent our sketch to the surveyor. She remembers losing a red glove at that fork.',
      'We laid her first map under our sketch. She added the name of the guide who led her there.'
    ),
    project(
      'Read the date on Mum’s spoon as a clue',
      'The spoon’s dated a day before her survey. Can you check who signed into the lodge that night?',
      'Read the lodge register',
      'The cook signed for two suppers. Your mum had company on that first walk.',
      'I called the cook about our entry. He carried the lamp while Mum drew the bend.',
      'We took him back through the records. He found Mum’s first sketch on the back of a supper bill.'
    ),
    project(
      'Help the cook recognise the first thaw by ear',
      'The cook hears our pulse through the floorboards. Will you compare his tapping with the trace?',
      'Match the cook’s rhythm',
      'He’s ahead by one tap. I can hear the first one better with the radio down.',
      'I gave the cook our recording. He played it at breakfast and half the lodge tapped along.',
      'We put his timings beside ours. He’s been hearing the thaw before dawn for fifteen winters.'
    )
  ],
  'storm-orchard': [
    project(
      'Give Gran’s neighbours a place to plant the next row',
      'The mill shades half the orchard. Will you find where the pink cheek gets its afternoon sun?',
      'Trace the afternoon sun',
      'That bright strip goes right up to the hedge. There’s room for a row along it.',
      'I marked our sunny strip. A neighbour brought me a cutting from Gran’s favourite tree.',
      'We gave each neighbour a place in the row. They saved the spot nearest the mill for Gran.'
    ),
    project(
      'Make a lantern for the guest who missed supper',
      'The miller works through every meal. Can you check if the leaf of light reaches his window?',
      'Aim the turning leaf',
      'It passes below his sill. Tilt it a little and he’ll see a leaf on the ceiling.',
      'I turned our leaf towards the mill. He came down for pudding with flour still in his hair.',
      'We set his place beside the lantern. He showed us how to keep the leaf turning after the wind fell.'
    ),
    project(
      'Find the last tree that makes sunset juice',
      'The oldest picker remembers a red apple by the hedge. Will you compare this windfall with his sketch?',
      'Match the red apple',
      'Same little star at the stem. He drew the crooked stalk exactly right.',
      'I took our apple along the hedge with him. We found a single red branch over the wall.',
      'We pressed the last basket with him. He wrote his mother’s name on the bottle in her old spelling.'
    )
  ],
  'star-ferry': [
    project(
      'Give the ferry cook his own turn at the window',
      'My brother serves right through the view of home. Can you find a gap between soup and pudding?',
      'Time the galley break',
      'Four minutes if I take the trays. Plenty of time to see the coast come into view.',
      'I sent my brother out on our break. He spotted the bay where we learnt to swim.',
      'We covered the galley together. He came back with a sketch of home on the back of the menu.'
    ),
    project(
      'Let the dockhand answer a postcard from his younger self',
      'He wants to write back to the old station. Can you match its new name to the three bars?',
      'Find the new station name',
      'Same bars beside the arrivals list. His old platform still takes the morning ferry.',
      'I sent his reply to our new address. A young porter there read it before his own first flight.',
      'We put the porter and the dockhand on a call. They both packed an extra pair of socks for luck.'
    ),
    project(
      'Give a homesick trainee a reply from the ground',
      'She wants her family to answer her count. Will you try the little pause before their last tap?',
      'Rehearse the family reply',
      'I can fit a whole breath in there. Her little brother will have time to catch up.',
      'I played him our count. He tapped back so hard she heard him over the whole arrival hall.',
      'We gave her family the final tap in rehearsal. She made us play their laughter back twice.'
    )
  ]
}
