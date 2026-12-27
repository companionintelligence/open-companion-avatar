import { AvatarOptions } from '../../avatar/AvatarOptions'
import type { SceneSpec } from './sceneSpec'

/**
 * A ruined courtyard by moonlight, and a gate in it that still opens. Modelled, lit and baked by
 * `scripts/rooms/old_gate.py`. The fires, the other world and the sky are `shows/OldGate.tsx`.
 */
export const oldGate: SceneSpec = {
  id: 'old-gate',
  label: 'Arthur’s old gate',
  title: 'Old gate',
  about: 'A ruined gate that still opens',
  card: 'Open the gate',
  room: true,
  softShadow: 'deep',
  baked: {
    model: '/assets/environments/old-gate.glb',
    far: '/assets/environments/old-gate/far.webp',
    lights: [
      { kind: 'sky', color: '#7f9cd8', ground: '#3f3a40', intensity: 0.8 },
      // The Moon, from the right behind the gate.
      { kind: 'sun', color: '#a9c4ff', intensity: 2.6, from: [2.6, 3, -5.4] },
      { kind: 'lamp', color: '#b4c8ee', intensity: 14, at: [2.1, 2.3, 2.8], reach: 10 }
    ]
  },
  host: AvatarOptions['Rocketbox Male 13 Blue'],
  guide: {
    hello:
      'Good evening, and mind the loose stones. I’m {name}. They say this gate still opens. Shall we try it?',
    setting:
      'The visitor can see a ruined courtyard in the woods by moonlight, with a tall stone arch on two steps, an iron fire bowl on either side of it, a carved marker stone, broken columns with ivy on them, and a field table with old maps and a lantern.',
    topics: [
      {
        id: 'arch',
        words: ['keystone', 'mortar', 'stand up', 'stay up', 'fall down', 'collapse', 'hold itself up'],
        line: 'An arch stands because every stone leans on the next one. The keystone at the top goes in last, and after that it holds itself up.'
      },
      {
        id: 'age',
        words: [
          'how old',
          'who built',
          'built it',
          'built this',
          'romans',
          'roman',
          'ancient',
          'centuries',
          'history'
        ],
        line: 'This place is invented, but the craft is not. The Romans built stone bridges on arches like this one, and people still walk across them.'
      },
      {
        id: 'world',
        words: [
          'other world',
          'another world',
          'other side',
          'desert',
          'planet',
          'where does it lead',
          'where does it go',
          'where does the gate lead',
          'where does the gate go',
          'behind the gate',
          'through the gate',
          'go through'
        ],
        line: 'I have never been through. It’s always afternoon over there, and the planet in the sky never sets.'
      },
      {
        id: 'aqueduct',
        words: ['aqueduct', 'viaduct', 'bridge', 'row of arches', 'arches', 'arches over there', 'arches back there'],
        line: 'That long row of arches is an aqueduct. It carried water to a town, and gravity did all the work.'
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
        line: 'Very well, thank you. I have a fire, a ruin and somebody to tell stories to.',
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
        line: 'I’m a character in this app, and my lines here were written in advance. The gate is invented, but the history I tell is true.'
      },
      {
        id: 'thanks',
        words: ['thanks', 'thank you', 'cheers', 'lovely place', 'beautiful place', 'beautiful'],
        line: 'You’re very welcome. Curiosity is the best company there is.',
        emotion: 'happy'
      },
      {
        id: 'bye',
        words: [],
        line: 'Good night, then. Tread carefully, and leave the gate as you found it.',
        emotion: 'happy'
      }
    ],
    otherwise:
      'My answers here were written in advance, and I don’t have one for that. Ask me about the gate, the fires, or who built the arch.',
    asks: [
      { label: 'The gate', ask: 'Open the gate' },
      { label: 'Who built it?', ask: 'Who built it?' }
    ]
  },
  effects: {
    gate: {
      glow: '/assets/environments/old-gate/light-gate.webp',
      rise: 5,
      fall: 1.6,
      lightFrom: 0.5,
      sound: { src: '/assets/environments/old-gate/gate.mp3', loop: 32, volume: 0.7 },
      light: { kind: 'sun', color: '#ffc27a', intensity: 6, from: [2.3, 1.5, -3.3] },
      shade: { bright: [1.2, 0.6, 0.25], wide: 0.7, at: [[-0.2, 2.1, -4.2]] }
    },
    fire: {
      glow: '/assets/environments/old-gate/light-fire.webp',
      rise: 1.8,
      fall: 1.4,
      rest: 0.08,
      flicker: 0.1,
      sound: { src: '/assets/environments/old-gate/fire.mp3', loop: 36, volume: 0.84 },
      light: { kind: 'lamp', color: '#ff9d4d', intensity: 26, at: [-2.6, 1.5, 1.3], reach: 10 },
      shade: {
        bright: [0.8, 0.3, 0.06],
        wide: 0.2,
        at: [
          [-1.18, 1.45, -2.9],
          [1.18, 1.45, -2.9]
        ]
      }
    }
  },
  look: {
    cameraDistance: 2.9,
    portraitCameraDistance: 3.7,
    cameraTargetDrop: 0.16,
    portraitCameraTargetDrop: 0,
    iblIntensity: 0.05,
    rigScale: 0.08
  },
  stage: {
    floor: {
      bounds: [
        [
          { x: -2.9, z: -3 },
          { x: 2.9, z: -3 },
          { x: 2.9, z: 2.7 },
          { x: -2.9, z: 2.7 }
        ]
      ],
      objects: [
        // The field table with the maps.
        [
          { x: -2.92, z: -0.63 },
          { x: -1.94, z: -0.98 },
          { x: -1.74, z: -0.42 },
          { x: -2.72, z: -0.07 }
        ],
        // The fallen stone to sit on.
        [
          { x: 1.86, z: -0.9 },
          { x: 2.95, z: -0.39 },
          { x: 2.74, z: 0.06 },
          { x: 1.65, z: -0.45 }
        ]
      ],
      circles: [
        // The two fire bowls, and the marker stone.
        { x: 1.18, z: -2.9, radius: 0.36, of: 'fire' },
        { x: -1.18, z: -2.9, radius: 0.36, of: 'fire' },
        { x: -2.25, z: -2.95, radius: 0.28, of: 'gate' }
      ]
    },
    start: { x: 0, z: 0, yaw: 0 },
    things: [
      {
        id: 'gate',
        label: 'Gate',
        words: [
          'gate',
          'old gate',
          'stone gate',
          'magic gate',
          'arch',
          'stone arch',
          'archway',
          'gateway',
          'door',
          'doorway',
          'portal',
          'magic portal',
          'marker stone',
          'stone marker',
          'marker',
          'glowing stone',
          'signs',
          'symbols',
          'runes'
        ],
        at: [0, 1.6, -4.2],
        stand: { x: -2.3, z: -2.3 },
        size: [2.6, 2.6, 0.9],
        line: 'This is the old gate. Touch the marker stone here, and the signs on the arch wake up one by one.',
        use: {
          on: 'Open the gate',
          off: 'Close the gate',
          onWords: [
            'wake the gate',
            'try the gate',
            'try it',
            'touch the stone',
            'touch the marker stone',
            'touch the marker',
            'touch the stone marker',
            'touch the glowing stone',
            'open the stone gate',
            'open the magic gate',
            'open the arch',
            'open the archway',
            'open the gateway',
            'open the door',
            'open the doorway',
            'activate the gate',
            'open the portal',
            'open the magic portal',
            'start the portal',
            'activate the portal'
          ],
          offWords: [
            'shut the gate',
            'close the stone gate',
            'close the magic gate',
            'close the arch',
            'close the archway',
            'close the door',
            'shut the door',
            'close the portal',
            'stop the portal'
          ],
          line: 'Stand back a little. Do you feel the warm wind? That is another world’s afternoon.',
          hand: [-2.13, 1.05, -2.8],
          stepBack: true
        }
      },
      {
        id: 'fire',
        label: 'Fire bowls',
        words: [
          'fire',
          'fires',
          'fire bowl',
          'fire bowls',
          'fire basket',
          'fire baskets',
          'flames',
          'torch',
          'torches',
          'brazier',
          'braziers',
          'bowl',
          'warm our hands'
        ],
        at: [1.18, 1.15, -2.9],
        stand: { x: 0.3, z: -2.02 },
        size: [0.65, 1.1, 0.65],
        line: 'Baskets of burning wood lit gates and camps long before anybody had a street lamp.',
        use: {
          on: 'Light the fires',
          off: 'Douse the fires',
          onWords: ['start the fire', 'make a fire', 'light the fire', 'light the bowls'],
          offWords: [
            'douse the fire',
            'put out the fires',
            'put out the fire',
            'blow out the fires',
            'blow out the fire',
            'extinguish the fires',
            'extinguish the fire',
            'stop the fire',
            'put it out',
            'put them out'
          ],
          line: 'There they go. Firelight never holds still, and so old carvings seem to move in it.',
          // Held out to the warmth, and not laid on hot iron.
          hand: [0.72, 1.1, -2.44],
          running: true,
          stepBack: true
        }
      },
      {
        id: 'maps',
        label: 'Maps',
        words: ['maps', 'map', 'table', 'field table', 'camp table', 'papers', 'lantern', 'compass'],
        at: [-2.33, 0.8, -0.53],
        stand: { x: -1.42, z: -1.02 },
        size: [1.04, 0.3, 0.6],
        line: 'Old maps show what people knew, and what they feared. Where the knowledge ended, some of them drew monsters.'
      },
      {
        id: 'column',
        label: 'Broken column',
        words: [
          'column',
          'columns',
          'broken column',
          'stone column',
          'pillar',
          'pillars',
          'broken pillar',
          'stone pillar',
          'ruins',
          'ruin',
          'ivy'
        ],
        at: [3.5, 1.3, -2.7],
        stand: { x: 2.45, z: -2.15 },
        size: [0.8, 2.5, 0.8],
        line: 'This column once held up a roof. It’s stacked from round stones called drums, because one long stone would have been far harder to move.'
      }
    ],
    seats: [
      {
        id: 'stone',
        label: 'Fallen stone',
        words: ['stone', 'fallen stone', 'bench', 'stone bench', 'seat', 'rock', 'blanket'],
        x: 2.3,
        z: -0.42,
        yaw: -0.44,
        height: 0.47
      }
    ]
  }
}
