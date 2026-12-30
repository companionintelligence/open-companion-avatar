import { useCallback, useEffect, useRef, useState } from 'react'
import type { WebGLRenderer } from 'three'
import type { Anchor, Presentation } from './presenceFraming'
import type { PresenterSession } from './session'

export function initialMode(search: string): Presentation {
  const mode = new URLSearchParams(search).get('mode')
  return mode === 'flat' || mode === 'holo' ? mode : 'studio'
}

// A view switch only changes the scene. Never replace the microphone, speech
// clock or private WebSocket, even when entering and leaving passthrough.
export function usePresence(session: PresenterSession | undefined, neural: boolean) {
  const [mode, setMode] = useState(() => initialMode(location.search))
  const [compare, setCompare] = useState(neural && mode === 'studio')
  const [preview, setPreview] = useState<Anchor>([0, 0, 0])
  const [anchor, setAnchor] = useState<Anchor>([0, 0, -2])
  const [scale, setScale] = useState(1)
  const [supported, setSupported] = useState(false)
  const [renderer, setRenderer] = useState<WebGLRenderer | null>(null)
  const [immersive, setImmersive] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<XRSession | undefined>(undefined)
  const generation = useRef(0)
  useEffect(() => {
    const xr = navigator.xr
    if (!xr) return
    let mounted = true
    const check = () =>
      void xr.isSessionSupported('immersive-ar').then(
        (yes) => {
          if (mounted) setSupported(yes)
        },
        () => {
          if (mounted) setSupported(false)
        },
      )
    check()
    xr.addEventListener('devicechange', check)
    return () => {
      mounted = false
      xr.removeEventListener('devicechange', check)
    }
  }, [])
  useEffect(
    () => () => {
      generation.current++
      const xr = active.current
      active.current = undefined
      void xr?.end().catch(() => {})
    },
    [session],
  )
  const select = useCallback(
    (value: Presentation) => {
      if (value === 'studio' && active.current) return
      setMode(value)
      if (value === 'studio' || mode === 'studio') setCompare(value === 'studio' && neural)
      setError('')
      const url = new URL(location.href)
      if (value === 'studio') url.searchParams.delete('mode')
      else url.searchParams.set('mode', value)
      history.replaceState(history.state, '', url)
    },
    [mode, neural],
  )
  async function enter() {
    if (!session || !renderer || !navigator.xr || opening || active.current || mode === 'studio') return
    const version = ++generation.current
    setOpening(true)
    setError('')
    let xr: XRSession | undefined
    try {
      xr = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['local-floor'],
        optionalFeatures: ['hand-tracking'],
      })
      if (version !== generation.current) return void xr.end().catch(() => {})
      active.current = xr
      const stop = () => {
        session.discard()
        session.interrupt()
      }
      const visibility = () => {
        if (xr?.visibilityState !== 'visible') stop()
      }
      xr.addEventListener('visibilitychange', visibility)
      xr.addEventListener(
        'end',
        () => {
          xr?.removeEventListener('visibilitychange', visibility)
          if (xr !== active.current) return
          active.current = undefined
          stop()
          session.setXRClock(undefined)
          setImmersive(false)
        },
        { once: true },
      )
      renderer.xr.setReferenceSpaceType('local-floor')
      await renderer.xr.setSession(xr)
      if (active.current === xr) {
        setCompare(false)
        session.setXRClock(xr)
        setImmersive(true)
      }
    } catch {
      if (xr) await xr.end().catch(() => {})
      if (version === generation.current) {
        active.current = undefined
        setImmersive(false)
        setError('Room access unavailable. Check headset permissions or continue in preview.')
      }
    } finally {
      if (version === generation.current) setOpening(false)
    }
  }
  return {
    mode,
    select,
    compare,
    setCompare,
    supported,
    enter,
    opening,
    error,
    scale,
    setScale,
    immersive,
    onRenderer: setRenderer,
    available: Boolean(renderer),
    anchor: immersive ? anchor : preview,
    place: immersive ? setAnchor : setPreview,
    reset() {
      setScale(1)
      setPreview([0, 0, 0])
    },
  }
}
