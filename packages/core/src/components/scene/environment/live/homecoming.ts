import type { JourneyId } from '../environmentTypes'
import { fieldReturns } from './fieldReturns'

export type Decision = 0 | 1
export type Pledge = {
  label: string
  first: string
  last: string
  line: string
  reply: string
  result: string
}
export type ReturnStory = { question: string; options: [Pledge, Pledge] }

function job(label: string, first: string, last: string, line: string, reply: string, result: string): Pledge {
  return { label, first, last, line, reply, result }
}

function returnTo(question: string, one: Pledge, two: Pledge): ReturnStory {
  return { question, options: [one, two] }
}

// A new decision on familiar ground. Only the final, confirmed action earns
// the result. Beat keys are also the physical destinations in the touch story.
export const homecomings: Record<JourneyId, ReturnStory> = {
  kitchen: returnTo(
    'There’s one spare key to the kitchen. Who gets to open up tomorrow?',
    job(
      'Trust the neighbours',
      'show-herbs',
      'start-lamp',
      'What if we hung it from the thyme pot?',
      'I’ll put a light in the window so the first cook can find it.',
      'We left the key with the neighbours. Breakfast is their turn now.'
    ),
    job(
      'Start a night shift',
      'show-jars',
      'start-radio',
      'Look at the times on these labels. Someone’s still cooking at two.',
      'Let’s ask the night crew what time they get off.',
      'The night crew took the key. We keep a place for them at dawn.'
    )
  ),
  retrofutura: returnTo(
    'There’s space on the payroll reel for one correction before the bank closes.',
    job(
      'Pay the trainee first',
      'show-screen',
      'show-tapes',
      'She can’t wait a week for bus fare.',
      'Put her slip at the head of the reel. I’ll initial it.',
      'We fixed the trainee’s pay first. Her green slip starts every audit now.'
    ),
    job(
      'Hold the whole run',
      'show-bay-two',
      'show-panel',
      'Three clocks, three different times. How many shifts did this touch?',
      'I’ll face the supervisor. Keep the ledger open.',
      'We held the run. Both shifts now sign the clock sheet together.'
    )
  ),
  workshop: returnTo(
    'One bike is left on the stand. A novice and a veteran both need it.',
    job(
      'Make a teaching bike',
      'show-tools',
      'start-wheel',
      'The bell still works. Could it mark a gear change?',
      'One ring before the hill. I’ll ride alongside.',
      'The new riders have a teaching bike. We mark each climb with a bell.'
    ),
    job(
      'Keep a rescue bike',
      'show-window',
      'start-lamp',
      'See that last stretch? A flat there means a long walk.',
      'Leave the window lit. I’ll take the late call.',
      'We saved a rescue bike. The last rider gets an escort home.'
    )
  ),
  observatory: returnTo(
    'The dome is free for one hour next month. What would make it worth staying up?',
    job(
      'Host a night by touch',
      'show-moon',
      'start-orrery',
      'I could recognise that crater with my eyes shut.',
      'Let’s put the model low enough for everyone to reach.',
      'We booked a night by touch. Guests lead the tour with their fingertips.'
    ),
    job(
      'Share the eyepiece',
      'show-sky',
      'start-telescope',
      'How often does a child get to choose where we look?',
      'First person through the door gets the wheel.',
      'Our youngest visitor gets the first turn at the telescope.'
    )
  ),
  'record-shop': returnTo(
    'The station offers us the last three minutes of the evening.',
    job(
      'Give the queue a voice',
      'show-bins',
      'start-neon',
      'The people outside know every B-side.',
      'Put the sign on. I’ll take requests from the pavement.',
      'We gave the last slot to the queue. They pick a different DJ every night.'
    ),
    job(
      'Play an unsigned side',
      'show-sleeves',
      'start-turntable',
      'No label. Just a date and this little heart.',
      'Leave a pause at the end in case somebody rings.',
      'We played the unsigned side. Its drummer called and offered us the tapes.'
    )
  ),
  'old-gate': returnTo(
    'The stone has room for one last inscription. Who gets to leave a mark?',
    job(
      'Carve the family sign',
      'show-maps',
      'start-gate',
      'That tiny sun is on every map she kept.',
      'Trace it here. The opening will fill it with daylight.',
      'We kept the family sun above the gate. Children follow it home.'
    ),
    job(
      'Leave a space for learners',
      'show-column',
      'start-gate',
      'The lowest row is still smooth.',
      'Knee height. Whoever learns next can sign it themselves.',
      'The low stone belongs to apprentices now. We left the first mark blank.'
    )
  ),
  'northern-lights': returnTo(
    'The last battery will run one more watch before the lake thaws.',
    job(
      'Photograph the whole crew',
      'show-camera',
      'start-aurora',
      'The keeper’s always behind the lens.',
      'Set the timer. Nobody gets left out this time.',
      'We kept one portrait with the keeper in it. Her copy hangs at the dock.'
    ),
    job(
      'Mark the safe crossing',
      'show-lantern',
      'start-crystals',
      'The blue ice looks like a path from the cabin.',
      'Light the edge. I’ll meet the crossing party here.',
      'We marked the crossing. The couriers now wait for our light.'
    )
  ),
  'star-deck': returnTo(
    'There’s one hour of artificial daylight left on this orbit.',
    job(
      'Give the saplings dawn',
      'show-tree',
      'start-helm',
      'The leaves are turning toward the passage light.',
      'Turn us gently. Those roots only just took.',
      'The trees got their first sunrise. We owe the orchard a turn every orbit.'
    ),
    job(
      'Give the children a sky',
      'show-hole',
      'start-shield',
      'The classroom windows are all on the dark side.',
      'I’ll angle the shield. Watch their faces when it catches.',
      'We sent dawn to the school deck. The class keeps the light timetable now.'
    )
  ),
  'concert-stage': returnTo(
    'The hall will pay for one new cue. Who should be able to follow it?',
    job(
      'Send it through the floor',
      'show-drums',
      'start-sparks',
      'Put your palm on the riser. Can you feel the count?',
      'There. I’ll wait for that fourth tap before we fly.',
      'We made the floor the conductor. The front row feels every entrance.'
    ),
    job(
      'Light the back row',
      'start-smoke',
      'start-lights',
      'The balcony loses our hands in the dark.',
      'Let the haze settle. I can draw the count in light.',
      'We gave the balcony a light cue. The back row starts the encore.'
    )
  ),
  'datacenter-1970s': returnTo(
    'The branch needs a rule for the next two people with the same name.',
    job(
      'Keep both originals',
      'show-cabinets',
      'start-tape',
      'The second card still has a thumbprint on the corner.',
      'Keep them together. Leave the handwriting intact.',
      'We kept both originals. A person checks every duplicate before the tape runs.'
    ),
    job(
      'Change the lookup',
      'show-disk',
      'show-plugboard',
      'Would a street number have caught this?',
      'Try both addresses. I’ll read them back in reverse.',
      'We added an address check. The namesakes have separate records now.'
    )
  ),
  'museum-1960s': returnTo(
    'The family lent us a payslip. They want a say in how we show it.',
    job(
      'Tell the night shift story',
      'show-reader',
      'start-tape',
      'Her hours are punched right down the edge.',
      'Let people hear how long it takes to read one week.',
      'We let visitors hear the hours. The family kept the original slip.'
    ),
    job(
      'Let visitors check the sum',
      'show-cpu',
      'show-printer',
      'Here’s the overtime rate in pencil.',
      'Cover the total. We’ll let the school group work it out.',
      'We built a pay puzzle. The workers’ names stay private.'
    )
  ),
  'museum-1970s': returnTo(
    'The school can borrow one demonstration. What gets everyone a turn?',
    job(
      'Pair up at the switches',
      'show-apple',
      'start-altair',
      'One child could call the pattern.',
      'And the next could enter it. We swap after every row.',
      'We lent out a pairs game. The quietest pupil now calls the first pattern.'
    ),
    job(
      'Make a human computer',
      'show-vax',
      'show-cray',
      'What if the whole class became the machine?',
      'Pass one number along each row. I’ll be the clock.',
      'The class performs its own calculation. Everyone has a part.'
    )
  ),
  'museum-1980s': returnTo(
    'The twins have one spare frame for the exhibition. What should go in it?',
    job(
      'Hide a new clue',
      'show-c64',
      'start-amiga',
      'Could we hide a paw print in the title?',
      'Make it blink just once. Let the front row tell the rest.',
      'We hid a blinking paw print. The twins keep a list of who finds it.'
    ),
    job(
      'Share the credit',
      'show-microvax',
      'show-mac',
      'Only one name fits in the old title box.',
      'Let’s split the frame down the middle. One signature each.',
      'Both sisters signed the title. The museum now credits the pair.'
    )
  ),
  'museum-1990s': returnTo(
    'Two schools want to keep in touch. Their computer hours barely overlap.',
    job(
      'Share a daily minute',
      'show-next',
      'start-imac',
      'There’s sixty seconds between their bells.',
      'Enough for one question if we take turns asking.',
      'We set a daily minute. The classes alternate who asks the question.'
    ),
    job(
      'Send a travelling diary',
      'show-thinkpad',
      'show-pentium',
      'Look how many drawings fit on one disk.',
      'Leave half the space empty. They can finish the story.',
      'Our diary travels between schools. Each class finishes the other’s drawings.'
    )
  ),
  'cinder-gate': returnTo(
    'At dawn the courier needs a way to find the unnumbered houses.',
    job(
      'Hang a lantern code',
      'show-lantern',
      'start-searchlight',
      'One flash for each family?',
      'Two for the last house. It sits behind the wall.',
      'We gave the courier a lantern code. The last house gets two flashes.'
    ),
    job(
      'Draw a water map',
      'show-aqueduct',
      'show-arch',
      'The water runs past every doorstep.',
      'Count the arches from here. Even the youngest messenger can do it.',
      'We marked a route by the water. The children teach it to new couriers.'
    )
  ),
  tidewatch: returnTo(
    'The harbour needs a signal the whole crew can recognise in a squall.',
    job(
      'Keep a listening watch',
      'show-life-ring',
      'show-boathouse',
      'The shed carries a whisper right across the water.',
      'I’ll take first watch. Answer from the far end.',
      'The boathouse has a listening watch. We always answer in pairs.'
    ),
    job(
      'Teach a light signal',
      'show-windsock',
      'start-searchlight',
      'I can see that strip of cloth even in spray.',
      'Follow the gust with the beam. Twice for a safe landing.',
      'We taught the crew a double flash. It means the landing is clear.'
    )
  ),
  'aurora-post': returnTo(
    'The next storm will cut the post off. What do we leave the relief team?',
    job(
      'Leave a trail of light',
      'show-ice-basin',
      'start-searchlight',
      'The basin throws the beam all the way up the slope.',
      'Keep it low. I’ll walk back and check each bend.',
      'We left a low light trail. The relief crew can find the post in snow.'
    ),
    job(
      'Prepare a welcome kit',
      'show-field-case',
      'show-lodge',
      'There’s room for two cups beside the instruments.',
      'Put them by the door. I know how cold that first hour is.',
      'We made the lodge a warming stop. Two cups wait inside the door.'
    )
  ),
  'storm-orchard': returnTo(
    'Gran wants to run next year’s harvest herself. What can she do from her chair?',
    job(
      'Give Gran the signal',
      'show-coil',
      'start-searchlight',
      'That wire will reach her porch.',
      'Give her the switch. We start when she says so.',
      'Gran calls the start now. We wait for her light every harvest.'
    ),
    job(
      'Build a tasting panel',
      'show-pear-tree',
      'show-windmill',
      'She can tell which row a pear came from.',
      'I’ll bring a basket from each row and hide the labels.',
      'We made Gran the first taster. Her favourite row goes to the school.'
    )
  ),
  'star-ferry': returnTo(
    'We have one unused training slot before the next departure.',
    job(
      'Let a passenger land',
      'show-airlock',
      'show-landing-pad',
      'Nobody ever shows a passenger how the landing feels.',
      'Give them the practice chair. I’ll play the nervous one.',
      'Passengers get a practice landing. We saved the first seat for a child.'
    ),
    job(
      'Rehearse a rescue call',
      'show-dish',
      'start-searchlight',
      'There’s a gap between the call and the echo.',
      'I can fit a distress code in there. Watch the beam.',
      'We made room for a rescue call. Every crew tests it before departure.'
    )
  ),
  'gaussian-workshop': returnTo(
    'The family wants one more view of the chair. Where should we stand?',
    job(
      'Take a child’s view',
      'show-measure',
      'show-armchair',
      'This mark is exactly the height of the arm.',
      'That’s where a child would lean to hear a story.',
      'We kept a child’s view. The family can see the worn spot up close.'
    ),
    job(
      'Show how it was made',
      'show-plant',
      'show-drill',
      'The leaves cast the same pattern as the holes.',
      'Let’s line them up. I want to see the maker’s trick.',
      'We saved the maker’s pattern. The workshop uses it to teach repairs.'
    )
  ),
  none: returnTo(
    'The audience wants to join the last shot. Who should make the first move?',
    job(
      'Invite a volunteer',
      'wave',
      'bow',
      'Someone in the front row just copied me.',
      'Let them have the stage. I’ll take a bow and step aside.',
      'We handed the scene to a volunteer. They lead the next rehearsal.'
    ),
    job(
      'Start a silent chorus',
      'clap',
      'wave',
      'They can see my hands from the very back.',
      'Give them a slow count. I’ll pass it down the row.',
      'We taught the room a silent wave. The back row sends it back.'
    )
  )
}

export function nextAct(id: JourneyId, away: boolean): ReturnStory {
  return away ? fieldReturns[id] : homecomings[id]
}
