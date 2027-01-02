import { createHash } from 'node:crypto'

// A private page keeps its random capability in memory. Do not use a name,
// account, address, or the image itself as authority to reclaim a renderer.
export function returnPool(create, capacity = 6) {
  const sleeping = new Map()
  const fits = new Map()
  let closed = false

  function take(store, key) {
    const entry = store.get(key)
    if (!entry) return
    clearTimeout(entry.timer)
    store.delete(key)
    return entry
  }
  function remove(store, key) {
    take(store, key)?.controller?.abort()
  }
  function keep(store, key, entry) {
    remove(store, key)
    if (store.size >= capacity) remove(store, store.keys().next().value)
    entry.timer = setTimeout(() => remove(store, key), 60000).unref()
    store.set(key, entry)
  }
  function clear(visit) {
    for (const store of [sleeping, fits]) {
      for (const [key, entry] of store) if (entry.visit === visit) remove(store, key)
    }
  }

  // The browser holds these callbacks beyond a checkout. Keep their
  // closures separate from the socket, raw photo and caller preferences.
  function onFailure(key, slot) {
    return () => {
      if (sleeping.get(key) === slot) remove(sleeping, key)
      else slot.fail?.()
    }
  }
  function privateFit(key, slot) {
    const saved = fits.get(key)
    if (saved) return { made: saved.made }
    return {
      learnt(made) {
        const max = 4 * Math.ceil((8 * 1024 * 1024) / 3)
        if (
          closed ||
          slot.controller.signal.aborted ||
          typeof made !== 'string' ||
          !made.length ||
          made.length > max
        )
          return
        keep(fits, key, { visit: slot.visit, made })
      },
    }
  }

  function checkout(visit, fail, actor, send, signal, profile) {
    signal.throwIfAborted()
    if (!visit) return { ready: create(fail)(actor, send, signal, profile) }
    const face = profile.photo ? createHash('sha256').update(profile.photo).digest('hex') : ''
    const key = [visit, actor, !!profile.body, !!profile.reducedMotion, face].join('/')
    let slot = take(sleeping, key)
    let detached = false
    const cancel = () => slot?.controller.abort()
    signal.addEventListener('abort', cancel, { once: true })
    async function start() {
      if (slot) {
        try {
          slot.fail = fail
          if (!(await slot.paused)) throw Error('Capture was retired')
          slot.controller.signal.throwIfAborted()
          await slot.view.startCapture(send, {
            reducedMotion: profile.reducedMotion,
          })
        } catch {
          cancel()
          signal.throwIfAborted()
          slot = undefined
        }
      }
      if (!slot) {
        const controller = new AbortController()
        const fresh = { controller, fail, visit }
        slot = fresh
        const options = { ...profile }
        if (face) options.fit = privateFit(key, fresh)
        try {
          fresh.view = await create(onFailure(key, fresh))(actor, send, controller.signal, options)
        } catch (error) {
          controller.abort()
          if (options.fit?.made) remove(fits, key)
          throw error
        }
      }
      slot.controller.signal.throwIfAborted()
      return {
        ...slot.view,
        park,
        close() {
          if (!detached) cancel()
        },
      }
    }
    // A quiet guest can leave before the SDK has finished fitting the photo.
    // Store the pause promise immediately so the next visit never races a new fit.
    const ready = start()
    function park() {
      if (closed || detached || signal.aborted || !slot) return
      detached = true
      signal.removeEventListener('abort', cancel)
      slot.fail = undefined
      keep(sleeping, key, slot)
      slot.paused = ready
        .then(() => slot.view.pauseCapture())
        .then(
          () => true,
          () => {
            if (sleeping.get(key) === slot) remove(sleeping, key)
            else slot.controller.abort()
            return false
          }
        )
    }
    return { ready, park }
  }
  function close() {
    closed = true
    for (const store of [sleeping, fits]) for (const key of store.keys()) remove(store, key)
  }
  return { checkout, clear, close }
}
