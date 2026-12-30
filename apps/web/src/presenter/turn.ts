// Join and recover at the current audio timestamp. A missing renderer or
// a failed decoder stays local. A temporary stall can recover on this turn.
export const actors = ['john', 'jane', 'jack', 'sasha'] as const
export type ActorName = (typeof actors)[number]
export const actorName = (name: string) => actors.find((x) => x === name) ?? 'john'
// FlashHead can only start inference once the first PCM exists. A slow
// transcription or text response must not spend the renderer's entire window.
export const MAX_WAIT = 850

// Keep the normal fallback for late speech. On a timely response the
// renderer can still generate a 16-frame block before the two-second target.
// Reserve 170 ms for minimum paint lead, output, capture and scheduler jitter.
// Charge Bluetooth and other slow audio routes for additional output latency.
export function openingExtension(remainingMs: number, outputSeconds: number) {
  if (remainingMs < 200 || !Number.isFinite(outputSeconds)) return 0
  return Math.max(0, 230 - Math.max(0, outputSeconds * 1000 - 25))
}

// Two 16-frame blocks plus four frames of lookahead at 25 Hz. If the
// second block still needs PCM, allow extra time for the next phrase.
export function videoLead(samples: number, waitingForSpeech: boolean) {
  return waitingForSpeech && samples < (36 * 24000) / 25 ? 0.15 : 0.045
}
// A manual send can trail the last spoken word. Count quiet time beyond
// the normal button allowance against the *video* wait only. Leave PCM and
// the hands-free detector untouched. Never infer an endpoint from silence alone.
export function manualTailMs(pcm: Int16Array) {
  const window = 160 // 10 ms at 16 kHz
  const limit = Math.min(60, Math.floor(pcm.length / window))
  let quiet = 0
  for (; quiet < limit; quiet++) {
    let power = 0
    const end = pcm.length - quiet * window
    for (let j = end - window; j < end; j++) power += pcm[j] * pcm[j]
    if (power > window * 300 ** 2) return Math.min(400, Math.max(0, quiet * 10 - 140))
  }
  return 0
}

export class PictureTurn {
  mode: 'pending' | 'gaussian' | 'video' | 'joining'
  private recoverAt = 0
  private stalls = 0
  private lastBurst = 0
  private lastLead = 0
  private gaining = 0
  private readonly voiceFirst: boolean
  private readonly shortBlocks: boolean
  constructor(hasVideo: boolean, voiceFirst = false, shortBlocks = false) {
    this.shortBlocks = shortBlocks
    this.voiceFirst = voiceFirst
    this.mode = hasVideo ? 'pending' : 'gaussian'
  }
  choose(available: number, expired = false, complete = false) {
    if (this.mode === 'pending') {
      if (complete) this.mode = available ? 'video' : 'gaussian'
      else if (available >= (expired ? 2 : 3)) this.mode = 'video'
      else if (expired) this.mode = 'joining'
    }
    return this.mode
  }
  tick(target: number, available: number, complete = false) {
    const balanced = this.shortBlocks && !this.voiceFirst
    // A 16-frame burst arriving every 14–15 ticks can stay just below
    // the normal handoff watermark for a long time. Require two successive
    // improvements from distinct complete bursts, not individual decodes.
    if (balanced && this.mode === 'joining' && !complete && available >= this.lastBurst + 16) {
      const burst = available - (available % 16)
      const lead = burst - target
      this.gaining = this.lastBurst && lead > this.lastLead ? this.gaining + 1 : 0
      this.lastLead = lead
      this.lastBurst = burst
    }
    // A packet 45–50 ms late can still paint in order within the clock's
    // two-frame correction window. Do not switch rigs for that split burst.
    // Allow the local rig at least 240 ms before returning to live video.
    // If a late but contiguous half-block can cover the next 320 ms,
    // skip waiting for the next burst. Use the larger reserve on a repeat
    // stall to avoid toggling between renderers on a persistently slow link.
    if (this.mode === 'video' && target - available >= 2) {
      this.mode = 'joining'
      this.recoverAt = target + 6
      this.stalls++
      this.lastBurst = this.gaining = 0
    }
    const catchingUp = this.stalls === 1 && target >= this.recoverAt + 6
    // A voice-first turn often starts on the local face. Do not replace
    // that face with an isolated frame at the very end of an utterance.
    // Two blocks and the start of a third establish steady delivery. Permit
    // the initial handover with 400 ms left in the queue, but never weaken
    // the recovery reserve after starvation.
    const canJoin = this.voiceFirst && !this.stalls && available >= 40
    // A late 16-frame Halo stream can stay just below a 12-frame reserve
    // for most of an answer. Permit its first handoff after a half block.
    // Wait for a second burst when the first one has little time left.
    // Once a stall occurs, standard recovery thresholds still apply.
    const opening = this.shortBlocks && !this.voiceFirst && !this.stalls
    // A pair decoded during the first audio interval can still start at
    // frame zero. This cannot revive an interrupted or starved sequence.
    if (opening && this.mode === 'joining' && target === 0 && available >= 2) this.mode = 'video'
    const recovering = balanced && this.stalls <= 1 && this.gaining >= 2 && this.lastLead >= 6
    const reserve = complete
      ? this.stalls || this.voiceFirst || opening
        ? 8
        : 1
      : recovering
        ? 6
        : canJoin || (opening && available < 24)
          ? 10
          : catchingUp || opening
            ? 8
            : 12
    if (this.mode === 'joining' && target >= this.recoverAt && available - target >= reserve) {
      this.mode = 'video'
    }
    // Never flash an orphaned JPEG from an incomplete stream.
    return this.mode === 'video' && available >= (complete ? 1 : 2)
  }
}
