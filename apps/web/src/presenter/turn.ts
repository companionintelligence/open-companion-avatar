// Join and recover at the current audio timestamp. A missing renderer or
// a failed decoder stays local. A temporary stall can recover on this turn.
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
  private recoverAt = 0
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
    // Require 240 ms of stable local playback after starvation, then
    // 480 ms of decoded video ahead. Avoid switching for a brief tail.
    if (this.mode === 'video' && target - available >= 2) {
      this.mode = 'joining'
      this.recoverAt = target + 6
    }
    const reserve = complete ? (this.recoverAt ? 8 : 1) : 12
    if (this.mode === 'joining' && target >= this.recoverAt && available - target >= reserve) {
      this.mode = 'video'
    }
    // An isolated first JPEG may schedule audio, but must not flash onscreen.
    return this.mode === 'video' && available >= (complete ? 1 : 2)
  }
}
