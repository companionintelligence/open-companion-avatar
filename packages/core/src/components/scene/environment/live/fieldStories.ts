import type { JourneyId } from '../environmentTypes'

// These are authored facts, not generated outcomes. A discovery only enters
// dialogue once its corresponding action has actually finished.
type FieldStory = {
  device: string
  finish: string
  contact: string
  hook: string
  bench: string
  outreach: string
}
function scene(
  device: string,
  finish: string,
  contact: string,
  hook: string,
  bench: string,
  outreach: string
): FieldStory {
  return { device, finish, contact, hook, bench, outreach }
}
export const fieldStories: Record<JourneyId, FieldStory> = {
  'old-gate': scene(
    'Return arch',
    'Reveal the dedication',
    'Call the stonemasons',
    'The oldest rubbing is folded round a smaller one. Lena can feel the outline of a wing through both sheets.',
    'Lena turns one rubbing over. The wing joins a second cut, and four initials fit inside the tail.',
    'The masons read out the workshop roll. Arthur recognises the initials Lena found on the back of the sheet.'
  ),
  'northern-lights': scene(
    'Aurora bell',
    'Ring out the last watch',
    'Call the last cabin',
    'The keeper left her gloves beside the printer. Erik finds a list of addresses tucked into the lining.',
    'The contact print shows every cabin window. Ruby picks out the keeper’s lamp by its chipped blue rim.',
    'The last cabin counts six lit windows back down the trail. Erik hears the keeper join the count.'
  ),
  'star-deck': scene(
    'Solar mirror',
    'Turn the mirror to dawn',
    'Hail the school deck',
    'A row of pots has been waiting in the dark since launch. Two small gloves lie folded beside the trays.',
    'Tess overlays the ring shadows on the growing bed. A strip of morning light reaches the shortest pots.',
    'The class measured the window with their hands. Oscar matches their pencilled heights to the light map.'
  ),
  'concert-stage': scene(
    'House lights',
    'Give the opening cue',
    'Reach the back row',
    'One seat has a clear view of both wings. Jo finds her father’s old headphones hanging on its arm.',
    'The console remembers a pause after the third count. Simon lets Jo set the fourth by hand.',
    'A tap comes back from the last row. Jo recognises the little delay her father always put before four.'
  ),
  kitchen: scene(
    'Dinner bell',
    'Ring the crew in',
    'Call the grower',
    'A cold bowl waits under the counter. Nell knows the initials scratched in its glaze.',
    'Nell weighs out a portion for the gardener who taught Dad to save seed.',
    'The grower remembers those initials. He brings the matching spoon.'
  ),
  workshop: scene(
    'Finish light',
    'Open the finish lane',
    'Call the sweep rider',
    'Lee used to ride this banking before the courier depot took over. One gate is still chained.',
    'The clock still has a setting for paired finishes. Lee finds the release.',
    'The sweep rider left the key in a rolled-up number bib. Theo recognises the handwriting.'
  ),
  observatory: scene(
    'Shutter drive',
    'Expose the last plate',
    'Radio the lake blind',
    'Iris can risk one more exposure. Finn has written a date on both sides of the sleeve.',
    'The plate viewer catches a second date in reverse. Finn lines up the horizon.',
    'The night watch kept the clock log. Iris corrects the exposure by two seconds.'
  ),
  'record-shop': scene(
    'Studio fader',
    'Open the live channel',
    'Ring the pier studio',
    'The red lamp means the next sound goes out to the whole harbour. Liv takes her hand off the fader.',
    'Felix cuts a clean lead-in. The private voice is safe on the other reel.',
    'The producer gives Liv ten more seconds. The two of them agree what can go on air.'
  ),
  retrofutura: scene(
    'Dispatch board',
    'Release the dispatch',
    'Page the night shift',
    'June finds two time cards in one slot. Sol has never seen her take a glove off to handle paper.',
    'A dent in the stamp matches the training clock. June finally lets Sol sign.',
    'The relief operator still knows the old call sign. Sol writes it into the log.'
  ),
  'datacenter-1970s': scene(
    'Vault interlock',
    'Seal the verified batch',
    'Reach the branch clerk',
    'A lift is waiting with its doors open. Ben will have to put his own initials against the correction.',
    'Greg reads the totals backward. Ben spots the one column he skipped.',
    'The clerk reads back the count twice. Ben keeps the carbon for the next operator.'
  ),
  'museum-1960s': scene(
    'Copy camera',
    'Photograph the ledger',
    'Call the records clerk',
    'June slides a sheet of black paper under the ledger. Ben sees the pressure marks of a pencil.',
    'A line crosses the binding. June unfolds the corner before they make the copy.',
    'The clerk kept the blotter. Its reversed impression puts a name to the initials.'
  ),
  'museum-1970s': scene(
    'School bell',
    'Start the first class',
    'Call the bus driver',
    'Someone has left a desk outside the gate. Tom admits he never attended his own first class.',
    'June checks the seating chart. Tom moves the demonstration to the floor.',
    'The driver offers an extra stop. Tom takes the handwritten timetable to the gate.'
  ),
  'museum-1980s': scene(
    'Projection head',
    'Project the restoration',
    'Call the projectionist',
    'Rose has brought two ticket stubs but only one person has come through the gate.',
    'A grease-pencil cue lines up with the splice. June leaves room to hold the credit.',
    'The booth has a second print. Rose asks for the missing frame to be held up to the light.'
  ),
  'museum-1990s': scene(
    'Uplink dish',
    'Transmit the greeting',
    'Call the other school',
    'Sol has one minute before the coastal link swings inland. June recognises a classroom bell in the static.',
    'A queued message still has a hand-drawn smile in its signature. Sol preserves the original.',
    'A former pupil is standing by on the far shore. June counts down the connection.'
  ),
  'gaussian-workshop': scene(
    'Survey scanner',
    'Sweep the reference plane',
    'Call the conservator',
    'Rose has chalk on her sleeve. She has been tracing the edge of the chair by hand.',
    'Greg turns off the overheads. Low light separates the scratch from the wood grain.',
    'The conservator left a ruler in the reference box. Rose checks the scale against her hand.'
  ),
  none: scene(
    'Iris shutter',
    'Reveal the final shot',
    'Cue the actors',
    'A strip of leader hangs from the booth. Rose wants to leave the audience a second to answer.',
    'Greg holds the frame for one extra breath. The gesture finally has space.',
    'The cast go quiet on cue. Rose decides to leave their footsteps on the track.'
  ),
  'cinder-gate': scene(
    'Return arch',
    'Send the return letter',
    'Call the far post',
    'A stamp is still wet after nine years. Bea asks Tal which shore paid for the return.',
    'Heat lifts the top stamp. The one beneath it costs exactly half the fare.',
    'The post across the water kept a ledger for children without stamps. Tal finds the page.'
  ),
  tidewatch: scene(
    'Fresnel lamp',
    'Mark the safe channel',
    'Hail the harbour tug',
    'The tide has covered the lowest rung. Kit knots a scrap of white cloth around the next one.',
    'The winch takes up slack in three pulls. Iona can feel an answering tug.',
    'A voice counts the seconds between swells. Kit waits for the longest gap.'
  ),
  'aurora-post': scene(
    'Prism cradle',
    'Split the polar light',
    'Reach the ridge camp',
    'The ice is humming under Bram’s glove. Suri asks him to turn the prism away from the sun.',
    'A hairline cut runs the width of the mount. Bram slips the prism into its old groove.',
    'The ridge crew left a rubbing of the mount. Suri turns it over and the notch fits.'
  ),
  'storm-orchard': scene(
    'Mill clutch',
    'Engage the wind press',
    'Call the cottage',
    'A gust turns the idle press. Jun has to choose who will watch the distant window.',
    'The spare winding is warm. Oren traces a second circuit running down the hill.',
    'A tin spoon taps against a receiver. Jun knows Gran is still at the window.'
  ),
  'star-ferry': scene(
    'Docking collar',
    'Lock the transfer ring',
    'Hail the ferry',
    'The dock clock loses a second at each pulse. Ada asks Rafi to time the next one by hand.',
    'Two pulse trains slide apart on the display. Ada marks the stronger return.',
    'A voice counts backward on the open channel. Rafi matches the calls against the recorder.'
  )
}
