import { stations } from './ground'
import book from './dialogue.json'
import type { AvatarOptions } from '../../avatar/AvatarOptions'
import type { DioramaId } from '../environmentTypes'
import type { V } from './kit'
import { fade, pulse } from './kit'

export const duration = 22
export const impactTime = 5.34
export const castScale = 0.82
type Stop = [arrive: number, leave: number, x: number, z: number, facing: number]
type Player = 0 | 1
type Performer = {
  name: string
  role: string
  model: keyof typeof AvatarOptions
  reaction?: [kind: 'wave' | 'shield-eyes', start: number, end: number]
  route: Stop[]
}
type Story = {
  title: string
  cast: [Performer, Performer]
  lines: [time: number, speaker: Player, words: string][]
  take: number
  pass: number
  install: number
  start: V
  socket: V
}
export type StoryLine = {
  id: DioramaId
  index: number
  total: number
  activation: boolean
  speaker: string
  role: string
  words: string
  title: string
  turn?: number
  reply?: number
}

const east = Math.PI / 2
const west = -east
const north = Math.PI

// Stops are in island metres, relative to the set, with a pause to turn at each end.
// The return legs leave both actors at their opening marks before the next performance.
export const stories: Record<DioramaId, Story> = {
  'cinder-gate': {
    title: 'Return to sender',
    take: 2.1, pass: 5.35, install: 8.55,
    ...stations['cinder-gate'],
    cast: [
      { ...book['cinder-gate'].cast[0], model: 'Rocketbox Delivery Male 01', route: [
        [0, 0.5, -0.49, 0.72, 0.38], [1.65, 2.62, -1.04, -0.24, north],
        [4.43, 6.09, -0.32, 0.99, east], [7.47, 12.3, -0.97, 0.32, 1.75],
        [13.65, 17.9, -0.39, 1.19, 2.25], [18.91, 19.65, -0.97, 0.65, east],
        [20.5, 22, -0.49, 0.72, 0.38]
      ] },
      { ...book['cinder-gate'].cast[1], model: 'Rocketbox Female 13', reaction: ['wave', 10.68, 14.64], route: [
        [0, 2.17, 1.8, 0.54, -1.02], [4.22, 6, 0.54, 0.99, west],
        [7.28, 9.23, 1.04, 1.26, 0], [10.63, 14.72, 1.81, 0.63, -2.46],
        [16.39, 18.84, 0.61, 0.89, west], [20.46, 22, 1.8, 0.54, -1.02]
      ] }
    ],
    lines: book['cinder-gate'].script as Story['lines']
  },
  tidewatch: {
    title: 'The last crossing',
    take: 1.88, pass: 4.7, install: 8.95,
    ...stations['tidewatch'],
    cast: [
      { ...book['tidewatch'].cast[0], model: 'Rocketbox Female Adult 14', route: [
        [0, 0.36, -1.35, 0.06, 0.59], [1.43, 2.38, -1.35, -0.97, north],
        [3.94, 5.38, -1.15, 0.14, east], [6.58, 9.68, -1.69, -0.68, 1.35],
        [11.14, 16.5, -1.05, 0.31, 1.58], [17.69, 18.77, -1.6, -0.41, 1.19],
        [19.72, 22, -1.35, 0.06, 0.59]
      ] },
      { ...book['tidewatch'].cast[1], model: 'Rocketbox Male Adult 18', reaction: ['wave', 12.52, 15.56], route: [
        [0, 1.31, 0.53, 1.71, -1.88], [2.33, 2.53, -0.29, 1.56, north],
        [4.06, 5.23, -0.41, 0.14, west], [6.83, 6.96, -0.29, 1.58, east],
        [8.1, 10.15, 0.57, 1.73, 1.02], [11.33, 15.74, 0.11, 2.16, 2],
        [16.69, 18.44, 0.58, 2.16, 1.75], [19.18, 19.8, 0.21, 1.87, -2.27], [20.65, 22, 0.53, 1.71, -1.88]
      ] }
    ],
    lines: book['tidewatch'].script as Story['lines']
  },
  'aurora-post': {
    title: 'First watch',
    take: 2.22, pass: 5.6, install: 8.92,
    ...stations['aurora-post'],
    cast: [
      { ...book['aurora-post'].cast[0], model: 'Rocketbox Female Adult 10', route: [
        [0, 0.46, -0.68, 2.15, 1.86], [1.79, 2.79, -0.83, 1.13, north],
        [4.31, 6.28, -0.17, 1.65, east], [7.59, 12.8, -0.83, 1.18, 1.84],
        [14.23, 17.51, -0.07, 1.68, 2.54], [18.83, 22, -0.68, 2.15, 1.86]
      ] },
      { ...book['aurora-post'].cast[1], model: 'Rocketbox Male Adult 20', reaction: ['shield-eyes', 13.08, 15.44], route: [
        [0, 1.9, 1.8, 1.03, -1.45], [3.85, 6.17, 0.69, 1.65, west],
        [7.73, 9.21, 1.17, 1.48, 0], [10.46, 15.48, 0.6, 2.13, 2.98],
        [16.43, 18, 0.78, 1.55, west], [19.79, 22, 1.8, 1.03, -1.45]
      ] }
    ],
    lines: book['aurora-post'].script as Story['lines']
  },
  'storm-orchard': {
    title: 'The night harvest',
    take: 2.01, pass: 4.96, install: 8.88,
    ...stations['storm-orchard'],
    cast: [
      { ...book['storm-orchard'].cast[0], model: 'Rocketbox Female Adult 08', reaction: ['wave', 14, 17.8], route: [
        [0, 0.45, 1.67, 1.25, -1.7], [1.58, 2.49, 1.38, 0.10, north],
        [4.25, 5.79, 0.78, 1.1, west], [7.08, 11.38, 1.65, 0.56, -1.96],
        [12.74, 18.41, 0.69, 1.08, -2.12], [19.79, 22, 1.67, 1.25, -1.7]
      ] },
      { ...book['storm-orchard'].cast[1], model: 'Rocketbox Wood Male 01', route: [
        [0, 1.83, -0.57, 0.18, 0.8], [3.84, 5.72, 0.04, 1.1, east],
        [7.63, 9.55, -0.77, 1.4, 0], [10.93, 15.72, -0.76, 0.35, 2.36],
        [16.87, 18.84, -0.12, 0.98, east], [20.29, 22, -0.57, 0.18, 0.8]
      ] }
    ],
    lines: book['storm-orchard'].script as Story['lines']
  },
  'star-ferry': {
    title: 'The long way home',
    take: 2.16, pass: 5.04, install: 8.8,
    ...stations['star-ferry'],
    cast: [
      { ...book['star-ferry'].cast[0], model: 'Rocketbox Pilot Male 02', route: [
        [0, 0.49, -0.79, 0.8, 1.22], [1.64, 2.57, -1.22, -0.21, north],
        [4.39, 5.7, -0.14, 0.83, east], [7.37, 11.53, -0.67, 1.79, 2.8],
        [13.16, 17.84, -0.55, 0.64, 2.33], [19.24, 20.1, -0.08, 1.41, east],
        [21.21, 22, -0.79, 0.8, 1.22]
      ] },
      { ...book['star-ferry'].cast[1], model: 'Rocketbox Pilot Female 01', reaction: ['wave', 14.27, 18.05], route: [
        [0, 1.9, 1.62, 0.03, -0.92], [3.94, 5.87, 0.72, 0.83, west],
        [7.86, 9.44, 1.38, 1, 0], [11.08, 18.6, 0.6, 1.75, -3],
        [19.79, 19.91, 1.11, 0.87, north], [21.11, 22, 1.62, 0.03, -0.92]
      ] }
    ],
    lines: book['star-ferry'].script as Story['lines']
  }
}

const blend = (a: number, b: number, weight: number) => a + (b - a) * weight
function turn(from: number, to: number, weight: number) {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * weight
}

// Distance is integrated along the route so a walk clip can be sampled by
// stride length, including on a replay or a seek directly into a shot.
export function walk(route: Stop[], t: number) {
  let distance = 0
  for (let i = 0; i < route.length - 1; i++) {
    const [arrive, leave, x, z, facing] = route[i]
    const [end, next, tx, tz, target] = route[i + 1]
    const length = Math.hypot(tx - x, tz - z)
    const yaw = Math.atan2(tx - x, tz - z)
    const startTurn = leave - Math.min(0.4, (leave - arrive) * 0.5)
    const endTurn = end + Math.min(0.4, (next - end) * 0.5)
    if (t < leave) return { x, z, yaw: turn(facing, yaw, fade(t, startTurn, leave + 0.14)), distance, weight: 0 }
    if (t < endTurn) {
      const u = Math.min(1, (t - leave) / (end - leave))
      // Integrate smoothstep velocity analytically. Match the clip weight
      // and root displacement through acceleration and braking.
      const ramp = Math.min(.23, .23 / (end - leave))
      const ease = (v: number) => ramp * (v ** 3 - .5 * v ** 4)
      const f = u < ramp ? ease(u/ramp) : u > 1-ramp ? 1-ramp-ease((1-u)/ramp) : u-ramp/2
      const fraction = f / (1-ramp)
      const weight = pulse(u, 0, ramp, 1-ramp, 1)
      const bearing = turn(facing, yaw, fade(t, startTurn, leave + 0.14))
      return { x: blend(x, tx, fraction), z: blend(z, tz, fraction), distance: distance + length * fraction,
        yaw: turn(bearing, target, fade(t, end - 0.14, endTurn)), weight }
    }
    distance += length
  }
  const [, , x, z, yaw] = route[route.length - 1]
  return { x, z, yaw, distance, weight: 0 }
}

export type Pose = ReturnType<typeof walk>
function carry(pose: Pose, side: number): V {
  const { x, z, yaw } = pose
  return [x + 0.26 * Math.sin(yaw) + side * 0.14 * Math.cos(yaw),
    0.87 + 0.022 * pose.weight * Math.sin(pose.distance * 12),
    z + 0.26 * Math.cos(yaw) - side * 0.14 * Math.sin(yaw)]
}
function move(a: V, b: V, weight: number): V {
  return [blend(a[0], b[0], weight), blend(a[1], b[1], weight), blend(a[2], b[2], weight)]
}

export function storyAt(id: DioramaId, seconds: number) {
  const story = stories[id]
  const t = seconds % duration
  const { take, pass, install, cast, lines } = story
  const a = walk(cast[0].route, t)
  const b = walk(cast[1].route, t)
  // At the exchange both palms share the same space, either side of the handle.
  const between = move(carry(a, -1), carry(b, 1), fade(t, pass - 0.37, pass + 0.37))
  const lifted = move(story.start, between, fade(t, take, take + 0.44))
  const prop = move(lifted, story.socket, fade(t, install - 0.52, install))
  const owner = t < take ? 'stand' : t < pass ? 'first' : t < install ? 'second' : 'socket'
  const index = lines.filter(([at]) => t >= at).length - 1
  const [at, speaker, words] = lines[index]
  const { name, role } = cast[speaker]
  const line: StoryLine = { id, index, total: lines.length, activation: at === install, speaker: name, role, words, title: story.title }
  const effect = owner === 'socket' ? Math.min(10, t - install) : 0
  return {
    exploring: false, t, a, b, prop, owner, effect, speaker, line, speaking: t - at, attention: 0, asideTime: 0,
    firstGrip: pulse(t, take - 0.44, take, pass, pass + 0.37),
    secondGrip: pulse(t, pass - 0.37, pass, install, install + 0.42)
  }
}

export type StoryFrame = ReturnType<typeof storyAt>
