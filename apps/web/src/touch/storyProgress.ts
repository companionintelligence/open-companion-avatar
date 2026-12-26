import type { Encounter } from './encounters'

export type Progress = { started?: 0 | 1; finished: number }

/** Only progress is stored, never dialogue, a character name or visitor text. */
export function loadProgress(key: string): Progress {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (data && [0, 1, 2, 3].includes(data.finished) && [0, 1, undefined].includes(data.started)) return data
  } catch {
    /* storage is optional */
  }
  return { finished: 0 }
}

export function saveProgress(key: string, current: Progress, path: 0 | 1, end: boolean): Progress {
  const progress = end
    ? { finished: current.finished | (1 << path) }
    : { finished: current.finished, started: path }
  try {
    sessionStorage.setItem(key, JSON.stringify(progress))
  } catch {
    /* private browsing still supports a complete playthrough */
  }
  return progress
}

export function nextStep(story: Encounter, progress: Progress, path: 0 | 1) {
  const branch = story.choices[path]
  return progress.started === path ? branch.then : branch.first
}
