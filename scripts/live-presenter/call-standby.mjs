// One *unused* browser per enabled preset. Start them serially, while idle.
// The first caller removes its own slot before any await. The host disposes
// the browser at disconnect and never returns it to the standby pool.
export function rendererStandby(renderer, idle, names = ['mara'], spareLimit = () => 0) {
  const slots = new Map()
  const retryAt = new Map()
  let loading = false
  let timer
  let closed = false

  function schedule(delay = 250) {
    clearTimeout(timer)
    if (!closed) timer = setTimeout(warm, delay).unref()
  }

  function warm() {
    if (closed || loading || !idle()) return
    const now = Date.now()
    const name = names.find((actor) => !slots.has(actor) && !(retryAt.get(actor) > now))
    if (!name) {
      if (retryAt.size) schedule(Math.min(...retryAt.values()) - now)
      return
    }
    retryAt.delete(name)
    const controller = new AbortController()
    const slot = { controller }
    slots.set(name, slot)
    loading = true
    function failed() {
      if (controller.signal.aborted) return
      controller.abort()
      if (slots.get(name) === slot) {
        slots.delete(name)
        // A missing device or asset should not delay the rest of the cast.
        retryAt.set(name, Date.now() + 30000)
        schedule()
      } else slot.onFailure?.()
    }
    const timeout = setTimeout(failed, 25000).unref()
    slot.pending = renderer(failed)(name, undefined, controller.signal)
      .catch(failed)
      .finally(() => {
        clearTimeout(timeout)
        loading = false
        if (slots.size < names.length) schedule()
      })
  }

  // Duplicate actor requests and custom portraits need a fresh browser.
  // Give those calls priority over spares, keeping Mara for last.
  function trim() {
    const limit = Math.max(0, spareLimit())
    for (let i = names.length - 1; i >= 0 && slots.size > limit; i--) {
      const slot = slots.get(names[i])
      if (!slot) continue
      slots.delete(names[i])
      slot.controller.abort()
    }
  }

  function create(onFailure) {
    return async (name, send, signal) => {
      signal.throwIfAborted()
      const slot = slots.get(name)
      slots.delete(name)
      if (slot) {
        const cancel = () => slot.controller.abort()
        signal.addEventListener('abort', cancel, { once: true })
        try {
          const browser = await slot.pending
          slot.controller.signal.throwIfAborted()
          await browser.startCapture(send)
          slot.controller.signal.throwIfAborted()
          slot.onFailure = onFailure
          return browser
        } catch {
          signal.removeEventListener('abort', cancel)
          cancel()
          signal.throwIfAborted()
        }
      }
      trim()
      return renderer(onFailure)(name, send, signal)
    }
  }

  function close() {
    closed = true
    clearTimeout(timer)
    for (const slot of slots.values()) slot.controller.abort()
    slots.clear()
  }
  return { warm, create, schedule, trim, close }
}
