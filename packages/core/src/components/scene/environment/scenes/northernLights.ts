import { AvatarOptions } from '../../avatar/AvatarOptions'
import type { SceneSpec } from './sceneSpec'

/**
 * A jetty on a frozen lake, under the northern lights. Modelled, lit and baked by `scripts/rooms/northern_lights.py`.
 * The sky, the ice and what grows on it are `shows/NorthernLights.tsx`.
 */
export const northernLights: SceneSpec = {
  id: 'northern-lights',
  label: 'Ruby’s frozen lake',
  title: 'Frozen lake',
  about: 'Northern lights over the ice',
  card: 'Wake the lights',
  room: true,
  softShadow: 'deep',
  baked: {
    model: '/assets/environments/northern-lights.glb',
    far: '/assets/environments/northern-lights/far.webp',
    lights: [
      { kind: 'sky', color: '#86a6d6', ground: '#5c6a86', intensity: 0.95 },
      // The stars and the snow, from the front left.
      { kind: 'lamp', color: '#b8cef2', intensity: 1650, at: [-5, 7, 22], reach: 80 },
      // The ice lanterns on the jetty.
      { kind: 'lamp', color: '#ff9f4e', intensity: 9, at: [-1.9, 0.75, 0.55], reach: 5 }
    ]
  },
  host: AvatarOptions['Rocketbox Female 04'],
  guide: {
    hello:
      'Hey, you made it! I’m {name}. It’s freezing, but look at that sky. Shall we wake the northern lights?',
    setting:
      'The visitor can see a snowy wooden jetty on a frozen lake at night, with a camera on a tripod, a sled with a fur on it, lanterns made of ice, a brass bell on a post, a cabin with lit windows across the lake, dark firs, mountains, and faint northern lights over all of it.',
    topics: [
      {
        id: 'why',
        words: [
          'what are the northern lights',
          'causes the northern lights',
          'makes the northern lights',
          'do the northern lights work',
          'are the northern lights green',
          'colors are the northern lights',
          'what is an aurora',
          'what is the aurora',
          'causes the aurora',
          'does the aurora work',
          'is the aurora green',
          'what causes',
          'what makes them',
          'why green',
          'green',
          'purple',
          'color',
          'colors',
          'colour',
          'colours',
          'how do they work'
        ],
        line: 'The green comes from oxygen, sixty miles up and more. Particles that the Sun throws out hit it, and it glows like a neon sign.'
      },
      {
        id: 'photo',
        words: [
          'photograph',
          'photograph the northern lights',
          'photo of the northern lights',
          'photos of the northern lights',
          'picture of the northern lights',
          'pictures of the northern lights',
          'photo tip',
          'photo tips',
          'camera settings',
          'exposure',
          'shutter',
          'battery',
          'take a picture'
        ],
        line: 'Set the camera on something solid, open the lens wide, and let it look for about ten seconds. And keep a spare battery in your pocket, because the cold drains them.'
      },
      {
        id: 'cold',
        words: [
          'cold',
          'freezing',
          'is it safe',
          'safe',
          'is the ice safe',
          'is the lake safe',
          'walk on the ice',
          'walk on the lake',
          'skate on the lake',
          'on the frozen lake',
          'thick',
          'how thick is the ice',
          'warm'
        ],
        line: 'Wear layers and keep moving. And never walk out on a frozen lake unless somebody local has checked the ice.'
      },
      {
        id: 'cabin',
        words: ['cabin', 'house', 'hut', 'windows', 'who lives there'],
        line: 'That’s where the soup is. I left the lights on, so I can find my way back.'
      },
      {
        id: 'galaxy',
        words: ['milky way', 'galaxy', 'galaxies', 'band of stars', 'band of light', 'pale band', 'band in the sky'],
        line: 'That pale band is the Milky Way. It’s our own galaxy, seen from the inside.'
      },
      {
        id: 'how',
        words: [
          'how are you',
          'how are things',
          "how's it going",
          'how is it going',
          'how do you do',
          'how do you feel'
        ],
        line: 'Cold toes, happy heart. I wouldn’t trade this for a beach.',
        emotion: 'happy'
      },
      {
        id: 'real',
        words: [
          'are you real',
          'real person',
          'human',
          'robot',
          'a bot',
          'an ai',
          'are you alive',
          'recorded'
        ],
        line: 'I’m a character in this app, and my lines here were written in advance. The lake is made up too, but what I say about the lights is true.'
      },
      {
        id: 'thanks',
        words: ['thanks', 'thank you', 'cheers', 'lovely place', 'beautiful place', 'beautiful', 'pretty'],
        line: 'Anytime. Good views are better with company.',
        emotion: 'happy'
      },
      {
        id: 'bye',
        words: [],
        line: 'Take care, and look north on the way home.',
        emotion: 'happy'
      }
    ],
    otherwise:
      'My answers here were written in advance, and I don’t have one for that. Ask me about the northern lights, the crystals, or how to photograph them.',
    asks: [
      { label: 'Wake the sky', ask: 'Wake the lights' },
      { label: 'Grow the crystals', ask: 'Grow the crystals' }
    ]
  },
  effects: {
    aurora: {
      glow: '/assets/environments/northern-lights/light-aurora.webp',
      farGlow: '/assets/environments/northern-lights/far-aurora.webp',
      rise: 4.5,
      fall: 5,
      rest: 0.22,
      sound: { src: '/assets/environments/northern-lights/aurora.mp3', loop: 40, volume: 0.46 },
      struck: { src: '/assets/environments/northern-lights/bell.mp3', volume: 1.3 },
      light: { kind: 'sun', color: '#4feeb0', intensity: 5.5, from: [-0.9, 4, -0.9] }
    },
    crystals: {
      glow: '/assets/environments/northern-lights/light-crystals.webp',
      rise: 6.5,
      fall: 4,
      sound: { src: '/assets/environments/northern-lights/crystals.mp3', loop: 30, volume: 0.9 },
      light: { kind: 'sun', color: '#9fdcff', intensity: 3.4, from: [3, 0.7, 0.9] }
    }
  },
  look: {
    cameraDistance: 2.9,
    portraitCameraDistance: 3.3,
    cameraTargetDrop: 0.06,
    portraitCameraTargetDrop: 0.02,
    iblIntensity: 0.03,
    rigScale: 0.05
  },
  stage: {
    floor: {
      bounds: [
        [
          { x: -2.45, z: -2.25 },
          { x: 2.45, z: -2.25 },
          { x: 2.45, z: 2.8 },
          { x: -2.45, z: 2.8 }
        ]
      ],
      objects: [
        // The sled.
        [
          { x: 1.52, z: -0.62 },
          { x: 2.12, z: -0.94 },
          { x: 2.62, z: 0.1 },
          { x: 2.02, z: 0.42 }
        ],
        // The crate with the ice lanterns.
        [
          { x: -2.42, z: 0.1 },
          { x: -1.82, z: 0.1 },
          { x: -1.82, z: 0.7 },
          { x: -2.42, z: 0.7 }
        ]
      ],
      circles: [
        // The tripod, and the two posts at the end of the jetty: the one with the bell, and the frosted one.
        { x: -2, z: -0.7, radius: 0.34, of: 'camera' },
        { x: -2.15, z: -2.05, radius: 0.16, of: 'aurora' },
        { x: 2.15, z: -2.05, radius: 0.16, of: 'crystals' }
      ]
    },
    start: { x: 0, z: 0, yaw: 0 },
    things: [
      {
        id: 'aurora',
        label: 'Northern lights',
        words: [
          'northern lights',
          'polar lights',
          'aurora',
          'aurora borealis',
          'lights',
          'sky',
          'night sky',
          'stars',
          'bell',
          'brass bell',
          'bell post'
        ],
        at: [-1.2, 3.6, -4.4],
        stand: { x: -1.72, z: -1.72 },
        size: [5, 2.4, 0.4],
        line: 'Those are the northern lights. The bell on this post wakes them up, and calms them down again.',
        use: {
          on: 'Wake the lights',
          off: 'Calm the sky',
          onWords: [
            'northern lights',
            'ring the bell',
            'wake the northern lights',
            'wake the aurora',
            'wake up the sky',
            'start the aurora',
            'wake the sky'
          ],
          offWords: [
            'ring the bell',
            'let the lights rest',
            'calm the northern lights',
            'calm the aurora',
            'stop the aurora',
            'dim the aurora',
            'calm the lights'
          ],
          line: 'Here they come. I have seen this a hundred times, and it still gets me.',
          hand: [-2.03, 1.22, -1.95],
          stepBack: true
        }
      },
      {
        id: 'crystals',
        label: 'Ice crystals',
        words: [
          'crystals',
          'crystal',
          'ice crystals',
          'ice flowers',
          'frost flowers',
          'flowers of ice',
          'flowers',
          'ice',
          'lake',
          'frozen lake',
          'frost',
          'frosted post',
          'frosty post',
          'frozen post',
          'icy post',
          'white post',
          'post'
        ],
        at: [1.9, 0.7, -3.7],
        stand: { x: 1.62, z: -1.68 },
        size: [1.8, 2.2, 1.4],
        line: 'See the post that is white with frost? Touch it, and flowers of ice grow right out of the lake.',
        use: {
          on: 'Grow the crystals',
          off: 'Melt the crystals',
          onWords: [
            'crystals',
            'ice crystals',
            'grow the ice',
            'let the crystals grow',
            'make the crystals grow',
            'see the crystals grow',
            'watch the crystals grow',
            'show me the crystals grow',
            'see the ice grow',
            'grow the flowers',
            'grow the ice flowers',
            'make the flowers grow',
            'see the flowers grow',
            'more crystals',
            'freeze the lake',
            'touch the post',
            'touch the frosted post',
            'touch the frosty post',
            'make crystals',
            'make it freeze'
          ],
          offWords: ['melt the ice', 'melt the flowers', 'thaw the lake', 'stop the crystals'],
          line: 'Listen, it sings! Real frost flowers fit in your hand. I asked for big ones.',
          hand: [2.04, 1.06, -1.94],
          stepBack: true
        }
      },
      {
        id: 'camera',
        label: 'Camera',
        words: ['camera', 'tripod', 'lens', 'photo camera'],
        at: [-2, 1.35, -0.7],
        stand: { x: -1.3, z: -1.1 },
        size: [0.4, 0.5, 0.4],
        line: 'My camera sees more color at night than we do, because it can keep its eye open and collect the light.'
      },
      {
        id: 'lantern',
        label: 'Ice lanterns',
        words: ['ice lanterns', 'ice lantern', 'lantern', 'lanterns', 'lamp', 'lamps', 'candle', 'candles', 'crate'],
        at: [-2.12, 0.62, 0.4],
        stand: { x: -1.42, z: -0.12 },
        size: [0.6, 0.45, 0.6],
        line: 'Fill a bucket with water and leave it out overnight. The outside freezes first, so you can pour out the middle and put a candle in.'
      }
    ],
    seats: [
      {
        id: 'sled',
        label: 'Sled',
        words: ['sled', 'sledge', 'sleigh', 'fur', 'bench', 'seat', 'blanket'],
        x: 1.98,
        z: -0.2,
        yaw: -1.13,
        height: 0.45
      }
    ]
  }
}
