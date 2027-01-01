// This slot only ever contains an unused renderer. It is removed before
// the first await on checkout. A caller's browser is never returned here.
export function maraStandby(renderer, idle, roomForSpare = () => false) {
  let spare,
    timer,
    closed = false

  function schedule(delay = 250) {
    clearTimeout(timer)
    if (!closed) timer = setTimeout(warm, delay).unref()
  }

  function warm() {
    if (closed || spare || !idle()) return
    const controller = new AbortController()
    const slot = { controller }
    spare = slot
    function failed() {
      if (controller.signal.aborted) return
      controller.abort()
      if (spare === slot) {
        spare = undefined
        // The asset server can still be coming up on host startup.
        schedule(30000)
      } else slot.onFailure?.()
    }
    const timeout = setTimeout(failed, 25000).unref()
    slot.pending = renderer(failed)('mara', undefined, controller.signal)
      .catch(failed)
      .finally(() => clearTimeout(timeout))
  }

  function create(onFailure) {
    return async (name, send, signal) => {
      signal.throwIfAborted()
      // The default phone page opens Jane. Keep the sleeping page for
      // a switch to Mara unless both renderer slots are needed.
      if (name !== 'mara' && spare && roomForSpare()) return renderer(onFailure)(name, send, signal)
      const slot = spare
      spare = undefined
      if (slot && name === 'mara') {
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
      } else slot?.controller.abort()
      return renderer(onFailure)(name, send, signal)
    }
  }

  function close() {
    closed = true
    clearTimeout(timer)
    spare?.controller.abort()
    spare = undefined
  }
  return { warm, create, schedule, close }
}
