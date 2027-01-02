import { AvatarOptions, isFeminineAvatar } from '../../components/scene/avatar/AvatarOptions'
import type { TTSConfig } from '../tts/ttsConfig'
import type { CharacterVoice } from './characters'

interface Sound {
  speed: number
  profile: NonNullable<CharacterVoice['profile']>
  piper?: string
  pocket?: string
  kokoro?: string
}

// Pitch and pace still distinguish the guides on a device with only one voice.
// Piper and Pocket have their own speaker lists. Only Simon needs a different
// Kokoro speaker here because Jasper already uses Fenrir.
const sounds = new Map<string, Sound>([
  ['theo', {
    speed: 0.94, profile: { pitch: 0.91, sample: 'Hear that little tick? Once every turn of the wheel.' },
    piper: 'en_US-hfc_male-medium', pocket: 'javert'
  }],
  ['maya', {
    speed: 1.02, profile: { pitch: 1.05, sample: 'I saved the best seat for you. Come and see why.' },
    piper: 'en_US-kristin-medium', pocket: 'cosette'
  }],
  ['iris', {
    speed: 0.96, profile: { pitch: 1.04, alternate: true, sample: 'Hold up your thumb. See how much sky fits behind it?' },
    piper: 'en_GB-cori-medium', pocket: 'fantine'
  }],
  ['jasper', {
    speed: 1.09, profile: { pitch: 1.06, alternate: true, sample: 'One more round? You get to call the start.' },
    piper: 'en_US-ryan-medium', pocket: 'marius'
  }],
  ['harriet', {
    speed: 0.91, profile: { pitch: 0.96, sample: 'I think there’s a clue in the margin. Shall we take a look?' },
    piper: 'en_GB-alba-medium', pocket: 'alba'
  }],
  ['felix', {
    speed: 0.98, profile: { pitch: 0.95, sample: 'Listen to the space between those two sounds.' },
    piper: 'en_GB-alan-medium', pocket: 'jean'
  }],
  ['ruby', {
    speed: 1.06, profile: { pitch: 1.09, alternate: true, sample: 'A little to the left. There! That’s the picture.' },
    piper: 'en_US-amy-medium', pocket: 'eponine'
  }],
  ['simon', {
    speed: 0.89, profile: { pitch: 0.99, sample: 'Give it a second. The room sounds different now.' },
    piper: 'en_US-joe-medium', pocket: 'jean', kokoro: 'am_puck'
  }],
  ['june', {
    speed: 0.95, profile: { pitch: 0.97, sample: 'I’ll put that in the handover for the morning shift.' }
  }],
  ['oscar', {
    speed: 1.01, profile: { pitch: 0.94, sample: 'I always start with the view from the doorway.' }
  }],
  ['stella', {
    speed: 1.07, profile: { pitch: 1.02, sample: 'Leave one chair free for a surprise guest.' }
  }],
  ['arthur', {
    speed: 0.92, profile: { pitch: 0.93, sample: 'Where would you look for a date on that?' }
  }],
  ['greg', {
    speed: 1.03, profile: { pitch: 1.01, sample: 'Have a look around. I’ll be here when you’re ready.' }
  }]
])

// The picker also offers people outside the recorded cast. Keep a guest's
// pacing stable when they accompany the visitor into another room.
const visitors = new Map<string, [number, number]>([
  [AvatarOptions.Aria, [0.93, 1.04]], [AvatarOptions.Ash, [0.97, 1.08]], [AvatarOptions.Cara, [1.03, 0.99]],
  [AvatarOptions.Brit, [1.08, 1.03]], [AvatarOptions.Courtney, [0.98, 1.1]], [AvatarOptions.Toby, [1.07, 1.02]],
  [AvatarOptions.Noor, [0.92, 0.96]], [AvatarOptions.Trevor, [0.95, 0.93]], [AvatarOptions.Ashley, [1.04, 1.07]],
  [AvatarOptions.Nia, [1.09, 1.01]], [AvatarOptions.Brad, [0.96, 0.94]], [AvatarOptions.Tess, [1.01, 1.02]],
  [AvatarOptions.Rowan, [0.92, 0.98]], [AvatarOptions.Lena, [1.07, 1.05]], [AvatarOptions.Finn, [1.04, 1.04]]
])

/** Apply only to automatic voices, after castVoice has respected the active engine and the visitor's choice. */
export function locusVoice(base: TTSConfig, source: string, id?: string): TTSConfig {
  const sound = id && sounds.get(id)
  if (!sound) {
    const guest = visitors.get(source)
    if (!guest || base.mode !== 'browser' || base.voice) return base
    const [speed, pitch] = guest
    return {
      ...base,
      voice: isFeminineAvatar(source) ? 'female' : 'male',
      speed: base.speed === 1 ? speed : base.speed,
      pitch: base.pitch === 1 ? pitch : base.pitch
    }
  }
  const speed = base.speed === 1 ? sound.speed : base.speed
  if (base.mode === 'browser') return { ...base, speed, profile: sound.profile }
  if (base.mode === 'local' && sound.piper) return { ...base, voice: sound.piper }
  if (base.mode === 'headtts' && sound.kokoro) return { ...base, kokoro: sound.kokoro }
  if (base.mode === 'pocket' && base.pocketTts && sound.pocket)
    return { ...base, speed, pocketTts: { ...base.pocketTts, voice: sound.pocket } }
  return base
}
