import type { XRStore } from '@react-three/xr'

/**
 * Own the browser session from the permission prompt, before three.js starts presenting.
 * XRStore only publishes it on sessionstart, which never arrives if renderer setup fails.
 * Use the same manager and its normal sessionstart/sessionend events for all presentation.
 */
export function manageSessions(store: XRStore, request: (mode: XRSessionMode) => Promise<XRSession>) {
  const { setWebXRManager, destroy } = store
  type Manager = Parameters<typeof setWebXRManager>[0]
  let manager: Manager | undefined
  let entering = false
  let generation = 0
  let active: XRSession | undefined

  const close = async () => {
    generation++
    const session = active
    active = undefined
    await session?.end().catch(() => {})
  }
  store.setWebXRManager = (next) => {
    if (manager && manager !== next) void close()
    manager = next
    setWebXRManager(next)
  }
  store.destroy = () => {
    manager = undefined
    void close()
    destroy()
  }
  store.enterXR = async (mode) => {
    if (!manager) throw new Error('The XR renderer is not ready')
    if (entering || active) throw new Error('An XR session is already in progress')
    const renderer = manager
    const started = generation
    entering = true
    try {
      const session = await request(mode)
      active = session
      session.addEventListener(
        'end',
        () => {
          if (active === session) active = undefined
        },
        { once: true }
      )
      if (renderer !== manager || started !== generation) throw new Error('The XR renderer was closed')
      await renderer.setSession(session)
      if (renderer !== manager || active !== session) throw new Error('The XR session was closed')
      return session
    } catch (error) {
      await close()
      throw error
    } finally {
      entering = false
    }
  }
  store.enterAR = () => store.enterXR('immersive-ar')
  store.enterVR = () => store.enterXR('immersive-vr')
  return close
}
