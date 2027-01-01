/** Keep gaze and breathing moving while the nonimmersive scene is on demand.
 * On Android the compositor shares CPU time with local speech. Give the WebView
 * an idle slot for the next discretionary frame, bounded by a half-second beat.
 * Never accumulate callbacks during a stall or carry them into playback or XR.
 */
export function pacePocketFrames(invalidate: () => void, android: boolean) {
  const idle = android && typeof window.requestIdleCallback === 'function' &&
    typeof window.cancelIdleCallback === 'function'
  let idleId: number | undefined
  let stopped = false
  let timer = window.setTimeout(request, 200)

  function draw() {
    if (stopped) return
    idleId = undefined
    timer = window.setTimeout(request, 200)
    if (!document.hidden) invalidate()
  }
  function request() {
    if (stopped) return
    if (idle) idleId = window.requestIdleCallback(draw, { timeout: 300 })
    else draw()
  }

  return () => {
    stopped = true
    window.clearTimeout(timer)
    if (idleId !== undefined) window.cancelIdleCallback(idleId)
  }
}
