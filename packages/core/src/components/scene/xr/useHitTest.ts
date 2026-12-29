import { useCallback, useEffect, useRef } from 'react'

/** The height of a level surface in the middle of the view, in the tracked space, or undefined. */
export function useHitTest(session: XRSession | undefined) {
  const source = useRef<XRHitTestSource>(undefined)
  useEffect(() => {
    let live = true
    const start = async (session: XRSession) => {
      const space = await session.requestReferenceSpace('viewer')
      if (!live) return
      const hitTest = await session.requestHitTestSource?.({ space })
      if (live) source.current = hitTest
      else hitTest?.cancel()
    }
    // Not every device can. Then the floor is found some other way. The source goes with its session.
    if (session) start(session).catch(() => {})
    return () => {
      live = false
      const held = source.current
      source.current = undefined
      held?.cancel()
    }
  }, [session])

  return useCallback((frame: XRFrame, space: XRReferenceSpace): number | undefined => {
    if (!source.current) return undefined
    try {
      const [hit] = frame.getHitTestResults(source.current)
      const { matrix, position } = hit?.getPose(space)?.transform ?? {}
      // The surface's own up is the second column of its pose.
      return matrix && matrix[5] > 0.9 ? position?.y : undefined
    } catch {
      return undefined
    }
  }, [])
}
