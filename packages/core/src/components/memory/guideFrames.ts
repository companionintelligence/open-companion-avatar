import type { Guide } from '../../services/face/guideSpeech'
import type { GuideSpeech } from './GuideSceneRig'

// Generated from the same three rigs with scripts/avatars/guide-frames.mjs.
// A single decoded sheet lets a device without WebGL switch poses without
// fetching individual shapes or revealing which sounds are playing.
export const guideFrames = [
  'rest',
  'PP',
  'FF',
  'TH',
  'DD',
  'kk',
  'CH',
  'SS',
  'nn',
  'RR',
  'aa',
  'E',
  'I',
  'O',
  'U',
  'half',
  'blink',
  'listen',
  'listenBlink',
  'think'
]
export const columns = 5
export const tile = { width: 224, height: 280 }

export function guideFrame(guide: Guide, speech: GuideSpeech, now: number, still: boolean): string {
  if (speech.speaking) {
    let best = 'rest'
    let peak = 0.13
    for (const [key, level] of Object.entries(speech.mouth(guide, now))) {
      const sound = key.slice('viseme:'.length)
      if (level > peak && guideFrames.includes(sound)) {
        best = sound
        peak = level
      }
    }
    return best
  }
  if (still) return 'rest'
  const phase = now % (guide === 'iris' ? 3100 : guide === 'june' ? 3400 : 3900)
  const blink = Math.abs(phase - 1700)
  if (speech.listening) return blink < 65 ? 'listenBlink' : 'listen'
  if (speech.thinking) return 'think'
  return blink < 46 ? 'blink' : blink < 92 ? 'half' : 'rest'
}
