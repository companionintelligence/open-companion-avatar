// A fresh browser gets a fresh conversation, even though the worker and its
// reference portrait are shared across sessions. Never retry a visitor's turn.
import { rendererBridge } from './bridge.mjs'

export function supervisedRenderer(path, report = () => {}, create = rendererBridge) {
  const waiting = new Set()
  let current, retry
  let delay = 3000
  let stopped = false

  function start() {
    if (stopped) return
    const startTime = performance.now()
    function lost() {
      if (stopped || retry) return
      current = undefined
      report({ renderer: 'unavailable', retryMs: delay })
      retry = setTimeout(() => {
        retry = undefined
        start()
      }, delay).unref()
      delay = Math.min(60_000, 2 * delay)
    }
    current = create(path, undefined, lost)
    if (!current) return lost()
    current.onWarm(() => {
      delay = 3000
      report({ renderer: 'warm', loadMs: Math.round(performance.now() - startTime) })
      for (const notify of waiting) notify()
      waiting.clear()
    })
  }
  start()
  return {
    get ready() {
      return current?.ready ?? false
    },
    get idle() {
      return current?.idle
    },
    onWarm(notify) {
      if (!stopped && !current?.ready) waiting.add(notify)
      return () => waiting.delete(notify)
    },
    start(...args) {
      return current?.start(...args)
    },
    close() {
      stopped = true
      clearTimeout(retry)
      waiting.clear()
      current?.close()
      current = undefined
    }
  }
}
