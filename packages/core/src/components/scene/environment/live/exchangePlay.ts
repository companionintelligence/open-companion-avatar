import type { Vec3 } from '@ci-avatar/engine/walk'
import type { ContactCue } from './contactRig'
import type { Pose } from '../dioramas/stories'
import type { ExchangeStory } from './exchangeStories'

export type ExchangePhase = 'walk' | 'open' | 'lift' | 'pass' | 'pair' | 'place' | 'close' | 'return'
export type WorkMark = { mark: Pose; gaze: Vec3; hand?: ContactCue }
export type ExchangeRun = {
  story: ExchangeStory
  phase?: ExchangePhase
  view?: (aspect: number, fov: number) => { eye: Vec3; target: Vec3 }
  players?: [WorkMark, WorkMark]
  move: (phase: ExchangePhase) => void
  finish: (success: boolean) => void
  talking: boolean
}

// An interaction never awards quest progress. Only the stage director's existing
// completion events do that. A render stall must not start the next voice line.
export function playExchange(
  story: ExchangeStory,
  signal: AbortSignal,
  changed: (phase: ExchangePhase) => void,
  speak: (role: 1 | 2, words: string) => Promise<void>
) {
  let resolve: (success: boolean) => void
  const done = new Promise<boolean>((settle) => {
    resolve = settle
  })
  let ended = false
  const stop = () => run.finish(false)
  let timer: ReturnType<typeof setTimeout>
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(stop, 45000)
  }
  const run: ExchangeRun = {
    story,
    talking: false,
    move(phase) {
      if (ended || phase === run.phase) return
      run.phase = phase
      arm()
      changed(phase)
      const line =
        phase === 'open'
          ? story.lead
          : phase === 'lift'
            ? story.reply
            : phase === 'pair'
              ? story.paired
              : phase === 'place'
                ? story.finish
                : undefined
      if (line && !ended) {
        run.talking = true
        void speak(phase === 'open' || phase === 'pair' ? 1 : 2, line)
          .catch(stop)
          .finally(() => {
            run.talking = false
          })
      }
    },
    finish(success) {
      if (ended) return
      ended = true
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      run.players = undefined
      run.view = undefined
      resolve(success)
    }
  }
  if (signal.aborted) stop()
  else {
    signal.addEventListener('abort', stop, { once: true })
    arm()
  }
  return { run, done }
}

// Keep the counter, the path to the guest and the front of the cabinet distinct.
export const workSite = (gx: number) => ({ x: Math.sign(gx) * Math.min(1.55, Math.abs(gx) - 1.98), z: 1.42 })
