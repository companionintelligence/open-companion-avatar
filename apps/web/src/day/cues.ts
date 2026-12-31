import type { Phoneme } from '../live/stage.mjs'

// The live transport supplies its 15 timed mouth shapes in milliseconds.
// The existing performer indexes exactly the same shapes by one sound each.
const sounds = new Map(
  Object.entries({
    PP: 'p',
    FF: 'f',
    TH: 'θ',
    DD: 't',
    kk: 'k',
    CH: 'ʃ',
    SS: 's',
    nn: 'n',
    RR: 'ɹ',
    aa: 'a',
    E: 'ɛ',
    I: 'i',
    O: 'o',
    U: 'u'
  })
)

export function liveMouth(timings: { visemes: string[]; vtimes: number[]; vdurations: number[] }): Phoneme[] {
  const points: Phoneme[] = []
  const { visemes, vtimes, vdurations } = timings
  if (
    !Array.isArray(visemes) ||
    !Array.isArray(vtimes) ||
    !Array.isArray(vdurations) ||
    visemes.length > 4096 ||
    visemes.length !== vtimes.length ||
    visemes.length !== vdurations.length
  )
    return points
  for (let i = 0; i < visemes.length; i++) {
    const sound = sounds.get(visemes[i])
    if (sound && vtimes[i] >= 0 && Number.isFinite(vtimes[i]) && Number.isFinite(vdurations[i]) && vdurations[i] > 0)
      points.push([vtimes[i] / 1000, sound, vdurations[i] / 1000])
  }
  return points
}

// Exact, local commands scoped to the authored virtual scene. Neither model
// output nor recognized fragments of unrelated questions can trigger effects.
export function command(text: string, chapter: number) {
  const action = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .replace(/^please,? /, '')
  if (/^walk around the (coffee )?table$/.test(action)) return 'walk'
  if (/^show me (the )?(tape drives|bay (07|seven))$/.test(action)) return 'archive'
  if (chapter !== 2) return
  if (/^(pause|stop) the tape drive$/.test(action)) return 'pause'
  if (/^(start|resume) the tape drive$/.test(action)) return 'start'
}
