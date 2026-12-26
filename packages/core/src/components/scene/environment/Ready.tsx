import { useThree } from '@react-three/fiber'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Group, Texture } from 'three'
import { sendToGraphicsCard } from '../avatar/sendToGraphicsCard'
import { useContextReturns } from '../rendering/useContextReturns'

/**
 * Shows what is in it once the graphics card has its pictures and has built its shaders, those of what is hidden at
 * first as well. Left to the frame that first shows a room, or carries out the first order, the page would stand still
 * until all of that is done.
 *
 * `pictures` are those that three.js does not know of, because a changed shader reads them.
 */
export function Ready({
  pictures,
  onReady,
  children
}: {
  pictures?: readonly Texture[]
  onReady?: () => void
  children: ReactNode
}) {
  const group = useRef<Group>(null)
  const { gl, camera, scene, internal } = useThree()
  const returns = useContextReturns()
  /** The graphics context that has it all. One that was lost comes back empty. */
  const [there, setThere] = useState<number>()
  useEffect(() => {
    const gone = new AbortController()
    const view = { renderer: gl, camera, scene, intoBuffer: internal.priority > 0, pictures, signal: gone.signal }
    void sendToGraphicsCard(group.current!, view).then(() => {
      if (gone.signal.aborted) return
      setThere(returns)
      onReady?.()
    })
    return () => gone.abort()
  }, [gl, camera, scene, internal, pictures, returns, onReady])
  return (
    <group ref={group} visible={there === returns}>
      {children}
    </group>
  )
}
