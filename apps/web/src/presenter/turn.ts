// Let a late stream join only at the current audio timestamp. If it
// starves after joining, keep this turn local and retry on the next one.
export const actors = ['john', 'jane', 'jack', 'sasha'] as const
export type ActorName = (typeof actors)[number]
export const actorName = (name: string) => actors.find((x) => x === name) ?? 'john'
export const MAX_WAIT = 630
// Reserve time for the audio device, onset silence and UI dispatch.
// Count from Send, including the renderer handshake on follow-up turns.
export function pictureBudget(elapsedMs: number) {
  return Math.max(0, Math.min(MAX_WAIT, 1680 - elapsedMs - 65))
}
export class PictureTurn {
  mode: 'pending' | 'gaussian' | 'video' | 'joining'
  constructor(hasVideo: boolean) {
    this.mode = hasVideo ? 'pending' : 'gaussian'
  }
  choose(available: number, elapsedMs: number, budget = MAX_WAIT) {
    if (this.mode === 'pending') {
      if (elapsedMs >= budget) this.mode = 'joining'
      else if (available > 0) this.mode = 'video'
    }
    return this.mode
  }
  tick(target: number, available: number, complete = false) {
    if (this.mode === 'joining' && available > target && (complete || available - target >= 12)) {
      this.mode = 'video'
    }
    if (this.mode === 'video' && target - available >= 2) this.mode = 'gaussian'
    return this.mode === 'video' && available > 0
  }
}
