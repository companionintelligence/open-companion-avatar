// Run Pocket's opening motion plan during an opt-in speech preview. Only
// captures tagged with this private symbol can be relabelled at confirmation.
// Audio goes first so that the phone can schedule every buffered frame.
export function openingCamera(deliver) {
  let active
  let idleAfter = 0
  function frame(jpeg, id, sample) {
    if (typeof id !== 'symbol') {
      if (id === undefined && ((active && !active.turn) || performance.now() < idleAfter)) return
      return deliver(jpeg, id, sample)
    }
    const job = active
    if (job?.key !== id) return
    if (job.turn) return deliver(jpeg, job.turn, sample)
    // Bound the queue below the phone's 12-frame minimum. Abandoned or
    // delayed confirmations must restart the face on a fresh audio clock.
    if (sample >= 5760 || job.frames.length >= 8) job.cancel.abort()
    else job.frames.push({ jpeg, sample })
  }
  function preview(view, text, clip, signal) {
    if (signal.aborted) return
    const cancel = new AbortController()
    const life = AbortSignal.any([signal, cancel.signal])
    const job = { key: Symbol(), clip, cancel, frames: [], life }
    active = job
    life.addEventListener(
      'abort',
      () => {
        if (active !== job) return
        active = undefined
        job.frames.length = 0
        // Discard in-flight compositor frames while Pocket stops the old plan.
        idleAfter = performance.now() + 350
      },
      { once: true }
    )
    const opened = () => {
      job.started = performance.now()
    }
    job.done = view.speak(text, opened, life, { id: job.key, offset: 0 }, clip).catch(() => cancel.abort())
  }
  async function confirm(clip, id, audio) {
    const job = active
    if (!job || job.turn) return false
    if (job.clip !== clip) job.cancel.abort()
    await job.done
    if (job !== active || job.life.aborted) return false
    if (job.started === undefined || performance.now() - job.started > 240) {
      job.cancel.abort()
      return false
    }
    job.turn = id
    job.clip = undefined
    audio(clip.pcm, clip.timings)
    for (const { jpeg, sample } of job.frames) deliver(jpeg, id, sample)
    job.frames.length = 0
    return true
  }
  return { frame, preview, confirm }
}
