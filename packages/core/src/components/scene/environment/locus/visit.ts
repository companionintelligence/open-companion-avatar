import type { Vec3 } from '@ci-avatar/engine/walk'
import { LOCUS_SCENES, type LocusId } from '../../../gallery/locusScenes'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import type { SceneSpec } from '../scenes/sceneSpec'
import { layouts } from './layouts'
import { stories } from './stories'

// The existing studio supplies one selectable character. No machine-room cast,
// recorded tour or journey state should be attached to a remote composition.
const guides = [
  'Rocketbox Male 05', 'Rocketbox Female 01', 'Rocketbox Female 02', 'Rocketbox Male 01',
  'Rocketbox Female 09', 'Rocketbox Male 04', 'Rocketbox Female 04', 'Rocketbox Male 09'
] as const

export function suggestedGuide(id: LocusId) {
  return AvatarOptions[guides[LOCUS_SCENES.findIndex(item => item.id === id) % guides.length]]
}

const visits = new Map<LocusId, SceneSpec>()

/** One stable stage per composition. Changing the UI must not restart a walk. */
export function locusVisit(id: LocusId): SceneSpec {
  const cached = visits.get(id)
  if (cached) return cached
  const { title, about } = LOCUS_SCENES.find(item => item.id === id)!
  const { room, sight, clue, words, question, answer, response } = stories[id]
  const { floor, left, right, distance } = layouts[room]
  // Keep the stand clear of the rail carriage seat and the gallery window frame.
  const offset = id === 'ocean-line' ? 0.17 : id === 'rainy-crescent' ? 0.31 : 0.42
  const target: Vec3 = [right.x + offset, 1.04, right.z - (id === 'ocean-line' ? 0.39 : 0.18)]
  const show = 'Show me the ' + sight
  const dark = ['starry-night', 'fireworks', 'aurora', 'event-horizon', 'orbit'].includes(id)
  const scene: SceneSpec = {
    id: 'none', locus: id, label: title, title, about, room: true, softShadow: true,
    look: {
      cameraDistance: distance, portraitCameraDistance: distance, cameraTargetDrop: 0.38,
      portraitCameraTargetDrop: 0.26, closest: 0.6, touchEyeHeight: 2,
      iblIntensity: dark ? 0.11 : 0.31, rigScale: dark ? 0.42 : 0.79
    },
    stage: {
      floor, start: { x: 0, z: 0, yaw: 0 }, seats: [],
      things: [
        {
          id: 'view', label: sight.charAt(0).toUpperCase() + sight.slice(1),
          words: [sight.toLowerCase(), 'view', 'scenery', 'horizon'], stand: left,
          at: [left.x - 0.5, 1.65, left.z - 1.9], size: [1.15, 0.84, 0.35], line: clue, lineOnArrival: true
        },
        {
          id: 'signal', label: 'Signal', words: ['signal', 'beacon', 'signal lamp'], stand: right,
          at: target, size: [0.42, 0.6, 0.42], line: 'This is our signal lamp. Shall we switch it on?',
          use: {
            on: 'Turn on the signal', off: 'Turn off the signal',
            onWords: ['light the signal', 'send the signal', 'light the beacon', 'signal on'],
            offWords: ['signal off', 'extinguish the beacon'], hand: target, line: response
          }
        }
      ]
    },
    guide: {
      hello: 'I’m {name}. Welcome to ' + title + '. Shall I show you the ' + sight + '?',
      setting: 'The visitor can see ' + sight + ' in ' + title + '. ' + clue + ' ' + answer + ' Your portable signal lamp is nearby.',
      asks: [{ label: 'Show me', ask: show, icon: 'walk' }, { label: 'Our story', ask: question, icon: 'book' }],
      topics: [
        { id: 'story', words: [question.toLowerCase().replace(/\?$/, ''), ...words, 'our story', 'your story'], line: answer },
        { id: 'real', words: ['are you real', 'who made this'], line: 'I’m an Open Companion avatar visiting a scene made by Locus.' },
        { id: 'bye', words: [], line: 'Safe travels. I’ll see you at the next stop.' }
      ],
      otherwise: 'My replies here are scripted. Ask me about the ' + sight + ' or say “turn on the signal”.'
    }
  }
  visits.set(id, scene)
  return scene
}
