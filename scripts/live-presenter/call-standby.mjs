// A browser can move from this pool to one caller, never back again. Queue
// only public preset assets. Guest photos are applied after private checkout.
export function rendererStandby(renderer, enabled, names = ['mara'], { depth = 1, body, photos } = {}) {
  const queues = new Map()
  for (const name of names) {
    queues.set(name, { name, limit: depth === 2 ? 2 : 1, slots: [] })
    if (body && name !== 'mara') queues.set(name + ':body', { name, body: true, limit: 1, slots: [] })
    if (photos && name === 'mara') queues.set('mara:photo', { name, photo: true, limit: 1, slots: [] })
  }
  let loading = false
  let order = 0
  let timer
  let closed = false

  function schedule(delay = 250) {
    clearTimeout(timer)
    if (!closed) timer = setTimeout(warm, delay).unref()
  }

  // Fill one portrait for everyone before making second copies. Body and
  // guest requests get dedicated capacity and cannot evict a preset.
  function warm() {
    if (closed || loading || !enabled()) return
    const now = Date.now()
    let next
    let priority = Infinity
    let retry = Infinity
    for (const queue of queues.values()) {
      if (queue.slots.length >= queue.limit) continue
      if (queue.retryAt > now) {
        retry = Math.min(retry, queue.retryAt)
        continue
      }
      const rank = queue.body || queue.photo ? 2 : queue.slots.length
      // An early caller can take Mara before Jane has even started.
      // Within each rank fill the least recently started preset first.
      if (rank < priority || (rank === priority && (queue.order ?? 0) < (next.order ?? 0))) {
        priority = rank
        next = queue
      }
    }
    if (!next) {
      if (Number.isFinite(retry)) schedule(retry - now)
      return
    }
    load(next)
  }

  function load(queue) {
    const controller = new AbortController()
    const slot = { controller }
    queue.slots.push(slot)
    queue.order = ++order
    loading = true
    function failed() {
      if (controller.signal.aborted) return
      controller.abort()
      const index = queue.slots.indexOf(slot)
      if (index !== -1) {
        queue.slots.splice(index, 1)
        queue.retryAt = Date.now() + 30000
        schedule()
      } else slot.onFailure?.()
    }
    // A stuck load must not monopolize the serial loader. The renderer
    // closes its own browser on abort, even if Chromium is still starting.
    const timeout = setTimeout(failed, 25000).unref()
    const stopped = new Promise((resolve) =>
      controller.signal.addEventListener('abort', () => resolve(), { once: true })
    )
    const browser = renderer(failed)(
      queue.name,
      undefined,
      controller.signal,
      queue.body ? { body: true } : queue.photo ? { guestStandby: true } : {}
    )
    slot.pending = Promise.race([browser, stopped])
      .then((view) => {
        slot.ready = !!view
        return view
      })
      .catch(failed)
      .finally(() => {
        clearTimeout(timeout)
        loading = false
        schedule()
      })
  }

  function create(onFailure) {
    return async (name, send, signal, profile = {}) => {
      signal.throwIfAborted()
      const key = profile.photo ? name + ':photo' : profile.body ? name + ':body' : name
      const queue = queues.get(key)
      // A fresh photo can start directly if its private engine isn't warm
      // yet, avoiding the cost of first loading a separate Mara portrait.
      const attempts = queue?.slots.length ?? 0
      for (let i = 0; i < attempts; i++) {
        if (!queue.slots.length || (profile.photo && !queue.slots[0].ready)) break
        const slot = queue.slots.shift()
        schedule(50)
        const cancel = () => slot.controller.abort()
        signal.addEventListener('abort', cancel, { once: true })
        try {
          const browser = await slot.pending
          slot.controller.signal.throwIfAborted()
          await browser.startCapture(send, {
            photo: profile.photo,
            ...(profile.fit && { fit: profile.fit }),
            reducedMotion: profile.reducedMotion,
          })
          slot.controller.signal.throwIfAborted()
          slot.onFailure = onFailure
          return browser
        } catch {
          signal.removeEventListener('abort', cancel)
          cancel()
          signal.throwIfAborted()
        }
      }
      return renderer(onFailure)(name, send, signal, profile)
    }
  }

  function close() {
    closed = true
    clearTimeout(timer)
    for (const { slots } of queues.values()) {
      for (const slot of slots) slot.controller.abort()
      slots.length = 0
    }
  }
  return { warm, create, schedule, close }
}
