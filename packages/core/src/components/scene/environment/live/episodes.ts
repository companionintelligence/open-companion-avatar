import { workSite } from './exchangePlay'
import { surveys, grade, stalls } from './places'
import { encounters } from './guests'
import { bedsFor, habitats } from './planting'
import { wildlife } from './wildlife'
import { fieldStories } from './fieldStories'
import type { Action } from '@ci-avatar/engine/walk'
import type { DioramaId, JourneyId } from '../environmentTypes'
import type { SceneSpec } from '../scenes/sceneSpec'

import { homecomings, type Decision } from './homecoming'
export * from './homecoming'

// Three beats at home, three in the field and two on return. A fork changes the
// investigation, the order of the field work and the fate of the people involved.
type Route = [decision: string, investigate: string, test: string, discovery: string, ending: string]
type Episode = {
  title: string
  first: string
  dilemma: string
  routes: [Route, Route]
  place: string
  terrain: DioramaId
  cargo: string
}
function play(
  title: string,
  first: string,
  dilemma: string,
  a: Route,
  b: Route,
  place: string,
  terrain: DioramaId,
  cargo: string
): Episode {
  return { title, first, dilemma, routes: [a, b], place, terrain, cargo }
}
export const episodes: Record<JourneyId, Episode> = {
  'old-gate': play(
    'The names under the arch',
    'start-gate',
    'The restored arch gets one plaque at sunrise. Lena’s grandmother worked here, but only the foreman is named.',
    [
      'Trace the family mark',
      'show-maps',
      'show-column',
      'A tiny swallow links the family plot on the map to the lowest stone. A second wing is missing.',
      'Lena reunites the two wings and reads out her grandmother’s name. The families take turns reading the rest.'
    ],
    [
      'Count the chisels',
      'show-column',
      'show-maps',
      'Four different chisel widths match the marks of four apprentices. Their workshop lies beyond the ruined wall.',
      'Arthur adds all four apprentices to the dedication. Lena invites the new class to carve its own maker’s mark.'
    ],
    'Mason’s court',
    'cinder-gate',
    'Stone rubbings'
  ),
  'northern-lights': play(
    'The last lantern keeper',
    'start-aurora',
    'The lake post closes at dawn. Erik has a single exposure left to honour the keeper who lit the winter trail.',
    [
      'Gather the night shift',
      'show-camera',
      'start-crystals',
      'In the ice reflection Erik counts six faces and an empty space behind the camera. The keeper always took the picture.',
      'A timer gets the keeper into her first group portrait. Erik saves a print for every cabin.'
    ],
    [
      'Trace her route',
      'show-lantern',
      'show-camera',
      'The lanterns form a dotted line to an unmarked cabin. The keeper carried mail there through every winter.',
      'Ruby gives the keeper a print of her route. The last envelope comes back signed by the whole valley.'
    ],
    'Lantern camp',
    'aurora-post',
    'Exposure plates'
  ),
  'star-deck': play(
    'A tree between orbits',
    'start-helm',
    'The ship has room for one new growing bed. Tess promised fruit to the old crew and a garden to the children.',
    [
      'Keep the old orchard',
      'show-tree',
      'start-shield',
      'A graft on the ship’s tree carries the number of the orchard that was flooded before launch.',
      'Tess grows a cutting from the lost orchard. The first apple goes to the oldest passenger, who saved the graft.'
    ],
    [
      'Give the class a plot',
      'show-hole',
      'show-tree',
      'The moving ring shadow leaves a bright patch at child height. Small footprints stop at the glass.',
      'Oscar lowers the growing bed. The first class votes to share each harvest with the night crew.'
    ],
    'Orbital nursery',
    'star-ferry',
    'Seed trays'
  ),
  'concert-stage': play(
    'A count you can see',
    'start-lights',
    'Jo’s father used to count her in from the wings. He can’t hear the opening cue any more, and tonight she runs the show.',
    [
      'Let him feel the beat',
      'show-drums',
      'start-sparks',
      'The kick travels through the riser to one loose board. Jo remembers her father tapping there with his heel.',
      'Jo’s father feels the count through the boards and taps it back. Simon gives him the opening cue again.'
    ],
    [
      'Paint the count',
      'start-smoke',
      'show-drums',
      'The lights cut clean bars in the mist. A pencilled four on the drum marks the pause Jo always rushed.',
      'Four bands of light cross the mist. Jo waits through the pause and catches her father signing “perfect”.'
    ],
    'Riverside amphitheatre',
    'storm-orchard',
    'Cue sheets'
  ),
  kitchen: play(
    'The thirteenth bowl',
    'start-stove',
    'The last seat was for Nell’s dad. Now the entire night crew is coming.',
    [
      'Stretch the broth',
      'show-herbs',
      'show-jars',
      'The jar holds seeds from Dad’s first allotment. Nell refuses to cook the last handful.',
      'The crew trade their bread for broth. Nell saves the seeds for a community garden.'
    ],
    [
      'Call the market',
      'start-radio',
      'start-lamp',
      'A grower has bruised pears to spare. He’ll swap them for a hot meal after his shift.',
      'The grower takes the spare chair. Nell writes his name on Dad’s old place card.'
    ],
    'Lantern market',
    'storm-orchard',
    'Last harvest'
  ),
  workshop: play(
    'The borrowed mile',
    'start-bicycle',
    'The click repeats every revolution. A second rider has missed the start.',
    [
      'Trace the wheel',
      'start-wheel',
      'show-tools',
      'A loose reflector bears Lee’s old courier number. Someone kept the first bike.',
      'Lee leads the ride on the rebuilt wheel. The old reflector rides on the rescue bike.'
    ],
    [
      'Find the rider',
      'show-window',
      'start-lamp',
      'A rider outside has been waiting for someone to ask for help. The delivery can wait.',
      'Two late couriers finish side by side. Theo starts an evening repair class.'
    ],
    'Relay depot',
    'tidewatch',
    'Courier panniers'
  ),
  observatory: play(
    'One clear minute',
    'start-telescope',
    'An unexplained streak crosses Finn’s only clean frame. The gap in the clouds is closing.',
    [
      'Track the streak',
      'start-orrery',
      'show-sky',
      'Its arc runs against the stars. A second camera by the lake caught the same flash.',
      'The two frames reveal a meteor breaking up. Finn credits the night watch on the print.'
    ],
    [
      'Keep the foreground',
      'start-lantern',
      'show-moon',
      'A pale wing breaks the moon’s edge. Finn recognises the owl from his first ruined exposure.',
      'Iris hangs the two owl pictures nine years apart. The accidental frame gets the centre wall.'
    ],
    'Lake exposure station',
    'aurora-post',
    'Glass negatives'
  ),
  'record-shop': play(
    'Side B at midnight',
    'start-turntable',
    'Liv recognises a laugh under the hiss. The opening track may be a family recording.',
    [
      'Trace the sleeve',
      'show-sleeves',
      'show-bins',
      'A rent receipt dates the recording to the day Felix’s mother got the keys.',
      'The family keeps the recording private. Liv opens with the sound of the shop door instead.'
    ],
    [
      'Check the sound',
      'show-loudspeakers',
      'start-neon',
      'The hiss is rain on the roof. A former shop assistant calls in from the pier.',
      'With the assistant’s blessing Liv airs her introduction. A caller remembers the very first sale.'
    ],
    'Harbour broadcast yard',
    'tidewatch',
    'Station reels'
  ),
  retrofutura: play(
    'The unclaimed night shift',
    'show-panel',
    'The job number is Sol’s. The shift signature belongs to someone who retired years ago.',
    [
      'Check the reels',
      'show-tapes',
      'show-screen',
      'The header is a training copy. June recognises the initials of the woman who taught her.',
      'The morning crew keep the exercise and put the trainer’s name back on it.'
    ],
    [
      'Trace the operator',
      'show-bay-two',
      'show-panel',
      'Two bays share an old shift stamp. A pencilled log survives off site.',
      'Sol reconciles both logs. Nobody loses a shift and the crew sign their own work from now on.'
    ],
    'Night dispatch annex',
    'aurora-post',
    'Shift ledgers'
  ),
  'datacenter-1970s': play(
    'The Friday cutoff',
    'start-tape',
    'Ben spots two copies of his father’s employee number. One deck must stay off the run.',
    [
      'Follow the disk',
      'show-disk',
      'show-ramac',
      'A transfer between branches left a duplicate index. The old deck is still in transit.',
      'The branches reconcile the index. Ben gives his father the punched card that started the search.'
    ],
    [
      'Follow the wiring',
      'show-plugboard',
      'show-cabinets',
      'A pencilled jumper diagram points to a rehearsal run in the backup store.',
      'Ben labels the rehearsal deck in red. Payroll leaves on the last van.'
    ],
    'Mountain records depot',
    'storm-orchard',
    'Payroll manifests'
  ),
  'museum-1960s': play(
    'A name in column eight',
    'show-reader',
    'One wage slip is missing. A torn card still carries the edge of a handwritten name.',
    [
      'Follow the paper',
      'show-printer',
      'show-cpu',
      'The next line is indented by a single column. Ben knows where the duplicate forms went.',
      'A proof sheet clears the clerk. The exhibit finally names the night typist.'
    ],
    [
      'Follow the tape',
      'start-tape',
      'show-printer',
      'A tally on the reel is one higher than the printed total. The last page was filed separately.',
      'June reunites the last page with its ledger. The typist’s daughter gets a copy.'
    ],
    'River archive',
    'tidewatch',
    'Carbon copies'
  ),
  'museum-1970s': play(
    'A classroom of thirty',
    'start-altair',
    'Tom has one machine, thirty students and one afternoon before the school board votes.',
    [
      'Share a terminal',
      'show-vax',
      'show-cray',
      'The campus can spare a night slot. Several families depend on the last bus.',
      'The school opens a daytime terminal room. Tom keeps the night slot for parents.'
    ],
    [
      'Build a club',
      'show-apple',
      'show-vax',
      'A parent offers a workbench if the students teach the adults too.',
      'The club writes its first timetable by hand. A parent signs up as student number thirty-one.'
    ],
    'School assembly court',
    'storm-orchard',
    'School kits'
  ),
  'museum-1980s': play(
    'The missing frame',
    'start-amiga',
    'Rose’s exhibition opens tomorrow. The title jumps where her sister’s credit should be.',
    [
      'Rebuild the pixels',
      'show-c64',
      'show-mac',
      'A thumbnail in the layout shows two signatures under the final frame.',
      'Rose restores both signatures and leaves the original jump visible beside the repair.'
    ],
    [
      'Recover the master',
      'show-microvax',
      'show-c64',
      'The archive has one extra frame under a different surname. Rose recognises the date.',
      'The restored title holds for an extra beat. Rose’s sister opens the exhibition.'
    ],
    'Open-air cinema',
    'cinder-gate',
    'Animation proofs'
  ),
  'museum-1990s': play(
    'When the line went quiet',
    'start-imac',
    'The classroom’s first message never arrived. A reply was printed on the same afternoon.',
    [
      'Trace the network',
      'show-next',
      'show-pentium',
      'The address was correct. A school across the water kept its own copy of the exchange.',
      'Sol pairs the printouts. Both schools see the conversation together for the first time.'
    ],
    [
      'Find the traveller',
      'show-thinkpad',
      'show-next',
      'The teacher wrote the reply on the bus. The outbox survived on a disk in the field kit.',
      'The class sends a new greeting with the original date. Their teacher replies from the reunion.'
    ],
    'Coastal relay',
    'tidewatch',
    'Classroom disks'
  ),
  'gaussian-workshop': play(
    'A chair made of light',
    'show-armchair',
    'Rose needs a faithful scan for someone who cannot visit. A familiar scratch has disappeared.',
    [
      'Measure the edge',
      'show-measure',
      'show-drill',
      'The scan smoothed the worn armrest into the wall. A side view could restore the cut.',
      'A second angle recovers the height marks. Rose sends the family a measured reconstruction.'
    ],
    [
      'Study the shadows',
      'show-plant',
      'show-measure',
      'A moving leaf covered the scratch in half the views. An older daylight plate survives.',
      'The old plate reveals a carved date. Rose keeps the leaf shadow as a second exposure.'
    ],
    'Daylight capture court',
    'storm-orchard',
    'Reference plates'
  ),
  none: play(
    'Without a word',
    'wave',
    'Rose calls cut. The same gesture could be a welcome or the last goodbye.',
    [
      'Play a reunion',
      'clap',
      'bow',
      'The projectionist finds a reel of people meeting the last boat. The lead never turns around.',
      'The new ending waits for a return wave. A child in the audience supplies it.'
    ],
    [
      'Play a departure',
      'bow',
      'wave',
      'An unfinished reel shows a figure waiting after the boat leaves. Rose holds the final shot.',
      'The screen fades after the empty platform. The audience stays for the entire silence.'
    ],
    'Woodland screening court',
    'cinder-gate',
    'Silent film cans'
  ),
  'cinder-gate': play(
    'Nine years in transit',
    'start-receiver',
    'The letter returns with a second fold. Bea’s father always folded once.',
    [
      'Follow the postmark',
      'show-lantern',
      'show-aqueduct',
      'A courier scratched the same date into the arch. A second letter was sent in reply.',
      'Bea finds her own childhood reply. This time she puts a return address on it.'
    ],
    [
      'Follow the bird',
      'show-arch',
      'start-searchlight',
      'The bird circles the old crossing twice. Tal remembers a courier who carried news for both shores.',
      'Both shores answer the light. Bea leaves the gate open for other lost letters.'
    ],
    'Far bank sorting yard',
    'cinder-gate',
    'Undelivered letters'
  ),
  tidewatch: play(
    'One boat short',
    'start-receiver',
    'The skiff returns empty. A second flash comes from beyond the channel.',
    [
      'Search the shore',
      'show-life-ring',
      'show-boathouse',
      'A spare line is missing. The pilot is helping a stranded crew across the sandbar.',
      'The line holds. Both crews reach the slip and Kit finally hands the lamp to the pilot.'
    ],
    [
      'Answer the flash',
      'show-windsock',
      'start-searchlight',
      'Three short flashes repeat in the lee. Iona recognises the old tug’s private signal.',
      'The tug answers and escorts the last crossing home. Iona logs both names.'
    ],
    'Outer breakwater',
    'tidewatch',
    'Rescue line'
  ),
  'aurora-post': play(
    'Under the blue ice',
    'start-receiver',
    'A fourth line of light appears where Bram’s mother cut only three facets.',
    [
      'Trace the cut',
      'show-field-case',
      'show-lodge',
      'A note describes a second prism cached above the winter line. The two were made together.',
      'The prisms reunite. Bram sees his mother’s initials projected on the snow.'
    ],
    [
      'Map the echo',
      'show-ice-basin',
      'start-searchlight',
      'The fourth line follows a buried ridge. Suri finds an earlier survey crest under the snow.',
      'The echo maps a route round the fracture. Suri names the pass for the first survey team.'
    ],
    'Upper glacier camp',
    'aurora-post',
    'Survey prisms'
  ),
  'storm-orchard': play(
    'One dark window',
    'start-receiver',
    'The whole orchard lights up except Gran’s window. Jun promised she could watch from home.',
    [
      'Trace the winding',
      'show-coil',
      'show-windmill',
      'A second spool is marked with Gran’s thumbprint. She planned a branch for the old cottages.',
      'Gran sees every cottage light in sequence. She asks Jun to run the harvest next year.'
    ],
    [
      'Send a sign',
      'show-pear-tree',
      'start-searchlight',
      'The tree hides the path from Gran’s chair. Oren finds a reflector in the tool store.',
      'A reflection reaches the window. Gran taps twice on the glass and the pickers answer.'
    ],
    'Hilltop pressing yard',
    'storm-orchard',
    'Spare windings'
  ),
  'star-ferry': play(
    'A second transponder',
    'start-receiver',
    'One ferry locks on. Two call signs answer. There is no charge for another jump.',
    [
      'Read the manifest',
      'show-landing-pad',
      'show-airlock',
      'The second signal belongs to an unlisted lifeboat. Ada knows who signed it out.',
      'The ferry brings the boat in tow. Ada adds the missing passengers to the manifest by hand.'
    ],
    [
      'Triangulate',
      'show-dish',
      'start-searchlight',
      'The second signal is older by exactly one orbit. Rafi hears his own voice in the delay.',
      'Rafi cancels the echo. The ferry docks on its last reserves and the crew keep the recording.'
    ],
    'Transfer ring',
    'star-ferry',
    'Flight recorders'
  )
}

export type JourneyScene = SceneSpec & { id: JourneyId }
export const hasJourney = (scene: SceneSpec): scene is JourneyScene => Object.hasOwn(episodes, scene.id)

export const journeyLength = 8
export type Progress = {
  resolution?: Decision
  guest?: 'asked' | 0 | 1
  step: number
  choice?: 0 | 1
  plan?: 0 | 1
  away: boolean
}
export const beginning = (): Progress => ({ step: 0, away: false })
export function validProgress(p: Progress) {
  return (
    p &&
    typeof p.away === 'boolean' &&
    Number.isInteger(p.step) &&
    p.step >= 0 &&
    p.step <= journeyLength &&
    (p.resolution === undefined ? p.step <= 6 : p.step >= 6 && (p.resolution === 0 || p.resolution === 1)) &&
    (p.guest === undefined || p.guest === 'asked' || p.guest === 0 || p.guest === 1) &&
    (p.plan === undefined || (p.step >= 4 && (p.plan === 0 || p.plan === 1))) &&
    (p.choice === 0 || p.choice === 1 || (p.choice === undefined && p.step <= 1))
  )
}
export function chapter(id: JourneyId, p: Progress) {
  const e = episodes[id]
  const branch = e.routes[p.choice ?? 0]
  const field = fieldStories[id]
  const tasks = ['start-desk', p.choice ? 'show-cargo' : 'start-radio-post']
  const plans = [station[id][1], p.choice ? 'Inspect the ' + e.cargo.toLowerCase() : field.contact]
  const assignment = p.step === 4 && p.away && p.plan === undefined
  const returnStory = homecomings[id]
  const promise = p.resolution === undefined ? undefined : returnStory.options[p.resolution]
  const homeFork = p.step === 6 && !p.away && !promise
  const returnTasks = returnStory.options.map((task) => task.first)
  const sequence = [
    e.first,
    branch[1],
    branch[2],
    p.choice ? 'start-radio-post' : 'show-cargo',
    tasks[p.plan ?? p.choice ?? 0],
    'start-beacon',
    promise?.first,
    promise?.last
  ]
  const fork = p.step === 1 && p.choice === undefined
  const travel = p.step < journeyLength && (p.step >= 3 && p.step < 6) !== p.away
  const target = fork || travel ? undefined : sequence[p.step]
  const discovery = p.plan === undefined ? '' : p.plan === 0 ? field.bench : field.outreach
  const encounter = encounters[id]
  const outcome = p.guest === 0 || p.guest === 1 ? encounter.options[p.guest][3] : ''
  const narrative =
    p.step === journeyLength
      ? promise?.result
      : p.step === 7
        ? promise?.line
        : p.step === 6
          ? branch[4]
          : p.step === 5 && discovery
            ? discovery
            : p.step === 4
              ? field.hook
              : p.step >= 3
                ? branch[3]
                : p.step >= 1
                  ? e.dilemma
                  : ''
  return {
    episode: e,
    promise,
    homeFork,
    returnStory,
    returnTasks,
    encounter,
    outcome,
    fork,
    assignment,
    plans,
    tasks,
    discovery,
    target,
    narrative,
    travel,
    route: p.choice === undefined ? undefined : branch[0]
  }
}
export function completedKey(action: Action) {
  switch (action.do) {
    case 'use':
      return (action.on ? 'start-' : 'stop-') + action.what
    case 'show':
      return 'show-' + action.what
    case 'perform':
      return action.move
    case 'fetch':
      return 'put-' + action.what + '-' + action.to
  }
}
export function advance(id: JourneyId, p: Progress, action: Action): Progress {
  const { episode, fork, assignment, tasks, travel, target, homeFork, returnTasks } = chapter(id, p)
  const key = completedKey(action)
  if (p.away && key === 'start-guest' && p.guest === undefined) return { ...p, guest: 'asked' }
  if (!key || travel || p.step >= journeyLength) return p
  if (homeFork) {
    const resolution = returnTasks.indexOf(key)
    if (resolution === 0 || resolution === 1) return { ...p, resolution, step: 7 }
  }
  if (assignment) {
    const plan = tasks.indexOf(key)
    if (plan === 0 || plan === 1) return { ...p, plan, step: 5 }
  }
  if (fork) {
    const choice = episode.routes.findIndex((r) => r[1] === key)
    if (choice === 0 || choice === 1) return { ...p, step: 2, choice }
  }
  return key === target ? { ...p, step: p.step + 1 } : p
}

const station: Record<JourneyId, [string, string, string]> = {
  'old-gate': ['Drawing table', 'Align the rubbings', 'The two torn edges join to make a swallow in flight.'],
  'northern-lights': ['Contact printer', 'Print the lake plate', 'A row of lanterns crosses the bottom of the print.'],
  'star-deck': ['Growth monitor', 'Check the light map', 'The brightest strip moves with the shadow of the rings.'],
  'concert-stage': ['Lighting console', 'Rehearse the count', 'Four lamps follow the count and hold for one breath.'],
  kitchen: ['Market scales', 'Weigh the harvest', 'Two baskets make thirteen portions with a little left for seed.'],
  workshop: ['Race clock', 'Start the race clock', 'Both riders are still inside the cutoff.'],
  observatory: ['Plate viewer', 'Illuminate the negative', 'A second exposure appears at the edge of the plate.'],
  'record-shop': ['Mixing desk', 'Cue the aircheck', 'Behind the rain you can hear a key turn in the shop door.'],
  retrofutura: ['Shift clock', 'Check the time stamp', 'Two signatures share the same minute.'],
  'datacenter-1970s': [
    'Verification desk',
    'Compare the manifests',
    'The rehearsal deck has a different batch number.'
  ],
  'museum-1960s': [
    'Light table',
    'Backlight the carbon copy',
    'The faintest line runs across the bottom of the sheet.'
  ],
  'museum-1970s': ['Club terminal', 'Test the class login', 'Thirty initials fit, with room for one more.'],
  'museum-1980s': ['Preview monitor', 'Run the final frame', 'The title holds long enough for two signatures.'],
  'museum-1990s': ['Dial-up terminal', 'Check the outbox', 'An old message is waiting for a connection.'],
  'gaussian-workshop': ['Work lamp', 'Rake light across the plate', 'The scratch casts a thin shadow from this angle.'],
  none: ['Projector', 'Roll the last reel', 'A hand is still raised when the picture cuts.'],
  'cinder-gate': ['Postal counter', 'Read the watermark', 'Two sheets bear the very same mark.'],
  tidewatch: ['Rescue winch', 'Test the winch', 'The line goes taut. Someone has tied off the far end.'],
  'aurora-post': ['Prism bench', 'Align the prism', 'A narrow fourth line runs beneath the others.'],
  'storm-orchard': ['Winding bench', 'Power the spare spool', 'The cottages are on a separate winding.'],
  'star-ferry': [
    'Manifest terminal',
    'Resolve the call signs',
    'A small rescue craft shares the ferry’s departure time.'
  ]
}
export function fieldScene(id: JourneyId): JourneyScene {
  const e = episodes[id]
  const { side, counter: work, summit: tower, crest, bend } = surveys[id]
  const booths = stalls(id)
  const fieldHeight = (x: number, z: number) => grade(id, x, z)
  const field = fieldStories[id]
  const [desk, on, clue] = station[id]

  const cargo = side * (3.54 + bend * 0.51)
  const post = -side * (5.64 - 0.64 * bend)

  const planting = bedsFor(id)
  const focus = planting[0]
  const animal = wildlife[id]
  const tank = animal.kind === 'fish'
  const stand = { x: focus.x - Math.sign(focus.x) * 1.08, z: focus.z + 0.18 }
  const { label, line } = habitats[id]
  const host = encounters[id]
  const gx = -side * Math.min(3.62 - 0.12 * bend, Math.abs(post) - 1.93),
    gz = 1.58
  const terrain = { x: -side * 0.6, z: 5.1, yaw: 0 }
  return {
    id,
    label: e.place,
    about: e.title,
    room: true,
    softShadow: true,
    floorHeight: fieldHeight,
    look: {
      cameraDistance: 4.95,
      portraitCameraDistance: 6.5,
      cameraTargetDrop: 0.04,
      portraitCameraTargetDrop: 0.2,
      iblIntensity: 0.085,
      rigScale: 0.36
    },
    stage: {
      start: terrain,
      floor: {
        bounds: [
          [
            { x: -14, z: -18 },
            { x: 14, z: -18 },
            { x: 14, z: 11 },
            { x: -14, z: 11 }
          ]
        ],
        objects: [
          ...booths.map(([x, z]) => [
            { x: x - 1.49, z: z - 0.66 },
            { x: x + 1.49, z: z - 0.66 },
            { x: x + 1.49, z: z + 0.61 },
            { x: x - 1.49, z: z + 0.61 }
          ]),
          // Keep the service aisle behind the guest clear of other walkers.
          [
            { x: gx - 0.86, z: gz - 2.2 },
            { x: gx + 0.86, z: gz - 2.2 },
            { x: gx + 0.86, z: gz + 0.45 },
            { x: gx - 0.86, z: gz + 0.45 }
          ]
        ],
        circles: [
          { x: cargo, z: 1, radius: 0.8 },
          { x: post, z: -1, radius: 0.58 },
          { x: tower, z: -13, radius: 0.55 },
          ...planting.map(({ x, z, radius }) => ({ x, z, radius })),
          { ...workSite(gx), radius: 0.27 }
        ]
      },
      things: [
        {
          id: 'cargo',
          label: e.cargo,
          words: [e.cargo.toLowerCase(), 'evidence', 'cargo'],
          at: [cargo, 0.86, 1],
          size: [1.55, 1.76, 1.55],
          stand: { x: cargo, z: 2.35 },
          line: field.hook,
          lineOnArrival: true
        },
        {
          id: 'radio-post',
          label: 'Relay radio',
          words: ['relay radio', 'radio', 'transmitter'],
          at: [post, 0.88, -1],
          size: [0.9, 1.67, 0.85],
          stand: { x: post, z: -0.025 },
          line: field.contact + ' on this channel.',
          use: {
            on: field.contact,
            off: 'Silence the radio',
            hand: [post, 1, -0.61],
            line: 'The relay answers with two pulses.'
          }
        },
        {
          id: 'beacon',
          label: field.device,
          words: [field.device.toLowerCase(), 'signal tower', 'tower', 'beacon'],
          at: [tower, crest + 1.3, -13],
          size: [1.1, 3.4, 1.1],
          stand: { x: tower, z: -12.02 },
          line: field.device + ' controls the ' + surveys[id].structure.toLowerCase() + '.',
          use: {
            on: field.finish,
            off: 'Reset the ' + field.device.toLowerCase(),
            hand: [tower, 0.98, -12.56],
            line: field.device + ' is running.'
          }
        },
        {
          id: 'desk',
          label: desk,
          words: ['desk', desk.toLowerCase(), 'counter'],
          at: [work, fieldHeight(work, -4) + 1, -4],
          size: [2.8, 1.94, 1.2],
          stand: { x: work, z: -2.86 },
          line: 'The ' + desk.toLowerCase() + ' is ready to use.',
          use: {
            on,
            off: 'Switch off the ' + desk.toLowerCase(),
            hand: [work, 1.14, -3.44],
            line: clue
          }
        },
        {
          id: 'overlook',
          label: 'West overlook',
          words: ['overlook', 'view'],
          at: [-14.55, crest + 1.2, -15],
          size: [2, 2.4, 3],
          stand: { x: -12.4, z: -15 },
          line: 'From here you can see both terraces of ' + e.place + '.',
          lineOnArrival: true
        },
        {
          id: 'guest',
          label: host.object,
          words: [host.object.toLowerCase(), host.person.name.toLowerCase() + '’s station'],
          at: [gx, 1, gz],
          size: [1.65, 1.44, 0.88],
          stand: { x: gx, z: gz + 1.05 },
          line: host.person.name + ' is waiting at the ' + host.object.toLowerCase() + '. ' + host.question,
          use: {
            on: host.action,
            off: 'Reset the ' + host.object.toLowerCase(),
            hand: [gx, 1.03, gz + 0.36],
            line: host.action + '.'
          }
        },
        {
          id: 'garden',
          label,
          words: [label.toLowerCase(), focus.plant, 'garden', 'plants'],
          at: [focus.x, tank ? 0.94 : 0.52, focus.z],
          size: [1.18, tank ? 0.84 : 1.04, 1.18],
          stand,
          line,
          lineOnArrival: true
        },
        {
          id: 'wildlife',
          label: animal.label,
          words: [animal.label.toLowerCase(), animal.kind, 'wildlife', 'animals'],
          at: [focus.x, tank ? 0.26 : 1.31, focus.z],
          size: [1.18, 0.51, 1.18],
          stand,
          line: animal.line,
          lineOnArrival: true
        }
      ],
      seats: []
    }
  }
}
