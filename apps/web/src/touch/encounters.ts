import type { SceneSpec, JourneyScene } from '@ci-avatar/core'

export type EncounterStep = { label: string; prop: string; line: string; reply: string; activate?: boolean }
export const studioMarks = { left: { x: -1, z: -0.4 }, right: { x: 1, z: -0.4 } }
type Path = { first: EncounterStep; then: EncounterStep }
export type Encounter = { title: string; hook: string; choices: [Path, Path] }

function step(prop: string, label: string, line: string, reply: string, activate?: boolean): EncounterStep {
  return { prop, label, line, reply, activate }
}

function path(first: EncounterStep, then: EncounterStep): Path {
  return { first, then }
}

function story(title: string, hook: string, one: Path, two: Path): Encounter {
  return { title, hook, choices: [one, two] }
}

// Either speaker can take the lead. The second exchange pays off what the first
// speaker noticed, even if the visitor changes actors between the two stops.
export const encounters: Record<string, Encounter> = {
  'old-gate': story(
    'The mason’s promise',
    'A mason promised his daughter one more afternoon together. All he left her was a map of these ruins.',
    path(
      step(
        'maps',
        'Find the folded corner',
        'There’s a little sun where the road ends. Who draws a sun at midnight?',
        'I can make out a word in the rays. It says “knock”.'
      ),
      step(
        'gate',
        'Knock on the marker',
        'There’s her afternoon. This side of the arch is still in moonlight.',
        'I can feel the warmth from here. She could visit every night.',
        true
      )
    ),
    path(
      step(
        'column',
        'Follow the chisel cuts',
        'Two sets of cuts. One hand could barely reach this high.',
        'I think they carved it together. Shall we see what the shadows make?'
      ),
      step(
        'fire',
        'Read the fire shadows',
        'There they are, a tall shadow and a little one, holding hands.',
        'When the flames move, they skip. He taught her how to leave a memory in stone.',
        true
      )
    )
  ),
  'northern-lights': story(
    'Postcard for a night owl',
    'A little girl at the cabin has fallen asleep waiting for the sky to turn green. What can we save for her?',
    path(
      step(
        'camera',
        'Frame the cabin',
        'I’ve left the cabin in the bottom corner. Can you see her window?',
        'Just a square of gold. I’ll count to ten when you ring the bell.'
      ),
      step(
        'aurora',
        'Ring in the colours',
        'There’s the green, right over her roof. How far did you count?',
        'Only to three. The whole picture filled up with light!',
        true
      )
    ),
    path(
      step(
        'lantern',
        'Examine the lantern',
        'Look at the little frost petals caught in the rim.',
        'She loves flowers. Can you grow one big enough to see from bed?'
      ),
      step(
        'crystals',
        'Grow an ice bouquet',
        'A whole garden of ice, just outside her window. Hear it sing?',
        'The curtain just moved. She’s pressing both hands to the glass.',
        true
      )
    )
  ),
  'star-deck': story(
    'A room with two skies',
    'A young shipbuilder left a question on the lounge plan. “What happens to my room when we jump?”',
    path(
      step(
        'tree',
        'Choose a landmark',
        'See that fork in the tree? Keep your eye on the space between the leaves.',
        'Got it. I’m going to use those two branches as my window.'
      ),
      step(
        'helm',
        'Pull the jump lever',
        'There’s a ringed world between the branches. Did the tree move?',
        'Hardly a tremble. I’ll draw the same room twice and change the view.',
        true
      )
    ),
    path(
      step(
        'hole',
        'Find the window seam',
        'She drew a dotted line around the glass. What do you think it means?',
        'Maybe she’s worried about flying grit. Can we see the ship from outside?'
      ),
      step(
        'shield',
        'Reveal the shield',
        'Watch the shield close around the model. Her window sits just inside it.',
        'That’s the dotted line! She drew the shield before anyone showed her.',
        true
      )
    )
  ),
  'concert-stage': story(
    'An encore for one',
    'An early visitor wants to see the show their brother designed. He’s always stuck backstage.',
    path(
      step(
        'drums',
        'Find the drummer’s cue',
        'Someone taped a big four to the kick drum. Is that his cue?',
        'He always counted me in from the wings. Let me give him the four this time.'
      ),
      step(
        'sparks',
        'Cue the fountains',
        'Two fountains together, exactly on your count. How did it look out there?',
        'Like his sketch in the margin of my maths book. I wish he could see my face.',
        true
      )
    ),
    path(
      step(
        'smoke',
        'Fill the stage with mist',
        'He wrote “paint the air” on this switch. What colour did he have in mind?',
        'Every colour he could fit in a room. Show me what he meant.',
        true
      ),
      step(
        'lights',
        'Play the light board',
        'Watch the beams cross in the mist. Can you see them from the back?',
        'All the way to the doors. I’m saving him this seat for the encore.',
        true
      )
    )
  ),
  retrofutura: story(
    'Twelve missing minutes',
    'A trainee stayed late to help. The clock says she left early.',
    path(
      step(
        'screen',
        'Read the last job',
        'She signed out at two. Who finished the run at twelve past?',
        'Look for the little paper band she puts on every reel.'
      ),
      step(
        'tapes',
        'Find her paper band',
        'She wrote the finish time inside the band. In green again.',
        'That settles her hours. I owe her twelve minutes and a coffee.'
      )
    ),
    path(
      step(
        'bay-two',
        'Check the relief bay',
        'The second bank still shows the old time.',
        'We set both clocks together. When did they slip?'
      ),
      step(
        'panel',
        'Compare the clocks',
        'The panel records a twelve-minute outage in that bay.',
        'Then the whole relief crew earned overtime. I’ll call upstairs.'
      )
    )
  ),
  kitchen: story(
    'A seat by the stove',
    'A new neighbour left a note. “I can’t pay for supper. Can I still come?”',
    path(
      step(
        'jars',
        'Read the jar labels',
        'Look at this one. “For whoever comes up the stairs.”',
        'That’s the last jar of beans. How many can we feed?'
      ),
      step(
        'stove',
        'Count the ladles',
        'Fourteen ladles. Even the cook gets a bowl.',
        'I’ll tell her to bring her little boy too.'
      )
    ),
    path(
      step(
        'herbs',
        'Smell the thyme',
        'That’s her thyme. She planted half the courtyard.',
        'She’s been feeding this house for months. How do we tell her?'
      ),
      step(
        'lamp',
        'Light the welcome',
        'She can see the kitchen from here. She’s waving!',
        'Wave back. I’ll ask her to show us how she makes it grow.',
        true
      )
    )
  ),
  workshop: story(
    'The first hill',
    'The youngest courier wants to quit before the climb. Everyone else rides so fast.',
    path(
      step(
        'bicycle',
        'Check the gearing',
        'See the dust on the biggest rear cog? It’s never been used.',
        'Nobody showed her the easy gear. How can we teach it?',
        true
      ),
      step(
        'tools',
        'Plan a bench lesson',
        'Two spare sprockets on the wall. She can trace the chain here.',
        'She’s got it. She wants to teach the next rider herself.'
      )
    ),
    path(
      step(
        'window',
        'Watch the riders',
        'They wait at the top, then leave the moment she catches up.',
        'She’s the only one who never gets a rest. Who can set the pace?'
      ),
      step(
        'wheel',
        'Pick a pace wheel',
        'See the yellow spoke? That’s her wheel. We stay behind it.',
        'She’s laughing. She wants to lead us all the way home.',
        true
      )
    )
  ),
  observatory: story(
    'A sky you can hold',
    'A blind visitor asks what tonight’s sky feels like. We have one minute to show him.',
    path(
      step(
        'moon',
        'Trace a crater',
        'Feel the ridge on this globe? The rim is taller on one side.',
        'He wants to know where the sunlight falls. Show me the angle.'
      ),
      step(
        'lantern',
        'Find the sunrise',
        'From this low down, the rim gets morning before the floor.',
        'He calls it a cup slowly filling with light. I’m keeping that.',
        true
      )
    ),
    path(
      step(
        'orrery',
        'Walk the little orbit',
        'Let’s count the turns on the inner track. Ready?',
        'Already round once. Where’s the slow one?',
        true
      ),
      step(
        'telescope',
        'Locate the outer planet',
        'Still in the same patch of sky, barely a finger across.',
        'He’s tapping both speeds on the rail. I can feel the difference.',
        true
      )
    )
  ),
  'record-shop': story(
    'The rain check',
    'A caller lost her dance partner here thirty years ago. Tonight she’s coming back.',
    path(
      step(
        'sleeves',
        'Find the old request',
        'Someone pencilled “Save me the last dance” on the back.',
        'There’s a date under it. Check the returns from that week.'
      ),
      step(
        'bins',
        'Match the handwriting',
        'Same writing, same date. And a new phone number.',
        'She’s calling it now. Listen to her laugh.'
      )
    ),
    path(
      step(
        'loudspeakers',
        'Test the dance floor',
        'You can feel the bass through these boards. Try a step.',
        'There’s room for a whole line here. How will she find us?'
      ),
      step(
        'neon',
        'Mark the meeting spot',
        'Right under this sign. See the umbrellas gathering?',
        'She just walked in and asked the entire queue to dance.',
        true
      )
    )
  ),
  'datacenter-1970s': story(
    'The namesake',
    'Two workers share a name and a birthday. Only one pay envelope came back.',
    path(
      step(
        'cards',
        'Read the branch codes',
        'Same initials, different branch holes. One card has a bent corner.',
        'Was that corner folded before the run?'
      ),
      step(
        'tape',
        'Check the tape count',
        'One fewer record on tape. That bent card never made it through.',
        'The branch found the reject tray. Both names are on the rerun.',
        true
      )
    ),
    path(
      step(
        'disk',
        'Compare the addresses',
        'Same street, same house. Look at the apartment letters.',
        'A and B. Where did the letters go?'
      ),
      step(
        'plugboard',
        'Trace the last column',
        'The address wire stops one column short.',
        'Now we know why two neighbours have been sharing their post.'
      )
    )
  ),
  'museum-1960s': story(
    'Six minutes past five',
    'A retired typist wants one tiny line in the exhibit explained to her granddaughter.',
    path(
      step(
        'printer',
        'Study the last line',
        'Six minutes of overtime, every Friday. Always six.',
        'Did she stay to finish a job?'
      ),
      step(
        'reader',
        'Check the final card',
        'The last card starts next week’s deck. She gave Mondays a head start.',
        'Her granddaughter says she still lays out breakfast at night.'
      )
    ),
    path(
      step(
        'tape',
        'Read the reel dates',
        'Every reel says five sharp. The paper says six minutes past.',
        'Which clock did the operators trust?',
        true
      ),
      step(
        'cpu',
        'Look for a clock note',
        'Here’s her note. “Fast by six. Leave time to catch the bus.”',
        'Her granddaughter wants that on the wall, right beside the clock.'
      )
    )
  ),
  'museum-1970s': story(
    'The quietest pupil',
    'A pupil has solved the problem twice. Bigger kids keep taking the keyboard.',
    path(
      step(
        'altair',
        'Try the switches',
        'She points at the switches. She already knows the pattern.',
        'Let her call it out. I’ll be her hands.',
        true
      ),
      step(
        'apple',
        'Let her direct',
        'She caught my mistake before I pressed Return.',
        'Look who’s leading the whole class through it now.'
      )
    ),
    path(
      step(
        'vax',
        'Count the terminals',
        'A dozen screens would help. We’ve got one.',
        'What if each group did a different part of the job?'
      ),
      step(
        'cray',
        'Plan a human computer',
        'She’s split us into teams. Each row gets one sum.',
        'All thirty kids worked it out together. She checked the answer.'
      )
    )
  ),
  'museum-1980s': story(
    'Two shades of grey',
    'The sisters hid a joke in their animation. The museum print has lost it.',
    path(
      step(
        'amiga',
        'Compare the colours',
        'That grey cat is exactly the same shade as the sofa in print.',
        'Can we make the outline show without changing the drawing?',
        true
      ),
      step(
        'mac',
        'Inspect the dots',
        'Stripes on the sofa, dots on the cat. There’s the tail!',
        'The front row spotted it. The sisters win their bet.'
      )
    ),
    path(
      step(
        'c64',
        'Find the sound cue',
        'The speaker pops a beat before the title comes up.',
        'That’s where they used to laugh. What’s in the early draft?'
      ),
      step(
        'microvax',
        'Check the archive',
        'A single frame of a cat sitting on the director’s chair.',
        'Now the joke gets its own print. I’ll hang it at cat height.'
      )
    )
  ),
  'museum-1990s': story(
    'Between two bells',
    'Two classrooms have five minutes online. They don’t share a language.',
    path(
      step(
        'imac',
        'Sketch a greeting',
        'One kid drew a lunchbox. The lid’s blank.',
        'Let’s ask the other school to fill it. Will the picture fit?',
        true
      ),
      step(
        'next',
        'Check the small image',
        'It fits. Look, they’ve sent back a peach with a bite out of it.',
        'Our class drew the stone. Now both schools want to plant it.'
      )
    ),
    path(
      step(
        'thinkpad',
        'Find a pocket clock',
        'The laptop travelled with the teacher. It still shows the other school’s time.',
        'Their last bell rings with our first. Can we count them in?'
      ),
      step(
        'pentium',
        'Watch the chat clock',
        'Three, two, one. A whole screen full of waving hands!',
        'Tomorrow they want to meet at the very same minute.'
      )
    )
  ),
  'cinder-gate': story(
    'The house with no number',
    'A letter names a house that burned down. A child is still waiting for it.',
    path(
      step(
        'source',
        'Read the old address',
        '“Third light past the gate.” They counted lanterns instead of doors.',
        'One still hangs here. Which way did the numbers run?'
      ),
      step(
        'lantern',
        'Count the hooks',
        'Two empty hooks to the left. We’re standing at the third.',
        'There’s a little hand waving across the road. She found us first.'
      )
    ),
    path(
      step(
        'arch',
        'Trace the doorways',
        'Someone drew a street map in the soot. Every house has a symbol.',
        'Find the tiny swallow. That’s the mark on the letter.'
      ),
      step(
        'receiver',
        'Read the dial',
        'The swallow points across the river. The whole street moved.',
        'The ferry takes post at dawn. We can send the whole bundle.'
      )
    )
  ),
  tidewatch: story(
    'The harbour choir',
    'Fog swallows the finish line of the boat parade. The children want their welcome back.',
    path(
      step(
        'windsock',
        'Read the wind',
        'Straight out to the water. They might hear a voice from here.',
        'One voice won’t carry. Where can we all stand?'
      ),
      step(
        'life-ring',
        'Gather the choir',
        'Plenty of room by the ring. Count us in for a great big hello.',
        'They answered! I can hear the little ones shouting our names.'
      )
    ),
    path(
      step(
        'source',
        'Follow the mooring',
        'That rope’s trembling against the bollard. Somebody’s alongside.',
        'There’s a small hand on the rail. Who’s got the welcome speech?'
      ),
      step(
        'receiver',
        'Spot the speaker',
        'She’s up by the signal post, too shy to start.',
        'She just whispered it to the skipper. He’s repeating every word.'
      )
    )
  ),
  'aurora-post': story(
    'The borrowed star',
    'The winter crew named a star after their cook. Tonight it’s moving.',
    path(
      step(
        'source',
        'Study the sample stand',
        'That spot on the glass moves every time I lean in.',
        'Try the other side. Can you still see it?'
      ),
      step(
        'receiver',
        'Sight along the tripod',
        'It lines up with the kitchen window. Somebody’s making tea.',
        'We named a kettle after the cook. She’ll love that.'
      )
    ),
    path(
      step(
        'ice-basin',
        'Watch the reflection',
        'Two white points under the ice, travelling side by side.',
        'They turn together. Who was surveying out here?'
      ),
      step(
        'field-case',
        'Read the survey log',
        'The team signed out two headlamps. They’re walking home.',
        'I’ll put two more cups out. They can name the next star.'
      )
    )
  ),
  'storm-orchard': story(
    'The pear that rings',
    'Gran says she can hear the first pear fall from half a mile away. Prove it.',
    path(
      step(
        'pear-tree',
        'Inspect the low bough',
        'A thin copper wire curls round this branch.',
        'I thought that was a vine. Where does it lead?'
      ),
      step(
        'coil',
        'Trace the copper',
        'Straight into the winding. The branch used to ring the cottage bell.',
        'She’s been running the harvest from her armchair for years.'
      )
    ),
    path(
      step(
        'source',
        'Look under the bench',
        'A tally of windfalls. Every mark has a little lightning bolt.',
        'What happened to the lights when the pears came down?'
      ),
      step(
        'receiver',
        'Check the generator',
        'A gust makes the lamps flicker and shakes the fruit loose.',
        'Gran’s on the phone. She says that’s close enough for a slice of pie.'
      )
    )
  ),
  'star-ferry': story(
    'Cabin zero',
    'A child’s ticket says Cabin Zero. The ferry has no such room.',
    path(
      step(
        'landing-pad',
        'Look for the zero',
        'The only zero out here marks the observation deck.',
        'Check the passenger notes. Who booked a seat up there?'
      ),
      step(
        'receiver',
        'Find the booking',
        'A whole row reserved for first flights. Window seats, every one.',
        'She picked the middle. She wants both parents to see Earth too.'
      )
    ),
    path(
      step(
        'dish',
        'Listen for the pilot',
        'The pilot calls the ground simulator Cabin Zero.',
        'Could the ticket be for a lesson?'
      ),
      step(
        'source',
        'Read the training tag',
        'Her number’s on the charger. She won a turn at the controls.',
        'She wants her first landing graded. I’ll be the nervous passenger.'
      )
    )
  ),
  'gaussian-workshop': story(
    'The left arm',
    'A family wants a copy of their old chair. They disagree about which side was worn.',
    path(
      step(
        'armchair',
        'Compare the armrests',
        'From the doorway, the shiny patch is on my right.',
        'Sitters see it the other way round. What did the measurements say?'
      ),
      step(
        'measure',
        'Read the sketch',
        'An arrow from the seat points left. They were both right.',
        'I’ll send a view from the lap. That’s how they remember it.'
      )
    ),
    path(
      step(
        'plant',
        'Check the leaf shadow',
        'That dark strip follows the leaf. I can see the wood through it.',
        'Can we orient the image using something fixed?'
      ),
      step(
        'drill',
        'Check the drill label',
        'The letters read backwards. One of the prints was mirrored.',
        'The two prints agree now. We can keep the wear exactly as it was.'
      )
    )
  ),
  none: story(
    'The invisible coat',
    'Two actors, an empty stage and one imaginary coat. Who gets it when the rain starts?',
    path(
      step(
        'left',
        'Offer a sleeve',
        'Here. You’re shivering. Take the warm side.',
        'The warm side? What am I meant to do with one sleeve?'
      ),
      step(
        'right',
        'Share the other sleeve',
        'Put your shoulder next to mine. We can both fit.',
        'Now try walking. Left, right… we’re a very wet four-legged animal.'
      )
    ),
    path(
      step(
        'right',
        'Point to a stranger',
        'See that tiny figure waiting at the stop?',
        'Oh. Bare shoulders in all this rain. What about us?'
      ),
      step(
        'left',
        'Mime a shelter',
        'Hold your arm here. I’ll be the other half of the roof.',
        'The stranger’s under the coat. We’ve just become the bus stop.'
      )
    )
  )
} satisfies Record<SceneSpec['id'], Encounter>

// Outings keep their home scene id, but have a different cast, floor and props.
export const fieldEncounters: Record<string, Encounter> = {
  'old-gate': story(
    'The last letter',
    'The rubbing ends in a crooked Y. A school class wants to know whose initial it was.',
    path(
      step(
        'wildlife',
        'Follow the silver moth',
        'Hold still. There’s our silver Y, sitting right on the wall.',
        'One of the children traced it. Can we put her sketch beside the stone?'
      ),
      step(
        'desk',
        'Match the wing shape',
        'The angles agree, right down to that little kink in the tail.',
        'We’ll call this the moth’s signature. Let the girl sign the drawing.',
        true
      )
    ),
    path(
      step(
        'garden',
        'Find the fork in the ivy',
        'Look where the stem splits. It fits that groove exactly.',
        'Would a mason leave room for a vine?'
      ),
      step(
        'guest',
        'Inspect the tool marks',
        'See those rounded edges? Somebody finished both sides by hand.',
        'They built round the ivy. The class wants to measure how far it’s grown.'
      )
    )
  ),
  'northern-lights': story(
    'An orange smudge',
    'Every print has the same orange blur. The children insist they photographed a fox.',
    path(
      step(
        'garden',
        'Peek under the scarf',
        'There’s an orange lamp under here, keeping the little leaves warm.',
        'What does the picture look like with the scarf back in place?'
      ),
      step(
        'desk',
        'Compare the prints',
        'The blur has vanished. Our fox lives in a flowerpot.',
        'The children are making a label for the pot. “Please feed the fox.”',
        true
      )
    ),
    path(
      step(
        'wildlife',
        'Watch the whitefish',
        'The whole shoal turns as the lantern swings. Look at those flashes!',
        'Can we see the lantern reflected in the glass?'
      ),
      step(
        'guest',
        'Look through the ice',
        'Through this chipped bit it has two ears and a long orange tail.',
        'Let’s show the children. They can make their fox run across the wall.'
      )
    )
  ),
  'star-deck': story(
    'The backwards garden',
    'The new seedlings all lean away from sunrise. A student wants to turn the whole tray round.',
    path(
      step(
        'garden',
        'Check the young leaves',
        'Just the leaves on the lower shelf lean that way.',
        'Could the window be bouncing light back under the shelf?'
      ),
      step(
        'desk',
        'Map the reflections',
        'There’s a second sunrise reflected off the floor.',
        'Keep the tray where it is. We’ll let the class name the second sun.',
        true
      )
    ),
    path(
      step(
        'wildlife',
        'Watch the danios',
        'They’re holding steady against the flow. That little pump still works.',
        'Is the water reaching the far end of the roots?'
      ),
      step(
        'guest',
        'Check the root image',
        'The longest roots are all on the inlet side. There’s a kink in the line.',
        'The student spotted it first. Give her the next shift on the scanner.'
      )
    )
  ),
  'concert-stage': story(
    'The phantom cue',
    'The drummer swears the red light came on early. The board says nobody touched it.',
    path(
      step(
        'wildlife',
        'Track the red wings',
        'A scarlet darter just landed on the lamp. From here it looks lit.',
        'What can we use as a second signal?'
      ),
      step(
        'guest',
        'Try a double flash',
        'Twice for the entrance. Even a dragonfly would struggle with that.',
        'The drummer flashed both sticks back at us. We have a deal.'
      )
    ),
    path(
      step(
        'garden',
        'Read the reed screen',
        'The wind blows that strip of red tape straight towards the seats.',
        'What does the last row see when the reeds bend?'
      ),
      step(
        'radio-post',
        'Call the last row',
        'They saw a red flash too. They’re tying the strip lower down.',
        'Now we can use the reeds to read the wind without starting the show.',
        true
      )
    )
  ),
  retrofutura: story(
    'The moth patrol',
    'The apron lights go out at dawn. One night worker keeps coming back to count the moths.',
    path(
      step(
        'wildlife',
        'Count the striped wings',
        'Three tiger moths. The fourth stripe belongs to a folded wing.',
        'Does that tally match the old shift book?'
      ),
      step(
        'cargo',
        'Check the margin',
        'Three tiny triangles on every clear night for forty years.',
        'That’s his whole working life. Let’s keep the count going.'
      )
    ),
    path(
      step(
        'guest',
        'Inspect the card punch',
        'There’s a moth punched into the corner of the last card.',
        'He left a little drawing for the incoming crew. Can we reach them?'
      ),
      step(
        'radio-post',
        'Ask the morning crew',
        'They have a drawer full of them. Today’s his last shift.',
        'They’re coming early to give him a framed set.',
        true
      )
    )
  ),
  kitchen: story(
    'The last handful',
    'A child offers a pocketful of seeds for a bowl. How do we make it a fair trade?',
    path(
      step(
        'garden',
        'Read the basil packet',
        'Same crooked little leaves as the market basil. These might grow.',
        'The child wants to know what one handful weighs.'
      ),
      step(
        'desk',
        'Check the scale',
        'Too light to tip the scales. Enough to plant a whole row.',
        'He’ll take his bowl now and run the basil stall in June.',
        true
      )
    ),
    path(
      step(
        'wildlife',
        'Follow a painted lady',
        'It went straight for the nasturtiums. Those are his seeds!',
        'Who’d buy flowers at a soup stall?'
      ),
      step(
        'guest',
        'Pitch a flower border',
        'The gardener wants a ring of colour around the kettle.',
        'The boy wants orange on one side and red on the other. Deal.'
      )
    )
  ),
  workshop: story(
    'A tie by a wing',
    'Two couriers crossed together. A red streak in the finish photo could decide the race.',
    path(
      step(
        'wildlife',
        'Track the red admiral',
        'There goes that stripe again. It has a pair of wings.',
        'Then who triggered the timer?'
      ),
      step(
        'desk',
        'Check the split time',
        'One flash before either wheel got there. A butterfly took first place.',
        'Both riders want silver. I’ll find a very small gold medal.',
        true
      )
    ),
    path(
      step(
        'garden',
        'Inspect the ribbon',
        'A torn strip of red in the poppies. See that frayed end?',
        'The other half might be in a pannier.'
      ),
      step(
        'cargo',
        'Match the torn end',
        'Perfect fit. The two riders tied their bags together for the photo.',
        'They planned a tie all along. Let them share the podium.'
      )
    )
  ),
  observatory: story(
    'The white corner',
    'One corner of the plate is dazzling white. The exhibition opens at sunset.',
    path(
      step(
        'garden',
        'Compare the petals',
        'The daisies have that same little notch at the tip.',
        'Can a petal leave a mark that sharp?'
      ),
      step(
        'desk',
        'Study the silhouette',
        'I can see the veins. It sat right on the glass.',
        'A flower pressed against the stars. Give it the window.',
        true
      )
    ),
    path(
      step(
        'wildlife',
        'Follow the luna moth',
        'Two long tails. I thought they were scratches in the sky.',
        'Check the exposures taken a second apart.'
      ),
      step(
        'cargo',
        'Order the negatives',
        'Wings up, wings down. We caught the whole flight.',
        'Let’s hang them in a row so people can walk the moth across the sky.'
      )
    )
  ),
  'record-shop': story(
    'The sound of blue',
    'A caller asks for “the blue one that disappears”. Nobody wrote down a title.',
    path(
      step(
        'wildlife',
        'Watch the folded wings',
        'Closed, it’s brown. Open, it’s blue. I’ve seen that on a record sleeve.',
        'What did the station call that session?'
      ),
      step(
        'cargo',
        'Read the reel boxes',
        '“Butterfly hour.” Somebody drew a wing across two boxes.',
        'Our caller just named the other side. We’ve got her session.'
      )
    ),
    path(
      step(
        'guest',
        'Check the cassette',
        'This blue label fades where the old pencil marks should be.',
        'Try the studio copy. What can you hear before the cut?'
      ),
      step(
        'desk',
        'Read the channel notes',
        '“Blue boat departing.” The horn fades as it clears the pier.',
        'She used to wave from that boat. She wants the whole goodbye.',
        true
      )
    )
  ),
  'datacenter-1970s': story(
    'The extra passenger',
    'An unlisted card is travelling with the payroll. The last van leaves in ten minutes.',
    path(
      step(
        'garden',
        'Read the windblown card',
        'There’s a date in the corner and green ink all down the edge.',
        'Check the manifest for a colour code.'
      ),
      step(
        'cargo',
        'Find the green batch',
        'Green means staff garden club. The date’s the spring show.',
        'Put it with the driver’s mail. He grew the winning beans.'
      )
    ),
    path(
      step(
        'wildlife',
        'Look for yellow wings',
        'A brimstone! Someone’s drawn its outline on the spare card.',
        'That column of figures could be a date.'
      ),
      step(
        'desk',
        'Read the day code',
        'The first warm day of the year, ten springs in a row.',
        'We’ll file the card with the weather notes. The van can go.',
        true
      )
    )
  ),
  'museum-1960s': story(
    'Above the flood line',
    'The archive needs a caption for the day the river came in. The official log is blank.',
    path(
      step(
        'garden',
        'Gauge the waterline',
        'Mud halfway up those reeds. That’s level with the bottom shelf.',
        'Which ledgers were stored there?'
      ),
      step(
        'cargo',
        'Compare the carbons',
        'The oldest copies are bone dry. Someone moved them in time.',
        'Start the caption with the porters. They carried a whole decade upstairs.'
      )
    ),
    path(
      step(
        'wildlife',
        'Find the blue wings',
        'That long blue body matches a doodle on the flood page.',
        'There’s ink on the back too. Can you make it out?'
      ),
      step(
        'guest',
        'Study the blotter',
        '“Tea for twelve, dry socks for fourteen.” They worked all night.',
        'Fourteen pairs of socks. That says more than a water level ever could.'
      )
    )
  ),
  'museum-1970s': story(
    'The schoolyard census',
    'The class needs real numbers for its first program. The bus is nearly here.',
    path(
      step(
        'garden',
        'Read the lettuce stakes',
        'One, two, ten, eleven. Where did three go?',
        'Try sorting the labels as numbers.'
      ),
      step(
        'desk',
        'Check the sorted list',
        'Three’s right after two now. All the lettuces are present.',
        'Good. I’d hate to explain a missing lettuce to the head teacher.',
        true
      )
    ),
    path(
      step(
        'wildlife',
        'Count the whites',
        'I counted seven butterflies. You counted nine.',
        'We watched for different lengths of time. How do we fix that?'
      ),
      step(
        'guest',
        'Set a counting interval',
        'From the first bus stop to the second. Two minutes exactly.',
        'Seven each this time. Our first program needs a clock.'
      )
    )
  ),
  'museum-1980s': story(
    'A ticket for two',
    'The last ticket has two seats printed on it. Someone has drawn a star over one.',
    path(
      step(
        'garden',
        'Compare the daisy',
        'Count the petals. That star is a flower missing one petal.',
        'Could it be a mark from the animation crew?'
      ),
      step(
        'cargo',
        'Inspect the proofs',
        'The same flower signs the background drawings. Two sisters, two seats.',
        'Leave them together. Their families can sit in the row behind.'
      )
    ),
    path(
      step(
        'wildlife',
        'Study the eyespots',
        'An emperor moth settled on the ticket. There’s powder on the star.',
        'Was that pattern in the film too?'
      ),
      step(
        'desk',
        'Watch the opening',
        'It’s the booth window with a moth looking in. That seat faces the booth.',
        'Then it’s for the projectionist. I’ll take over for one showing.',
        true
      )
    )
  ),
  'museum-1990s': story(
    'The relay race',
    'A class has challenged the coast to a race. Can a message beat the runner to the gate?',
    path(
      step(
        'garden',
        'Trace the blue cable',
        'The spare line runs straight back to the school.',
        'What’s the shortest message we can send?'
      ),
      step(
        'guest',
        'Check the modem light',
        'One dot. They’ve sent two dots back already.',
        'The runner’s still tying his laces. He wants a rematch uphill.'
      )
    ),
    path(
      step(
        'wildlife',
        'Spot the scarlet tail',
        'The red light flew away. We’ve been watching a dragonfly.',
        'How long has the message been waiting?'
      ),
      step(
        'desk',
        'Read the outbox time',
        'It’s still queued. The runner got there three minutes ago.',
        'He’s typing his victory speech on the other end.',
        true
      )
    )
  ),
  'cinder-gate': story(
    'Postage in petals',
    'A child drew a stamp on a letter. The postmaster has to decide if it travels.',
    path(
      step(
        'wildlife',
        'Compare the eyespots',
        'Four painted eyes, just like that peacock butterfly.',
        'The old post office issued a stamp like that. Check the date.'
      ),
      step(
        'desk',
        'Read the cancellation',
        'The ink runs right across the wings. Someone paid for it years ago.',
        'It travels today. The child can keep the penny.',
        true
      )
    ),
    path(
      step(
        'garden',
        'Read the ivy plate',
        'The child copied this address exactly, right down to the missing screw.',
        'That’s the old post office. Who’s the letter for?'
      ),
      step(
        'cargo',
        'Read the salutation',
        '“Dear person who carries letters.” We’re already here.',
        'Then let’s answer it. I’ll draw a stamp for the way back.'
      )
    )
  ),
  tidewatch: story(
    'A length of red line',
    'The pilot left a trail through the reeds. A young deckhand wants to know why.',
    path(
      step(
        'garden',
        'Find the red strand',
        'It’s tied in a bow. Look how low it sits on the stalk.',
        'Low enough for the little boat. Where does the line end?'
      ),
      step(
        'cargo',
        'Inspect the rescue line',
        'The practice rope has the same bow. It marks the end of the course.',
        'The deckhand just grinned. She’s been waiting for her first lesson.'
      )
    ),
    path(
      step(
        'wildlife',
        'Watch the skimmers',
        'They’re hovering behind every knot of red. It’s calm there.',
        'Can you find those sheltered spots on the model?'
      ),
      step(
        'guest',
        'Trace the model shore',
        'Each bow marks a quiet inlet where the pilot used to eat lunch.',
        'The deckhand wants to name the smallest one Sandwich Bay.'
      )
    )
  ),
  'aurora-post': story(
    'A restless nursery',
    'Something wakes the nursery every evening. Even the fish keep time.',
    path(
      step(
        'wildlife',
        'Count the turns',
        'The char turn together every eight seconds. Watch their tails.',
        'What happens on the paper trace?'
      ),
      step(
        'guest',
        'Compare the pulses',
        'A tiny bump just before each turn. The pump starts up.',
        'They know dinner comes after that sound. Clever little things.'
      )
    ),
    path(
      step(
        'garden',
        'Check the seedlings',
        'The new leaves all lean away from the grow lamp.',
        'Something brighter must cross the glass at dusk.'
      ),
      step(
        'desk',
        'Follow the prism light',
        'There it goes. A strip of sunset right across the nursery.',
        'The ridge crew want to call it the shortest day shift in camp.',
        true
      )
    )
  ),
  'storm-orchard': story(
    'The lost row',
    'The new orchard map leaves out a whole strip of land. Who gets to claim it?',
    path(
      step(
        'wildlife',
        'Track the swallowtail',
        'It’s flown the whole strip without leaving the flowers.',
        'Ask the cottage who planted them.'
      ),
      step(
        'radio-post',
        'Call about the flowers',
        'Gran saved that strip for anything with wings.',
        'I’ll put the butterflies down as tenants. Rent due in spring.',
        true
      )
    ),
    path(
      step(
        'garden',
        'Examine the windfalls',
        'There’s a little apple pressed into every third poppy.',
        'Could an old row still be bearing fruit?'
      ),
      step(
        'guest',
        'Check the mill tally',
        'The tiny apples have their own column. School cider, every autumn.',
        'The school gets its row back. Let the children name it.'
      )
    )
  ),
  'star-ferry': story(
    'A table for two',
    'The galley has grown two extra dinners. Nobody on the manifest ordered them.',
    path(
      step(
        'garden',
        'Read the basil labels',
        'Both racks say “relief”. The dates are a flight apart.',
        'Did the relief crew ever get their meal break?'
      ),
      step(
        'desk',
        'Compare the rosters',
        'Two names on both shifts. They’ve worked straight through docking.',
        'We’ll cover the console. They can eat together while it’s hot.',
        true
      )
    ),
    path(
      step(
        'wildlife',
        'Watch the feeding ring',
        'The barbs are waiting under the hatch. Two little portions, twice a day.',
        'What did the last crew call the tanks?'
      ),
      step(
        'cargo',
        'Check the handover',
        '“Port and Starboard, our two hungriest passengers.”',
        'They’ve got their own dinner booking. I’ll let the cook know.'
      )
    )
  ),
  'gaussian-workshop': story(
    'Wings in the wood',
    'A pair of dark wings appears in the chair scan. The family wants to know what’s real.',
    path(
      step(
        'wildlife',
        'Follow the demoiselle',
        'Those dark bands look just like the marks on the backrest.',
        'Can you find them in the next exposure?'
      ),
      step(
        'cargo',
        'Compare the plates',
        'They moved a handspan. A dragonfly sat in for the portrait.',
        'We’ll send both plates. The family just acquired a very small guest.'
      )
    ),
    path(
      step(
        'garden',
        'Trace the fern tips',
        'The fern shadows move. One little wing stays put underneath.',
        'Can the inspection light pick up an edge?'
      ),
      step(
        'guest',
        'Look for a cut edge',
        'There’s a groove. The maker carved a feather into the grain.',
        'Keep that one in the model. It’s his signature.'
      )
    )
  ),
  none: story(
    'The last extra',
    'The closing shot has room for one more performer. Nobody has volunteered.',
    path(
      step(
        'wildlife',
        'Study the hover',
        'Watch the hawk moth. Its whole body hangs still.',
        'Could we give it the close-up?'
      ),
      step(
        'desk',
        'Check the projector',
        'There it is in the beam, bigger than either of us.',
        'Top billing for the moth. We’ll share the second line.',
        true
      )
    ),
    path(
      step(
        'garden',
        'Read the lavender cue',
        'There’s a sprig at the edge of the audience. Who stands there?',
        'The person holding the slate, once the camera starts.'
      ),
      step(
        'guest',
        'Read the slate',
        'The last name is written in chalk on the back. Look, it’s yours.',
        'Then call the take. I’ve waited all summer to step into frame.'
      )
    )
  )
} satisfies Record<JourneyScene['id'], Encounter>
