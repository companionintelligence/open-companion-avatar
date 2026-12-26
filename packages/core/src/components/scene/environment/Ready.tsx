import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Group, Texture } from 'three'
import { sendToGraphicsCard } from '../avatar/sendToGraphicsCard'
import { useContextReturns } from '../rendering/useContextReturns'

/** The rooms that have been seen before. */
const known = new WeakSet<object>()

/**
 * Shows what is in it once the graphics card has its pictures and has built its shaders, those of what is hidden at
 * first as well. Left to the frame that first shows a room, or carries out the first order, the page would stand still
 * until all of that is done.
 *
 * `model` is the file that a room comes from. Whoever comes back to one from a second location is in it at once,
 * because a page without walls would be worse than one that stands still for a moment.
 *
 * `pictures` are those that three.js does not know of, because a changed shader reads them.
 */
export function Ready({
  model,
  pictures,
  onReady,
  children
}: {
  model?: object
  pictures?: readonly Texture[]
  onReady?: () => void
  children: ReactNode
}) {
  const group = useRef<Group>(null)
  const { gl, camera, scene, internal } = useThree()
  const returns = useContextReturns()
  /** The graphics context that has it all. One that was lost comes back empty. */
  const [there, setThere] = useState(model && known.has(model) ? returns : undefined)
  // Before the next picture is drawn, so that what waits for it is in that one too.
  useLayoutEffect(() => {
    if (there === returns) onReady?.()
  }, [there, returns, onReady])
  useEffect(() => {
    const gone = new AbortController()
    const view = { renderer: gl, camera, scene, intoBuffer: internal.priority > 0, pictures, signal: gone.signal }
    void sendToGraphicsCard(group.current!, view).then(() => {
      if (gone.signal.aborted) return
      if (model) known.add(model)
      setThere(returns)
    })
    return () => gone.abort()
  }, [gl, camera, scene, internal, model, pictures, returns])
  return (
    <group ref={group} visible={there === returns}>
      {children}
    </group>
  )
}
