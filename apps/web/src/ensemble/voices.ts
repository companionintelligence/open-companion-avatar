import type { PhononTTS } from 'phonon-tts'

type VoiceCast = { people: readonly { voice: string }[] }

const root = '/assets/cast-31m-a924866/'
const runtime = '/assets/phonon-0.10.2/index.js'
let loading: Promise<PhononTTS> | undefined

// The checkpoint exceeds Pages' per-file limit. The worker consumes a single
// object URL. Only the immutable pieces and the selected voices go over the wire.
async function load(cast: VoiceCast) {
  const { PhononTTS }: typeof import('phonon-tts') = await import(
    /* @vite-ignore */ new URL(runtime, location.origin).href
  )
  const parts = await Promise.all(
    [0, 1, 2, 3].map(async (i) => {
      const response = await fetch(root + 'part-' + i + '.bin', { credentials: 'omit' })
      if (!response.ok) throw Error('Missing voice model')
      return response.blob()
    })
  )
  const weights = URL.createObjectURL(new Blob(parts))
  try {
    return await PhononTTS.load({
      lang: 'en',
      threads: 1,
      cache: false,
      model: {
        weights: { q8: weights },
        config: root + 'config.json',
        tokenizer: root + 'tokenizer.json',
        voices: Object.fromEntries(cast.people.map(({ voice }) => [voice, root + voice + '.safetensors']))
      },
      voices: cast.people.map(({ voice }) => voice)
    })
  } finally {
    URL.revokeObjectURL(weights)
  }
}

export function warmVoices(cast: VoiceCast) {
  loading ??= load(cast).catch(() => {
    loading = undefined
    throw Error('Voice model unavailable')
  })
  return loading
}
export async function voice(cast: VoiceCast, who: 0 | 1, words: string, signal: AbortSignal) {
  const synth = await warmVoices(cast)
  signal.throwIfAborted()
  const name = cast.people[who].voice
  if (!synth.voices.includes(name)) await synth.addVoice(name, root + name + '.safetensors')
  const wav = await synth.synthWav(words, { voice: name, signal, temperature: /[!?]$/.test(words) ? 0.48 : 0.38 })
  signal.throwIfAborted()
  if (wav.size < 1500) throw Error('No audio')
  return wav.arrayBuffer()
}
