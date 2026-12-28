import { AvatarOptions } from '../../avatar/AvatarOptions'
import type { SceneSpec } from './sceneSpec'

/**
 * The lounge of a starship, with a black hole outside its window. Modelled, lit and baked by
 * `scripts/rooms/star_deck.py`. All that is outside, and what floats over the table, is `shows/StarDeck.tsx`.
 */
export const starDeck: SceneSpec = {
  id: 'star-deck',
  label: 'Oscar’s star deck',
  title: 'Star deck',
  about: 'A lounge with a black hole outside',
  room: true,
  softShadow: true,
  baked: {
    model: '/assets/environments/star-deck.glb',
    lights: [
      { kind: 'sky', color: '#ffe2c4', ground: '#a87b52', intensity: 0.72 },
      // The round light in the ceiling, but from farther off, so that he is as bright at the window as in the middle.
      { kind: 'lamp', color: '#ffe7cd', intensity: 1300, at: [5.5, 10.4, 12], reach: 60 }
    ]
  },
  host: AvatarOptions['Rocketbox Male 07 Navy'],
  guide: {
    hello:
      'Welcome aboard. I’m {name}. I drew this lounge, and the best thing about it is that the view can change. Shall we make the jump?',
    setting:
      'The visitor can see the round lounge of a starship with a tall curved window, outside it a black hole in a ring of glowing gas or, after a jump, a planet with rings, a helm with one big lever, a table with a glowing model of the ship, a curved sofa, and a small tree in a planter.',
    topics: [
      {
        id: 'design',
        words: [
          'your design',
          'your work as an architect',
          'who designed this',
          'design this room',
          'design this lounge',
          'what makes a good room',
          'why this window'
        ],
        line: 'I drew the whole lounge around this window. A good room is one that makes you look up.',
        emotion: 'happy'
      },
      {
        id: 'edge',
        words: [
          'what is a black hole',
          "what's a black hole",
          'about the black hole',
          'about black holes',
          'gravity',
          'event horizon',
          'can light escape',
          'the edge',
          'get out',
          'escape',
          'black hole swallow us',
          'black hole swallow the ship'
        ],
        line: 'A black hole’s gravity is so strong that nothing gets back out past the edge, not even light.'
      },
      {
        id: 'planet',
        words: ['planet', 'planets', 'rings', 'moon', 'moons', 'saturn'],
        line: 'The planet with the rings is made up, but Saturn has rings like that. They’re mostly ice, from dust to pieces as big as a house.'
      },
      {
        id: 'ring',
        words: [
          'ring of light',
          'glowing ring',
          'that ring',
          'the ring',
          'ring around the black hole',
          'black hole glow',
          'black hole glowing',
          'gas',
          'glow',
          'why does it glow',
          'orange',
          'over the top'
        ],
        line: 'The ring around a black hole is hot gas on its way in. You even see the far side of it, over the top, because gravity bends its light around the hole.'
      },
      {
        id: 'size',
        words: [
          'how big is it',
          'how big is the black hole',
          'how big is a black hole',
          'how big are black holes',
          'how heavy',
          'how heavy is the black hole',
          'how heavy is a black hole',
          'size of the black hole',
          'make a black hole',
          'squeeze',
          'our sun',
          'the sun'
        ],
        line: 'To make one from our Sun, you’d have to squeeze the whole thing into a ball less than four miles wide.'
      },
      {
        id: 'time',
        words: [
          'slower',
          'clocks',
          'clock',
          'time travel',
          'fall in',
          'falls in',
          'into the black hole',
          'into a black hole',
          'inside the black hole',
          'inside a black hole',
          'inside it',
          'dangerous',
          'is the black hole dangerous',
          'are black holes dangerous'
        ],
        line: 'Clocks run slower close to a black hole. A few hours down there could be years for everybody up here.'
      },
      {
        id: 'faster',
        words: ['faster than light', 'speed of light', 'how fast', 'warp', 'hyperspace', 'is that possible'],
        line: 'The jump is make-believe. Nothing we know of travels faster than light, and light itself takes four years to reach the nearest star after the Sun.'
      },
      {
        id: 'cloud',
        // Not "the cloud", where some people suspect their data.
        words: [
          'those clouds',
          'that cloud',
          'are the clouds',
          'about the clouds',
          'clouds out there',
          'colored clouds',
          'gas cloud',
          'red cloud',
          'blue cloud',
          'red stuff',
          'blue stuff',
          'nebula',
          'nebulas',
          'nebulae'
        ],
        line: 'Those colored clouds are gas and dust. New stars are born inside clouds like that.'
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
        line: 'Never better, thank you. The view changes, and the sofa stays where I put it.',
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
        line: 'I’m a character in this app, and my lines here were written in advance. The ship is invented, but what I say about space is true.'
      },
      {
        id: 'thanks',
        words: ['thanks', 'thank you', 'cheers', 'lovely place', 'beautiful place', 'beautiful'],
        line: 'My pleasure. A good room is one that makes you look up.',
        emotion: 'happy'
      },
      {
        id: 'bye',
        words: [],
        line: 'Safe travels, then. Watch your step in the airlock.',
        emotion: 'happy'
      }
    ],
    otherwise:
      'My answers here were written in advance, and I don’t have one for that. Ask me about the black hole, the shield, or why the ring glows.',
    asks: [
      { label: 'Make the jump', ask: 'Start the jump' },
      { label: 'Raise the shield', ask: 'Raise the shield' }
    ]
  },
  effects: {
    // The glow of the gas round the black hole, which stays behind when the ship jumps.
    hole: {
      glow: '/assets/environments/star-deck/light-hole.webp',
      rest: 1,
      unless: 'helm',
      light: { kind: 'sun', color: '#ff9a3c', intensity: 14, from: [5.5, 2.6, -6.6] },
      shade: { bright: [2.8, 2, 1.2], wide: 0.4, at: [[-1.3, 5.9, -13.5]] }
    },
    helm: {
      glow: '/assets/environments/star-deck/light-helm.webp',
      rise: 5,
      fall: 4,
      sound: { src: '/assets/environments/star-deck/jump.mp3', loop: 30, volume: 0.55 },
      light: { kind: 'sun', color: '#8fc4ff', intensity: 7, from: [-3.4, 3.4, -8.6] },
      shade: { bright: [1.5, 3.6, 10], wide: 1.6, at: [[-4.6, 5.6, -12.5]] }
    },
    shield: {
      glow: '/assets/environments/star-deck/light-shield.webp',
      rise: 2.6,
      fall: 1.8,
      sound: { src: '/assets/environments/star-deck/shield.mp3', loop: 28, volume: 0.26 },
      // From no farther behind him, or his outline would shine like that of a picture badly cut out.
      light: { kind: 'sun', color: '#6ff0dc', intensity: 4, from: [-8, 1.6, -2.2] }
    }
  },
  look: {
    cameraDistance: 2.9,
    portraitCameraDistance: 3.3,
    cameraTargetDrop: 0.06,
    portraitCameraTargetDrop: 0.02,
    indoors: true,
    iblIntensity: 0.06,
    rigScale: 0.08
  },
  stage: {
    floor: {
      bounds: [
        [
          { x: -1.35, z: -3.85 },
          { x: 1.35, z: -3.85 },
          { x: 2.55, z: -3.18 },
          { x: 3.5, z: -2.05 },
          { x: 3.85, z: -0.9 },
          // Round the tree, so that a view that is turned goes round its leaves as well.
          { x: 3.4, z: -0.8 },
          { x: 2.55, z: -0.62 },
          { x: 2.35, z: -0.05 },
          { x: 2.3, z: 0.7 },
          { x: 2.6, z: 1.25 },
          { x: 3.5, z: 1.6 },
          { x: 3.35, z: 2.3 },
          { x: 2.2, z: 3.3 },
          { x: -2.2, z: 3.3 },
          { x: -3.35, z: 2.3 },
          { x: -3.85, z: 0.9 },
          { x: -3.85, z: -0.9 },
          { x: -3.5, z: -2.05 },
          { x: -2.55, z: -3.18 }
        ]
      ],
      objects: [
        // The helm, which faces the window.
        [
          { x: 1.18, z: -2.42 },
          { x: 2.1, z: -1.98 },
          { x: 1.88, z: -1.52 },
          { x: 0.96, z: -1.96 }
        ],
        // The sofa, along the wall on the left.
        [
          { x: -3.72, z: -0.62 },
          { x: -2.88, z: -0.34 },
          { x: -3.36, z: 1.22 },
          { x: -4.2, z: 0.94 }
        ]
      ],
      circles: [
        // The table with the model of the ship, and the tree.
        { x: -1.62, z: -1.72, radius: 0.5, of: 'shield' },
        { x: 3.1, z: 0.35, radius: 0.5, of: 'tree' }
      ]
    },
    start: { x: 0, z: 0, yaw: 0 },
    things: [
      {
        id: 'hole',
        label: 'Window',
        words: ['black hole', 'hole', 'window', 'view', 'outside', 'outer space', 'deep space', 'stars', 'big window'],
        at: [0, 2.4, -4.6],
        // On this side, as the planet hangs on the other.
        stand: { x: 0.95, z: -3.2 },
        size: [4.4, 2.6, 0.5],
        line: 'I drew the whole lounge around this window. There’s a black hole on one side of the jump, and a world with rings on the other.'
      },
      {
        id: 'helm',
        label: 'Helm',
        words: [
          'helm',
          'jump',
          'lever',
          'controls',
          'flight controls',
          'control panel',
          'control desk',
          'panel',
          'dashboard',
          'cockpit',
          'console',
          'steering',
          'steering wheel',
          'engine',
          'engines'
        ],
        at: [1.53, 1.05, -1.97],
        // Beside it, so that the lever and his hand are in plain sight.
        stand: { x: 0.72, z: -1.72 },
        size: [1, 0.6, 0.7],
        line: 'The big lever is all you need. Push it, and the stars turn into lines until we’re somewhere else.',
        use: {
          on: 'Start the jump',
          off: 'Fly back',
          onWords: [
            'push the lever',
            'jump',
            'make the jump',
            'make a jump',
            'jump somewhere else',
            'jump to light speed',
            'take us to the planet',
            'fly to the planet',
            'go to the planet',
            'punch it',
            'engage'
          ],
          offWords: [
            'pull the lever',
            'jump back',
            'take us back',
            'jump back to the black hole',
            'take us back to the black hole',
            'fly back to the black hole',
            'go back to the black hole',
            'return to the black hole',
            'stop the jump'
          ],
          line: 'Hold on to something. Nothing we know of flies this fast, so enjoy it while it lasts. Those rings are ice and rock, wider than ten Earths, and mostly thinner than a house is tall.',
          hand: [1.36, 1.07, -1.72],
          stepBack: true
        }
      },
      {
        id: 'shield',
        label: 'Ship model',
        words: [
          'ship model',
          'model ship',
          'model of the ship',
          'ship',
          'starship',
          'spaceship',
          'space ship',
          'glowing ship',
          'shield',
          'shields',
          'force field',
          'table',
          'glowing table',
          'hologram',
          'hologram table',
          'holo table',
          'holographic table',
          'hologram ship',
          'holographic ship',
          'projector'
        ],
        at: [-1.62, 1.2, -1.72],
        stand: { x: -0.86, z: -2.02 },
        size: [0.95, 0.7, 0.95],
        line: 'This is the ship we’re standing in, drawn in light. The table also works the shield.',
        use: {
          on: 'Raise the shield',
          off: 'Lower the shield',
          onWords: [
            'shields',
            'raise the shields',
            'shields up',
            'shield up',
            'engage the shield',
            'engage the shields',
            'activate the shield',
            'activate the shields',
            'protect the ship',
            'start the shields'
          ],
          offWords: [
            'lower the shields',
            'shields down',
            'shield down',
            'drop the shield',
            'drop the shields',
            'deactivate the shield',
            'deactivate the shields',
            'disengage the shield',
            'disengage the shields',
            'stop the shields'
          ],
          line: 'Shield up. Real space stations use thin metal plates, which break up the grit before it reaches the wall.',
          hand: [-1.24, 0.96, -1.86],
          stepBack: true
        }
      },
      {
        id: 'tree',
        label: 'Tree',
        words: ['tree', 'potted tree', 'plant', 'plants', 'potted plant', 'planter', 'leaves', 'garden', 'bonsai'],
        at: [3.1, 1.25, 0.35],
        stand: { x: 2.3, z: -0.8 },
        size: [0.9, 1.6, 0.9],
        line: 'Every ship needs something that grows. Astronauts on the real space station have raised their own lettuce, and eaten it.'
      }
    ],
    seats: [
      {
        id: 'sofa',
        label: 'Sofa',
        words: ['sofa', 'couch', 'seat', 'window seat', 'bench', 'cushion', 'cushions', 'pillow', 'pillows'],
        x: -3.22,
        z: 0.39,
        yaw: 1.27,
        height: 0.45
      }
    ]
  }
}
