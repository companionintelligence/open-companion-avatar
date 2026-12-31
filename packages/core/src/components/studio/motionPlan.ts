import { armWindow, checkArms, isHandShape, type ArmCue } from './motionArms'
import { arcLead, arcMeasure, type Arc } from './motionArc'
import { jumpPath } from './motionJump'
import { walkingPairs } from './motionSteps'
import { instructions } from './motionMatch'

// The local model works in 100 ms units. Fixed durations reserve their own
// window, unspecified actions share the rest of the selected running time.
export function planMotion(prompt: string, seconds: number) {
  const timing = /\b(?:for|in|over)\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/i
  const input = instructions(prompt).map(measures)
  if (!input.length || input.length > 4) throw new Error('Use up to four actions.')
  const parts = input.map((line) => line.replace(timing, '').replace(/\s+/g, ' ').trim())
  const goals = parts.map(motionGoal)
  const specified = input.map((line, index) => {
    const match = line.match(timing)
    if (match) return Number(match[1]) * 10
    const { steps, metres, arc } = goals[index]
    const length = arc?.length ?? metres
    // Two measured quantities can fix a segment's duration without a
    // “for N seconds” phrase. Round only to the model's 100 ms clock.
    if (steps?.cadence && steps.count) return Math.round((600 * steps.count) / steps.cadence)
    if (steps?.speed && length) return Math.round((10 * length) / steps.speed)
    return undefined
  })
  if (
    parts.some((part) => !part) ||
    specified.some((n) => n !== undefined && (!Number.isInteger(n) || n < 10 || n > 100))
  )
    throw new Error('Give each action 1 to 10 seconds, in tenths of a second.')
  const fixed = specified.reduce<number>((a, b) => a + (b ?? 0), 0)
  const count = specified.filter((s) => s === undefined).length
  const total = count ? seconds * 10 : fixed
  if (total > 100 || fixed + count * 10 > 100) throw new Error('Use at most 10 seconds across all actions.')
  if (total - fixed < count * 10) throw new Error('Allow at least one second per action.')
  let free = 0
  const share = (i: number) => Math.round((i * (total - fixed)) / count)
  const ticks = specified.map((n) => {
    if (n !== undefined) return n
    free++
    return share(free) - share(free - 1)
  })
  for (const [i, { vertical, strike, arms }] of goals.entries()) {
    if (goals[i].steps) checkSteps(goals[i], ticks[i] / 10)
    if (arms) checkArms(arms, 2 * ticks[i], 20)
    if (strike && ticks[i] / 10 / strike.count < (strike.action === 'kick' ? 0.5 : 0.3))
      throw new Error('Give each kick half a second and each arm movement at least 0.3 seconds.')
    const jump = goals[i].jump
    if (jump) {
      const period = (ticks[i] / 10 - 0.05) / jump.count
      if (period < 2 * Math.sqrt((2 * jump.metres) / 9.81) + 0.48)
        throw new Error('Allow more time for each jump to load and land.')
    }
    if (!vertical) continue
    // Reserve the time needed to leave the floor and recover at 20 Hz.
    const period = (ticks[i] / 10 - 0.05) / vertical.count
    const minimum = vertical.action === 'jump' ? 2 * Math.sqrt((2 * vertical.metres) / 9.81) + 0.24 : 0.25
    if (period < minimum) throw new Error('Give the jumps or squats more time, or request fewer repetitions.')
  }
  return { parts, goals, ticks, total, locked: count === 0 }
}

const units = /\b(\d+(?:\.\d+)?)\s*(m|metres?|meters?|cm|centimet(?:er|re)s?|feet|foot|ft)\b/i
const rotation = /(\d+(?:\.\d+)?)\s*(?:°|degrees?\b)/i
export type Strike = { action: 'kick' | 'punch' | 'reach'; side: 'left' | 'right'; count: number; alternate: boolean }
export type Goal = {
  arms?: ArmCue[]
  steps?: {
    count: number
    first: 'left' | 'right'
    march: boolean
    gait?: 'run' | 'jog'
    speed?: number
    cadence?: number
  }
  planted?: boolean
  strike?: Strike
  turn?: number
  arc?: Arc
  metres?: number
  bearing?: number
  relaxed?: boolean
  claps?: number
  overhead?: boolean
  waves?: number
  jump?: { count: number; metres: number; distance: number; direction: string; bearing: number }
  vertical?: { action: 'jump' | 'squat'; count: number; metres: number }
  raise?: 'left' | 'right' | 'both'
}

const numbers: Record<string, number> = {
  once: 1,
  twice: 2,
  thrice: 3,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty five': 45,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  'one hundred eighty': 180,
  'three hundred sixty': 360
}

// Normalize number words only beside units, leaving captions intact.
function measures(text: string) {
  return text.replace(
    /\b(one hundred (?:and )?eighty|three hundred (?:and )?sixty|forty[ -]five|[a-z]+)( and a half)?(?=\s+(?:seconds?|secs?|met(?:er|re)s?|centimet(?:er|re)s?|degrees?|feet|foot|m|cm|ft|m\/s|km\/h|kph|mph|kilomet(?:er|re)s? per hour|miles? per hour)\b)/gi,
    (match, word: string, half: string | undefined) => {
      const n = numbers[word.toLowerCase().replace('-', ' ').replace(' and ', ' ')]
      return typeof n === 'number' ? String(n + (half ? 0.5 : 0)) : match
    }
  )
}
function repetitions(cue: string) {
  const match = cue.match(
    /\b(once|twice|thrice|(?:one|two|three|four|five|six|[1-6])\s+(?:times?|claps?|waves?|raises?|lifts?|jumps?|squats?|(?:(?:alternating|quick|fast|slow|left|right|forward|straight|front|left-handed|right-handed)[ -])*(?:kicks?|punch(?:es)?|jabs?|reach(?:es)?|points?|thumbs?[ -](?:up|down)|(?:peace|v|victory)[ -]signs?|fists?|open palms?)))\b/
  )
  if (!match) return
  const word = match[1].split(/\s+/)[0]
  return numbers[word] ?? Number(word)
}

function inMetres(value: RegExpMatchArray) {
  return Number(value[1]) * (value[2][0] === 'f' ? 0.3048 : value[2][0] === 'c' ? 0.01 : 1)
}

// Standing two-foot jumps and squats. Preserve the model's movement for
// e.g. a running jump, jumping jacks, a box jump, a hold or a one-leg squat.
function verticalControl(cue: string): Goal['vertical'] {
  const jump = /\bjump(?:s|ing)?\b/.test(cue)
  const squat = /\bsquat(?:s|ting)?\b/.test(cue)
  if (
    jump === squat ||
    /\b(jacks?|box|over|onto|through|off|run\w*|jumping rope|split|hold\w*|stay\w*|one[- ]legged|leg|forward\w*|back\w*|side\w*|left|right|turn\w*|spin\w*)\b/.test(
      cue
    )
  )
    return
  const count = repetitions(cue)
  const amount = cue.match(units)
  if (!count && (!amount || /\b(?:times?|\d+\s+(?:jumps?|squats?))\b/.test(cue))) return
  const metres = amount ? inMetres(amount) : jump ? 0.2 : 0.3
  if (metres < 0.04 || metres > (jump ? 0.8 : 0.5)) return
  return { action: jump ? 'jump' : 'squat', count: count ?? 1, metres }
}

// A two-foot jump can have independent ground travel, clearance and
// rotation. Parse only its dimensions so a hand gesture or turn cannot
// accidentally steer the landing. Bare heights keep the vertical solver.
function jumpControl(clauses: string[], turn?: number) {
  const index = clauses.findIndex((line) => /\bjump(?:s|ing)?\b/.test(line))
  if (index < 0) return
  const lines = [clauses[index]]
  for (const part of clauses.slice(index + 1)) {
    if (/\b(?:hands?|arms?|thumbs?|fists?|palms?|punch\w*|peace|waves?|claps?)\b/.test(part)) break
    if (
      !/^\s*(?:(?:up|high|forward\w*|back\w*|(?:to the )?(?:left|right)|twice|thrice|with (?:a )?(?:height|clearance) of)\b|\d)/.test(
        part
      )
    )
      break
    lines.push(part)
  }
  const cue = lines
    .map((line) => line.trim())
    .join(' | ')
    .replace(/(^|\s)\.(?=\d)/g, '$10.')
  if (
    /\b(?:box|over|onto|off|down|from|through|rope|ledge|obstacle\w*|hurdle\w*|stairs?|trampoline|run\w*|jog\w*|jacks?|split|flip\w*|leg(?:ged)?|one[ -]footed|without|never|not|don't|arm\w*|hand\w*|kick\w*)\b/.test(
      cue
    )
  )
    return
  const body = cue.replace(/\b(?:turn\w*|rotat\w*|pivot\w*|spin\w*)\b.*$/, '')
  const left = /\bleft\b/.test(body),
    right = /\bright\b/.test(body)
  const back = /\bback(?:ward)?s?\b/.test(body),
    ahead = /\b(?:forwards?|ahead|diagonally)\b/.test(body)
  const travel = left || right || back || ahead
  if (!travel && turn === undefined) return
  if ((left && right) || (back && /\b(?:forwards?|ahead)\b/.test(body)))
    throw new Error('Choose a single direction for each jump.')
  const count = repetitions(
    cue.replace(
      /\b(one|two|three|four|five|six|[1-6]) (?:forward|backward|back|left|right|sideways|standing) jumps?\b/,
      '$1 jumps'
    )
  )
  if (!count && /\b(?:times?|repeatedly|\d+\s+jumps?)\b/.test(cue)) return
  const n = count ?? 1
  const amounts = Array.from(body.matchAll(new RegExp(units, 'g')))
  let height: number | undefined
  const distances: { metres: number; lateral: boolean }[] = []
  for (const measure of amounts) {
    const before = body.slice(0, measure.index).trimEnd()
    const after = body.slice(measure.index + measure[0].length).trimStart()
    const vertical =
      /\b(?:up|clearance|height|vertically)(?: of)?$/.test(before) ||
      /^(?:high|vertically|clearance|up(?!\s+\d))\b/.test(after)
    if (vertical || !travel) {
      if (height !== undefined) return
      height = inMetres(measure)
    } else {
      const lateral = /\b(?:left|right)$/.test(before) || /^(?:to (?:the )?)?(?:left|right)\b/.test(after)
      distances.push({ metres: inMetres(measure), lateral })
    }
  }
  if (travel && distances.length === 0) return
  const axes =
    distances.length === 2 && (left || right) && (ahead || back) && distances[0].lateral !== distances[1].lateral
  if (distances.length > 1 && !axes)
    throw new Error('Mark the jump height with “high” and each distance with its direction.')
  const distance = axes ? Math.hypot(distances[0].metres, distances[1].metres) : (distances[0]?.metres ?? 0)
  const perJump = distance / (/\b(?:total|altogether)\b/.test(body) ? n : 1)
  const metres = height ?? 0.2
  if (metres < 0.04 || metres > 0.8) throw new Error('Use 4 to 80 cm of jump clearance.')
  const side = left ? 'left' : right ? 'right' : ''
  const length = back ? 'back' : ahead ? 'forward' : ''
  const direction = [length, side].filter(Boolean).join(' ') || 'in place'
  const x = axes ? distances.find((d) => d.lateral)!.metres : 1
  const z = axes ? distances.find((d) => !d.lateral)!.metres : 1
  const bearing = Math.atan2(left ? x : right ? -x : 0, back ? -z : ahead ? z : 0)
  const duration = 2 * Math.sqrt((2 * metres) / 9.81)
  if ((travel && perJump <= 0) || perJump > duration * (side || back ? 2.6 : 4.2))
    throw new Error('Choose a shorter jump distance or increase the clearance.')
  if (turn !== undefined && (Math.abs(turn) > Math.PI || Math.abs(turn) / duration > 4 * Math.PI))
    throw new Error('Use a smaller airborne turn or more jump clearance. Turn at most 180 degrees per jump.')
  const jump = { count: n, metres, distance: perJump, direction, bearing }
  if (!turn || n === 1) return { jump, bearing, metres: n * perJump, turn }
  const end = jumpPath(perJump, bearing, turn, n)
  const chord = Math.hypot(end.x, end.z)
  return {
    jump,
    turn: turn * n,
    metres: chord < 1e-8 ? 0 : chord,
    bearing: chord < 1e-8 ? 0 : Math.atan2(end.x, end.z)
  }
}

function strikeControl(cue: string, count?: number): Strike | undefined {
  const kick = /\b(kicks?|kicking)\b/.test(cue)
  const punch = /\b(punch(?:es|ing)?|jabs?|jabbing)\b/.test(cue)
  const reach = /\breach(?:es|ing)?\b/.test(cue)
  if (Number(kick) + Number(punch) + Number(reach) !== 1) return
  // Leave non-frontal or object-directed gestures to the model.
  if (
    /\b(side\w*|back\w*|spin\w*|roundhouse|hook\w*|uppercut\w*|overhead|up\w*|down\w*|ball|bag|across|both|jump\w*|out to|to the (?:right|left))\b/.test(
      cue
    )
  )
    return
  if (kick ? /\b(arms?|hands?|fists?)\b/.test(cue) : /\b(legs?|foot|feet)\b/.test(cue)) return
  if (reach && !/\b(forward\w*|ahead|straight)\b/.test(cue)) return
  if (!count && /\b(times?|repeatedly|\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/.test(cue)) return
  const alternate = /\b(alternat\w*|switching)\b/.test(cue)
  const first = cue.match(/\b(left|right)\b/)?.[1]
  if (!alternate && (!first || (/\bleft\b/.test(cue) && /\bright\b/.test(cue)))) return
  return {
    action: kick ? 'kick' : punch ? 'punch' : 'reach',
    side: first === 'right' ? 'right' : 'left',
    count: count ?? (alternate ? 2 : 1),
    alternate
  }
}

function handGesture(cue: string): Pick<ArmCue, 'action' | 'direction'> | undefined {
  if (/\b(?:punch\w*|jab\w*|bump\w*|flag|gun|sword|wand|stick|towards? a point|to a point|at a point)\b/.test(cue))
    return
  if (/\b(?:peace|victory|v)[ -]signs?\b/.test(cue)) return { action: 'peace' }
  if (/\bthumbs?[ -]up\b/.test(cue)) return { action: 'thumbsUp' }
  if (/\bthumbs?[ -]down\b/.test(cue)) return { action: 'thumbsDown' }
  if (/\bfists?\b/.test(cue)) return { action: 'fist' }
  if (
    /\b(?:open(?:s|ing)?|spread(?:s|ing)?)\s+(?:(?:the|both|your|my|his|her|their|out|left|right)\s+){0,3}(?:hands?|palms?|fingers?)\b|\b(?:palms?|hands?) open\b/.test(
      cue
    )
  )
    return { action: 'open' }
  if (!/\bpoint(?:s|ing)?\b/.test(cue) || /\b(?:a|the|one) point\b/.test(cue)) return
  // Remove the acting limb before deciding the direction.
  const target = cue
    .replace(/\b(?:left|right)[ -](?:hands?|arms?|(?:index )?fingers?|handed)\b/g, '')
    .replace(/\bwith (?:the |your |her |his |my |their )?(?:left|right)\b/g, '')
  const direction = /\bup(?:ward(?:s)?)?\b/.test(target)
    ? 'up'
    : /\bdown(?:ward(?:s)?)?\b/.test(target)
      ? 'down'
      : /\bleft\b/.test(target)
        ? 'left'
        : /\bright\b/.test(target)
          ? 'right'
          : 'forward'
  return { action: 'point', direction }
}

// Keep a lead-foot instruction separate from the travel axis, including
// “four steps back, right foot first” and “starting with the left foot”.
const lead =
  /\b(?:(left|right)(?: (?:foot|leg))? (?:first|leads?)|(?:start(?:ing)?|begin(?:ning)?|lead(?:ing)?) with (?:the |your |his |her |my |their )?(left|right)(?: (?:foot|leg))?)\b/
const pace = /\b(\d+(?:\.\d+)?)\s*(m|metres?|meters?|cm|centimet(?:er|re)s?|feet|foot|ft)\s*(?:\/\s*s|per second)\b/

const roadSpeed = /\b(\d+(?:\.\d+)?)\s*(km\s*\/\s*h|kph|kilomet(?:er|re)s? per hour|mph|miles? per hour)\b/
const cadence = /\b(\d+(?:\.\d+)?)\s*(?:steps?\s*(?:\/\s*min|per minute)|spm)\b/

type CurveCue = { source: string; path: NonNullable<ReturnType<typeof arcMeasure>> }
function footfallCue(clauses: string[], curve?: CurveCue): Goal['steps'] {
  const cue =
    curve?.source ??
    clauses.find((c) => /\b(?:steps?|sidesteps?|walk\w*|march\w*|run(?:s|ning)?|jog(?:s|ging)?)\b/.test(c))
  if (
    !cue ||
    (!curve &&
      /\b(?:without|never|not|don't|jump\w*|skip\w*|hops?|hopping|dance\w*|stairs?|climb\w*|across|onto|over(?! \d+(?:\.\d+)?\s*(?:m|cm|metres?|meters?|feet|ft)\b)|around obstacles?|off|up the|down the|cross\w*|circle|circling|each|per step)\b/.test(
        cue
      ))
  )
    return
  const gait = /\brun(?:s|ning)?\b/.test(cue) ? 'run' : /\bjog(?:s|ging)?\b/.test(cue) ? 'jog' : undefined
  // Keep unmeasured object interactions and side runs with the model.
  if (
    gait &&
    !curve &&
    /\b(?:around|up|down|back\w*|side\w*|left|right|past|zigzag|slalom|pivot\w*|turn\w*|hurdle\w*|obstacle\w*|uphill|downhill|hill\w*|track|ball|chasing|backpedal\w*)\b/.test(
      cue.replace(lead, '')
    )
  )
    return
  const rate = cue.match(cadence)
  const steps = cue
    .replace(cadence, '')
    .match(
      /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:short|small|big|large|quick|slow|forward|backward|backwards|side|lateral|marching|running|jogging|alternating)\s+)*(?:steps?|sidesteps?)\b/
    )
  const speed = cue.match(pace)
  const road = cue.match(roadSpeed)
  const measured = speed || road || rate
  if (!steps && !curve) {
    const plain =
      /^(?:(?:a|the) (?:person|runner|athlete) (?:is )?)?(?:run(?:s|ning)?|jog(?:s|ging)?)(?: (?:forward|forwards|straight|ahead))*[.!]?$/.test(
        cue.trim()
      )
    const straight = gait && (plain || units.test(cue) || /\b(?:in place|on the spot)\b/.test(cue))
    if (!straight && !(measured && (gait || /\bwalk\w*\b/.test(cue)))) return
  }
  const count = steps ? (numbers[steps[1]] ?? Number(steps[1])) : 0
  if (steps && !count) throw new Error('Choose a positive number of steps.')
  // A single travelling step ends in a split stance. Leave it to the model.
  if (!curve && count === 1 && !/\b(?:in place|on the spot)\b/.test(cue)) return
  const leading = cue.match(lead)
  const fallback = curve
    ? arcLead(curve.path.arc, curve.path.turn)
    : /\b(?:right|clockwise)\b/.test(cue)
      ? 'right'
      : 'left'
  const first = leading?.[1] ?? leading?.[2] ?? fallback
  return {
    count,
    first: first === 'right' ? 'right' : 'left',
    march: /\bmarch\w*\b/.test(cue),
    gait,
    speed: speed ? inMetres(speed) : road ? Number(road[1]) * (road[2].startsWith('m') ? 0.44704 : 1 / 3.6) : undefined,
    cadence: rate ? Number(rate[1]) : undefined
  }
}

function walkDistance(goal: Goal, count: number) {
  if (goal.steps?.gait) return (goal.steps.gait === 'run' ? 0.92 : 0.67) * (count - 1)
  return walkingPairs(goal) ? (0.3 * count) / 2 : 0.45 * (count - 1)
}

function checkSteps(goal: Goal, seconds: number) {
  const steps = goal.steps!
  const pairs = walkingPairs(goal)
  const length = goal.arc?.length ?? goal.metres
  if (steps.gait && !goal.arc && goal.turn !== undefined)
    throw new Error('Separate the run and turn with “then” so each has its own steps.')
  if (steps.cadence !== undefined) {
    if (!steps.count) steps.count = Math.round((steps.cadence * seconds) / 60)
    if (steps.cadence <= 0 || Math.abs((60 * steps.count) / steps.cadence - seconds) > 0.05001)
      throw new Error('Choose a cadence and duration that allow a whole number of the requested steps.')
  }
  if (steps.speed !== undefined) {
    if (
      steps.speed <= 0 ||
      (!goal.arc && goal.turn !== undefined) ||
      (length !== undefined && Math.abs(length / steps.speed - seconds) > 0.05001)
    )
      throw new Error('Choose a positive speed consistent with the distance and duration.')
    goal.metres ??= steps.speed * seconds
    if (!steps.count && !steps.gait && !goal.arc)
      steps.count = pairs ? 2 * Math.ceil(goal.metres / 0.42) : Math.ceil(goal.metres / 0.56) + 1
  }
  const stride = steps.gait === 'run' ? 1.12 : steps.gait === 'jog' ? 1 : 0.68
  if (goal.arc) {
    // The last step closes the stance. Reserve enough earlier landings to
    // change direction by at most 30 degrees per advancing footfall.
    if (pairs && steps.gait) throw new Error('Walk to face inward or outward on a curve. Jog or run facing forward.')
    const advancing = Math.ceil((Math.abs(goal.turn!) * 6) / Math.PI - 1e-6)
    const minimum = pairs ? 2 * advancing : advancing + 1
    if (!steps.count) {
      const available = Math.floor((seconds - 0.05) / (steps.gait ? 0.25 : 0.32))
      if (pairs) {
        const pairsAvailable = Math.floor(available / 2)
        steps.count =
          2 *
          Math.max(
            advancing,
            Math.ceil(goal.arc.length / 0.52),
            Math.min(pairsAvailable, Math.ceil(goal.arc.length / 0.4))
          )
      } else {
        const natural = steps.gait
          ? Math.round(seconds * (steps.gait === 'run' ? 2.9 : 2.5))
          : Math.round(goal.arc.length / 0.5) + 1
        steps.count = Math.max(minimum, Math.ceil(goal.arc.length / stride) + 1, Math.min(available, natural))
      }
    }
    if (steps.count < minimum) throw new Error('Allow more steps to follow the requested arc.')
  }
  if (steps.gait) {
    // Flight needs a release key, at least one airborne key and a landing.
    // Keep a separate support interval before the next takeoff.
    const run = steps.gait === 'run'
    if (!steps.count)
      steps.count = Math.max(3, Math.round(seconds * (run ? 2.9 : 2.5)), Math.ceil((goal.metres ?? 0) / stride) + 1)
    const { count } = steps
    const intervals = Math.round(seconds * 20) - 1
    if (count < 3 || intervals < count * 5)
      throw new Error('Allow more time for running and request at least three steps.')
    if (intervals > count * 13) throw new Error('Choose a faster pace by adding steps or shortening the run.')
    goal.metres ??= walkDistance(goal, count)
    if ((goal.arc?.length ?? goal.metres) > stride * (count - 1) + 1e-6)
      throw new Error('Choose a shorter distance or take more running steps.')
    return
  }
  const count = steps.count
  goal.metres ??= walkDistance(goal, count)
  if (count < 1 || seconds - 0.05 < count * 0.32) throw new Error('Allow more time for the requested steps.')
  const expectedLead = goal.arc
    ? arcLead(goal.arc, goal.turn!)
    : (goal.turn ?? goal.bearing ?? 0) < 0
      ? 'right'
      : 'left'
  if (pairs && (count % 2 !== 0 || steps.first !== expectedLead))
    throw new Error(
      'For sideways steps and turns, use an even count and lead with the foot on the turning or travelling side.'
    )
  if (goal.turn !== undefined && Math.abs(goal.turn) > (count * Math.PI) / 6 + 1e-6)
    throw new Error('Allow more steps for a turn. Use at least four steps for 90 degrees.')
  if ((goal.arc?.length ?? goal.metres) > (pairs ? (0.52 * count) / 2 : stride * (count - 1)) + 1e-6)
    throw new Error('Choose a shorter distance or take more steps so both feet can finish together.')
}

function actions(clauses: string[], goal: Goal) {
  const arms: ArmCue[] = []
  for (const line of clauses) {
    const { cue, window } = armWindow(line)
    if (/\b(without|never|not|don't)\b/.test(cue)) continue
    const count = repetitions(cue)
    // "Wave twice with your left hand and three times with your right"
    // omits the second verb. Inherit only a bare count + hand clause.
    const repeated = cue
      .trim()
      .match(
        /^(?:once|twice|thrice|(?:\w+) times?) with (?:the |your |my |his |her |their )?(left|right)(?: hand| arm)?[.!]?$/
      )
    const prior = arms.at(-1)
    if (count && repeated && prior) {
      arms.push({ ...prior, side: repeated[1] === 'left' ? 'left' : 'right', count, window })
      continue
    }
    const pose = handGesture(cue)
    if (pose) {
      if (!count && /\b(times?|repeatedly|\d+|seven|eight|nine|ten)\b/.test(cue)) continue
      const explicit =
        cue.match(/\b(left|right)[ -](?:hands?|arms?|(?:index )?fingers?|handed|fist|thumb|palm|peace|v)\b/)?.[1] ??
        cue.match(/\bwith (?:the |your |her |his |my |their )?(left|right)\b/)?.[1]
      const hand = /\bboth\b|\b(hands|palms|fists)\b/.test(cue)
        ? 'both'
        : (explicit ?? (pose.direction === 'left' || /\bleft\b/.test(cue) ? 'left' : 'right'))
      for (const side of ['left', 'right'] as const)
        if (hand === side || hand === 'both') arms.push({ ...pose, side, count: count ?? 1, window })
      continue
    }
    const strike = strikeControl(cue, count)
    if (strike) {
      if (goal.strike?.action !== 'kick') goal.strike = strike
      if (strike.action !== 'kick' && !strike.alternate)
        arms.push({ action: strike.action, side: strike.side, count: strike.count, window })
    }
    const vertical = verticalControl(cue)
    if (vertical) goal.vertical = vertical
    if (/\bclap(?:s|ping)?\b/.test(cue)) {
      // Leave unrecognized repetition requests to the model.
      if (count) goal.claps = count
      else if (!/\b(times?|\d+|claps|clapping|repeatedly)\b/.test(cue)) goal.claps = 1
      if (goal.claps && /\b(overhead|(?:above|over) (?:\w+ )?head)\b/.test(cue)) goal.overhead = true
    }
    const schedule = (action: 'raise' | 'wave', hand: string) => {
      if (!count && /\b(times?|repeatedly|\d+)\b/.test(cue)) return
      for (const side of ['left', 'right'] as const)
        if (hand === side || hand === 'both') arms.push({ action, side, count: count ?? 1, window })
    }
    if (/\b(waves?|waving)\b/.test(cue)) {
      if (count) goal.waves = count
      const hand = cue.match(/\b(left|right)[ -](?:hand|arm|handed)\b/)?.[1]
      if (hand && !/\b(flag|wand|sword|water|ocean)\b/.test(cue)) schedule('wave', hand)
      else if (/\b(both hands|hands)\b/.test(cue)) schedule('wave', 'both')
    }
    const raise = cue.match(
      /\b(raises?|raising|lifts?|lifting|puts?|putting)\s+(?:(?:the|one|your|their|his|her)\s+)?(?:(left|right|both)\s+)?(arms?|hands?)\b/
    )
    if (
      raise &&
      !/\b(forward|sideways|out|shoulder|chest|waist|parallel)\b/.test(cue) &&
      (!raise[1].startsWith('put') || /\b(up|high|above|overhead)\b/.test(cue))
    ) {
      if (raise[2] === 'left' || raise[2] === 'right') goal.raise = raise[2]
      else if (raise[3].endsWith('s')) goal.raise = 'both'
      if (goal.raise) schedule('raise', goal.raise)
    }
  }
  // A paired guard occupies both arms on a standalone punch. With other
  // gestures, solve each explicit arm separately, keeping a kick on the legs.
  // Treat raising a hand to wave as one gesture.
  const independent = arms.filter(
    (a) =>
      a.action !== 'raise' ||
      a.count !== 1 ||
      a.window ||
      !arms.some((b) => b.side === a.side && b.action === 'wave' && !b.window)
  )
  const layered =
    independent.length > 1 ||
    independent.some((a) => isHandShape(a.action) || a.window || (a.action === 'raise' && a.count > 1)) ||
    (independent.length > 0 && (goal.steps || goal.vertical || goal.jump || goal.strike?.action === 'kick'))
  if (layered && !goal.claps && (!goal.strike?.alternate || goal.strike.action === 'kick')) {
    goal.arms = independent
    if (goal.strike?.action !== 'kick') delete goal.strike
  }
}

function clausesOf(cue: string) {
  if (/\b(?:arc|curve|circle|semicircle|loop)\b/.test(cue)) {
    // A comma can delimit dimensions or the facing of the same path.
    cue = cue
      .replace(
        /,\s*(?=(?:with )?(?:a )?(?:radius|diameter|(?:in )?\d+(?:\.\d+)?\s*(?:m|cm|metres?|meters?|steps?)|(?:counter[ -]?|anti[ -]?)?clockwise)\b)/g,
        ' '
      )
      .replace(/(?:,\s*|\s+(?:and|while)\s+)(?=fac(?:e|ing)\b)/g, ' ')
  }
  return cue
    .replace(
      /,\s*(?=starting with|beginning with|(?:left|right)(?: (?:foot|leg))? (?:first|leads?)|lead(?:ing)? with)/g,
      ' '
    )
    .split(/\b(?:and(?!\s+(?:to\s+(?:the\s+)?)?(?:left|right)\b)|while|as)\b|,/)
}

// When timed gestures have their own wrist targets, ask the generator for
// the underlying walk. This keeps the body moving through the timed rests.
function bodyCue(text: string, goal: Goal) {
  if (!goal.arms) return text
  return clausesOf(text.toLowerCase())
    .filter((c) => !handGesture(c) && !/\b(wav\w*|punch\w*|jab\w*|reach\w*|rais\w*|lift\w*)\b/.test(c))
    .join(' ')
    .trim()
}

// Give the model familiar captions for ordinary locomotion. Numeric targets
// are enforced separately in rig space. Preserve free-form gestures verbatim.
export function caption(text: string, goal: Goal) {
  if (goal.jump)
    return (
      'A person jumps ' + goal.jump.direction + (goal.turn ? (goal.turn > 0 ? ' turning left' : ' turning right') : '')
    )
  if (goal.steps) {
    if (goal.arc) {
      if (walkingPairs(goal)) return 'A person sidesteps to the ' + goal.steps.first
      const action = goal.steps.gait === 'run' ? 'runs' : goal.steps.gait === 'jog' ? 'jogs' : 'walks'
      return 'A person ' + action + ' in a circle ' + (goal.turn! < 0 ? 'clockwise' : 'counterclockwise')
    }
    if (goal.steps.gait)
      return 'A person ' + (goal.steps.gait === 'run' ? 'runs' : 'jogs') + (goal.metres ? ' forward' : ' in place')
    if (goal.turn !== undefined) return 'A person turns to the ' + (goal.turn < 0 ? 'right' : 'left')
    if (!goal.metres) return 'A person marches in place'
    if (walkingPairs(goal)) return 'A person steps to the ' + (goal.bearing! < 0 ? 'right' : 'left')
    return 'A person walks ' + (goal.bearing === Math.PI ? 'backwards' : 'forward')
  }
  if (!goal.relaxed) return text
  const action = bodyCue(text, goal)
    .replace(units, '')
    .replace(rotation, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ by$/i, '')
  const side = action.match(/^(?:a person )?sidestep(?:s|ping)? (?:to (?:the )?)?(left|right)$/i)
  if (side) return 'A person takes a step to the ' + side[1] + ' side'
  return action.replace(/^walk\b/i, 'A person walks').replace(/^turn\b/i, 'A person turns')
}
export function motionGoal(text: string): Goal {
  const cue = measures(text).toLowerCase()
  const goal: Goal = {}
  const lines = clausesOf(cue)
  let curve: CurveCue | undefined
  for (const source of lines) {
    const line = source
      .replace(lead, '')
      .replace(pace, '')
      .replace(roadSpeed, '')
      .replace(/(\d)-(?=[a-z])/g, '$1 ')
    const distance = line.match(units)
    const path = arcMeasure(line, distance ? inMetres(distance) : undefined)
    if (path) {
      curve = { source, path }
      break
    }
  }
  const steps = footfallCue(lines, curve)
  if (steps) goal.steps = steps
  const clauses = steps
    ? lines.map((c) => c.replace(lead, '').replace(pace, '').replace(roadSpeed, '').replace(cadence, ''))
    : lines
  // A gesture's handedness must not steer a simultaneous walk or turn.
  const travel = clauses
    .find((clause) =>
      /\b(walk\w*|run\w*|jog\w*|mov\w*|march\w*|steps?|stepping|sidestep\w*|straf\w*|travel\w*)\b/.test(clause)
    )
    ?.replace(/\b(?:left|right)[ -](?:hands?|arms?|handed)\b/g, '')
  const turn = clauses.find(
    (clause) =>
      /\b(turn\w*|rotat\w*|pivot\w*|spin\w*)\b/.test(clause) &&
      !/\b(head|neck|arms?|wrists?|torso|hands?)\b/.test(clause)
  )
  if (turn) {
    const rotationCue = /\bjump\w*\b/.test(turn)
      ? turn.replace(/^.*?\b(?=turn\w*|rotat\w*|pivot\w*|spin\w*)/, '')
      : turn
    const degrees = turn.match(rotation)
    const angle = degrees
      ? Number(degrees[1])
      : /\b(around|half)\b/.test(turn)
        ? 180
        : /\b(quarter)\b/.test(turn)
          ? 90
          : /\b(full|spin\w*)\b/.test(turn)
            ? 360
            : undefined
    if (angle !== undefined && angle <= 720)
      goal.turn =
        ((angle * Math.PI) / 180) *
        (/\bright\b|(?:^|\s)clockwise\b/.test(rotationCue) && !/counter.clockwise/.test(rotationCue) ? -1 : 1)
  }
  const jump = !steps && !travel ? jumpControl(clauses, goal.turn) : undefined
  if (jump) goal.jump = jump.jump
  actions(clauses, goal)
  if (turn || travel || jump) delete goal.vertical
  if (
    goal.strike &&
    (goal.vertical ||
      goal.jump ||
      goal.claps ||
      (!goal.arms && (goal.raise || /\b(waves?|waving)\b/.test(cue))) ||
      (goal.strike.action === 'kick' && (turn || travel)))
  )
    delete goal.strike
  if ((goal.strike || goal.arms) && !turn && !travel) {
    goal.metres = 0
    goal.bearing = 0
  }
  if (
    !turn &&
    !travel &&
    !goal.vertical &&
    !goal.jump &&
    goal.strike?.action !== 'kick' &&
    !goal.steps &&
    /\b(stand\w* still|feet (?:firmly )?planted|feet (?:fixed|still)|stationary)\b/.test(cue)
  ) {
    goal.planted = true
    goal.metres = 0
    goal.bearing = 0
  }
  if (jump) return { ...goal, ...jump }
  const distance = travel?.match(units)
  const simple = bodyCue(cue, goal)
    .replace(units, '')
    .replace(rotation, '')
    .replace(/[.,!?]/g, '')
    .trim()
    .split(/\s+/)
  if (
    simple.some((word) => /^(walks?|walking|turns?|turning|sidesteps?|sidestepping)$/.test(word)) &&
    simple.every((word) =>
      /^(a|the|person|walks?|walking|turns?|turning|sidesteps?|sidestepping|by|to|their|left|right|slowly|briskly|quickly|forward|forwards|straight|ahead|backwards?|around|in|place|naturally|clockwise|counterclockwise)$/.test(
        word
      )
    )
  )
    goal.relaxed = true
  if (
    goal.vertical ||
    (goal.turn !== undefined && !travel) ||
    /\b(in place|on the spot|stand\w* still|stationary)\b/.test(cue)
  )
    goal.metres = 0
  else if ((distance || steps) && travel) {
    const metres = distance ? inMetres(distance) : 0
    if (metres <= 40 || steps) {
      goal.metres = metres
      const lateral = /\bleft\b/.test(travel) ? 1 : /\bright\b/.test(travel) ? -1 : 0
      const longitudinal = /\b(back\w*|retreat\w*)\b/.test(travel)
        ? -1
        : !lateral || /\b(forward\w*|ahead|diagonal\w*)\b/.test(travel)
          ? 1
          : 0
      goal.bearing = Math.atan2(lateral, longitudinal)
      if (steps && !distance) delete goal.metres
    }
  }
  if (steps) {
    goal.relaxed = true
    if (curve) return { ...goal, ...curve.path }
    if (goal.turn !== undefined) goal.metres = 0
    goal.bearing ??= 0
    if (steps.speed === undefined && steps.count) goal.metres ??= walkDistance(goal, steps.count)
  }
  return goal
}
