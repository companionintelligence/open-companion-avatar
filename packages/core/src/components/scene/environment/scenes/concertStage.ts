import { AvatarOptions } from '../../avatar/AvatarOptions'
import type { SceneSpec } from './sceneSpec'

/**
 * A concert stage an hour before the doors open. Modelled, lit and baked by `scripts/rooms/concert_stage.py`. The smoke,
 * the sparks and the beams are `shows/ConcertStage.tsx`.
 */
export const concertStage: SceneSpec = {
  id: 'concert-stage',
  label: 'Simon’s stage',
  title: 'Concert stage',
  about: 'Smoke, sparks and lights before the show',
  card: 'Start the lights',
  room: true,
  softShadow: true,
  baked: {
    model: '/assets/environments/concert-stage.glb',
    lights: [
      { kind: 'sky', color: '#b9b4d8', ground: '#4a3a48', intensity: 0.9 },
      // The lamps behind, pink from the left and teal from the right.
      { kind: 'lamp', color: '#ff62b2', intensity: 130, at: [-3, 2.7, -2.7], reach: 12 },
      { kind: 'lamp', color: '#5cc4ff', intensity: 90, at: [3, 2.7, -2.7], reach: 12 }
    ]
  },
  host: AvatarOptions['Rocketbox Male 09'],
  guide: {
    hello:
      'Evening! I’m {name}. I do the sound and the lights. Doors open in an hour, so we have the whole stage to ourselves. Want to see the sparks?',
    setting:
      'The visitor can see a concert stage before the show, with a drum kit on a riser, guitar amplifiers, two spark fountains, smoke machines, a light board on the right, flight cases, a big frame with lamps and a mirror ball overhead, and a dark curtain at the back.',
    topics: [
      {
        id: 'beams',
        words: ['beam', 'beams', 'see the light', 'why smoke', 'what is the smoke for', 'haze', 'fog'],
        line: 'You can’t see a beam of light in clean air. The smoke gives it something to land on, and so it draws lines across the room.'
      },
      {
        id: 'colors',
        words: ['color', 'colors', 'colour', 'colours', 'pink', 'mix', 'white light', 'led', 'leds'],
        line: 'There’s red, green and blue in every one of those lamps. Mix all three, and you get white.'
      },
      {
        id: 'squeal',
        words: ['squeal', 'feedback', 'howl', 'whistle', 'that noise', 'microphone', 'mic', 'screech'],
        line: 'That squeal at concerts is a microphone listening to its own loudspeaker. The sound goes round and round, and gets louder each time.'
      },
      {
        id: 'room',
        words: ['echo', 'acoustics', 'empty hall', 'hall', 'audience', 'crowd', 'people'],
        line: 'An empty hall echoes. When it fills up the echo is gone, because people soak up sound. So I set it all up twice.'
      },
      {
        id: 'ball',
        words: ['mirror ball', 'disco ball', 'shiny ball', 'glitter ball', 'ball'],
        line: 'That’s our mirror ball. Nearly three hundred little mirrors, and each one throws a dot of light across the hall.'
      },
      {
        id: 'guitar',
        words: [
          'guitar',
          'guitars',
          'electric guitar',
          'bass',
          'amp',
          'amps',
          'amplifier',
          'amplifiers',
          'big speakers',
          'loudspeaker',
          'loudspeakers'
        ],
        line: 'An electric guitar hardly makes a sound on its own. The amplifier does the shouting.'
      },
      {
        id: 'flash',
        first: true,
        words: [
          'flash',
          'flashes',
          'flashing',
          'blink',
          'blinking',
          'flicker',
          'flickering',
          'strobe',
          'strobes',
          'strobing',
          'seizure',
          'seizures',
          'epilepsy',
          'epileptic',
          'photosensitive',
          'migraine',
          'migraines'
        ],
        line: 'There are no strobes in my show. The lamps swell with the beat, and they stop whenever you say so.'
      },
      {
        id: 'loud',
        words: [
          'loud',
          'too loud',
          'louder',
          'volume',
          'quieter',
          'noise',
          'noisy',
          'turn it down',
          'turn it up',
          'turn the music down',
          'turn down the music',
          'turn up the music',
          'turn the music up'
        ],
        line: 'Your own volume button is the quickest for that. Or say stop the music, and I end the show.'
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
        line: 'All good. The hour before a show is my favorite one. Everything can still go right.',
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
          'recorded',
          'band',
          'who is playing'
        ],
        line: 'I’m a character in this app, and my lines here were written in advance. No band tonight either, I’m afraid.'
      },
      {
        id: 'thanks',
        words: ['thanks', 'thank you', 'cheers', 'lovely place', 'beautiful place', 'awesome', 'cool'],
        line: 'Any time. Tell your friends the lights were good.',
        emotion: 'happy'
      },
      {
        id: 'bye',
        words: [],
        line: 'Take it easy. Careful with the cables on the way out.',
        emotion: 'happy'
      }
    ],
    otherwise:
      'My answers here were written in advance, and I don’t have one for that. Ask me about the smoke, the sparks, or why microphones squeal.',
    asks: [
      { label: 'Sparks, please', ask: 'Set off the sparks' },
      { label: 'Start the lights', ask: 'Start the lights' }
    ]
  },
  effects: {
    // The work light on its stand, in front and to the left. It goes down as the show comes up.
    // It and the show's own light come as from far away, so nobody is burnt white who walks up to them.
    work: {
      glow: '/assets/environments/concert-stage/light-work.webp',
      rest: 1,
      unless: 'lights',
      light: { kind: 'sun', color: '#ffdabc', intensity: 3.5, from: [-2.6, 1.1, 3] }
    },
    smoke: {
      rise: 5,
      fall: 5,
      sound: { src: '/assets/environments/concert-stage/smoke.mp3', loop: 20, volume: 0.36 }
    },
    sparks: {
      glow: '/assets/environments/concert-stage/light-sparks.webp',
      rise: 1.2,
      fall: 1.2,
      flicker: 0.12,
      sound: { src: '/assets/environments/concert-stage/sparks.mp3', loop: 18, volume: 0.45 },
      light: { kind: 'lamp', color: '#ffb550', intensity: 85, at: [1.7, 0.9, -2.9], reach: 12 }
    },
    lights: {
      glow: '/assets/environments/concert-stage/light-lights.webp',
      rise: 2.4,
      fall: 2,
      sound: { src: '/assets/environments/concert-stage/lights.mp3', loop: 57.6, volume: 0.62 },
      light: { kind: 'sun', color: '#f2d2ee', intensity: 4.7, from: [0.5, 1.3, 3.4] }
    }
  },
  look: {
    cameraDistance: 2.9,
    portraitCameraDistance: 3.3,
    cameraTargetDrop: 0.1,
    portraitCameraTargetDrop: 0.06,
    iblIntensity: 0.1,
    rigScale: 0.2
  },
  stage: {
    floor: {
      bounds: [
        [
          { x: -3.3, z: -2.5 },
          { x: 3.3, z: -2.5 },
          { x: 3.3, z: 2.9 },
          { x: -3.3, z: 2.9 }
        ]
      ],
      objects: [
        // The desk that works the lights.
        [
          { x: 2.05, z: -1.72 },
          { x: 2.95, z: -1.3 },
          { x: 2.68, z: -0.72 },
          { x: 1.78, z: -1.14 }
        ],
        // The flight case to sit on.
        [
          { x: -2.55, z: -0.86 },
          { x: -1.94, z: -0.62 },
          { x: -2.37, z: 0.44 },
          { x: -2.98, z: 0.2 }
        ],
        // The box that works the sparks.
        [
          { x: -1.02, z: -2.16 },
          { x: -0.62, z: -2.16 },
          { x: -0.62, z: -1.84 },
          { x: -1.02, z: -1.84 }
        ]
      ],
      circles: [
        // The two smoke machines, and the microphone.
        { x: 2.86, z: -2.2, radius: 0.32, of: 'smoke' },
        { x: -2.86, z: -2.2, radius: 0.32, of: 'smoke' },
        { x: 0.86, z: -1.2, radius: 0.2 }
      ]
    },
    start: { x: 0, z: 0, yaw: 0 },
    things: [
      {
        id: 'sparks',
        label: 'Spark fountains',
        words: [
          'spark fountains',
          'spark fountain',
          'spark machines',
          'spark machine',
          'spark boxes',
          'sparks',
          'sparklers',
          'fountains',
          'fountain',
          'fireworks',
          'pyrotechnics',
          'pyro',
          'red button',
          'button',
          'button box',
          'boxes'
        ],
        at: [-0.82, 0.95, -2],
        stand: { x: -0.12, z: -1.78 },
        size: [0.42, 0.5, 0.34],
        line: 'Those two boxes throw glowing grains of metal into the air. This button sets them off.',
        use: {
          on: 'Set off sparks',
          off: 'Stop the sparks',
          onWords: [
            'sparks',
            'fireworks',
            'set off the sparks',
            'press the button',
            'press the red button',
            'push the button',
            'push the red button',
            'hit the button',
            'hit the red button',
            'touch the button',
            'touch the red button',
            'light the sparks',
            'fire the sparks',
            'more sparks',
            'start the fireworks',
            'launch the fireworks',
            'make some sparks'
          ],
          offWords: ['stop the fountains', 'stop the fireworks'],
          line: 'There! Each spark is a tiny grain of metal. It burns out before it lands.',
          hand: [-0.73, 0.93, -1.94],
          stepBack: true
        }
      },
      {
        id: 'smoke',
        label: 'Smoke machines',
        words: [
          'smoke machines',
          'smoke machine',
          'fog machines',
          'fog machine',
          'haze machine',
          'smoke',
          'fog',
          'colored smoke',
          'coloured smoke',
          'mist'
        ],
        at: [-2.86, 0.4, -2.2],
        stand: { x: -2.2, z: -1.82 },
        size: [0.6, 0.7, 0.6],
        line: 'A smoke machine is a kettle, really. It heats water with a little glycol in it, and out comes a cloud.',
        use: {
          on: 'Start the smoke',
          off: 'Stop the smoke',
          onWords: [
            'smoke',
            'fog',
            'make some smoke',
            'more smoke',
            'switch on the smoke',
            'fill the stage with smoke',
            'start the fog',
            'turn on the fog',
            'make some fog',
            'more fog'
          ],
          offWords: ['clear the smoke', 'clear the air', 'stop the fog', 'turn off the fog', 'clear the fog'],
          line: 'Give it a moment. Look how the lamps color it.',
          hand: [-2.66, 0.86, -2.08],
          stepBack: true
        }
      },
      {
        id: 'lights',
        label: 'Light board',
        words: [
          'light board',
          'lighting board',
          'mixing board',
          'sound board',
          'board',
          'light desk',
          'lighting desk',
          'mixing desk',
          'sound desk',
          'control desk',
          'desk',
          'console',
          'lighting console',
          'mixing console',
          'lights',
          'light show',
          'stage lights',
          'disco lights',
          'sliders',
          'faders',
          'lamps',
          'spotlights',
          'flashing lights',
          'flashing',
          'flickering lights',
          'flickering',
          'blinking lights',
          'blinking',
          'strobe lights',
          'strobe light',
          'strobes',
          'strobe',
          'mixer'
        ],
        at: [2.37, 1.05, -1.22],
        stand: { x: 1.5, z: -0.62 },
        size: [1, 0.45, 0.7],
        line: 'Every slider on this board is a lamp up there. Tonight I play them, like a piano.',
        use: {
          on: 'Start the lights',
          off: 'Stop the lights',
          onWords: [
            'start the light show',
            'start the show',
            'start the concert',
            'turn on the lights',
            'turn on the light show',
            'light show',
            'do a light show',
            'show me the light show',
            'see the light show',
            'watch the light show',
            'see the show',
            'watch the show',
            'play the lights',
            'play some music'
          ],
          offWords: [
            'stop the show',
            'end the show',
            'stop the concert',
            'end the concert',
            'stop the light show',
            'turn off the light show',
            'turn off the lights',
            'stop the music',
            'turn off the music',
            'music off'
          ],
          line: 'Here we go. Slowly at first, and always in time with the music.',
          hand: [2.06, 0.93, -1.11],
          stepBack: true
        }
      },
      {
        id: 'drums',
        label: 'Drum kit',
        words: ['drum kit', 'drum set', 'drums', 'drum', 'cymbals', 'cymbal', 'kick drum', 'bass drum', 'snare', 'riser'],
        at: [1.2, 1.05, -3.8],
        stand: { x: 0.3, z: -2.16 },
        size: [1.9, 1.3, 1.4],
        line: 'The big drum on the floor is the kick. You don’t just hear that one, you feel it in your chest.'
      }
    ],
    seats: [
      {
        id: 'case',
        label: 'Flight case',
        words: ['flight case', 'road case', 'case', 'box', 'bench', 'seat', 'trunk'],
        x: -2.4,
        z: -0.19,
        yaw: 1.19,
        height: 0.5
      }
    ]
  }
}
