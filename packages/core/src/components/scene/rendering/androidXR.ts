/** Do not apply the headset budget to a wide Android tablet. */
export const androidXR = (agent: string) => /\bAndroid XR\b/i.test(agent)

type PortraitPhase = 'body-decoded' | 'animation-ready' | 'gpu-ready'

/**
 * One checkpoint per phase on the saved Studio route, even across Suspense
 * retries. These timings never signal visibility. Only the portrait itself
 * can say when its surface has actually drawn.
 */
export function portraitPhase(phase: PortraitPhase) {
  if (typeof window === 'undefined' || !androidXR(window.navigator?.userAgent ?? '')) return
  const clock = window.performance
  if (!clock?.mark || !clock.getEntriesByName) return
  const name = 'studio:portrait-' + phase
  if (clock.getEntriesByName(name, 'mark').length) return
  const query = new URLSearchParams(window.location.search)
  if (query.get('studio') === '1' && query.get('portrait') === '1') clock.mark(name)
}
