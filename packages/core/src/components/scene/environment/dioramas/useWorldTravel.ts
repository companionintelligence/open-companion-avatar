import { useEffect, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as T from 'three'
import { elevation } from './ground'
import type { DioramaId } from '../environmentTypes'

const up = new T.Vector3(0, 1, 0)
type Controls = { target: T.Vector3; update: () => void }

// Movement belongs to the focused canvas. Don't intercept chat, shortcuts
// elsewhere on the page, or the pose of a headset-owned camera.
export function useWorldTravel(id: DioramaId | undefined, reset: () => void,
  controls: RefObject<Controls | null>) {
  const { gl, camera } = useThree()
  const held = useRef(new Set<string>())
  useEffect(() => {
    if (!id) return
    const surface = gl.domElement
    const previous = surface.getAttribute('tabindex')
    surface.tabIndex = 0
    const pressed = held.current
    const stop = () => pressed.clear()
    const focus = () => surface.focus({ preventScroll: true })
    const key = (event: KeyboardEvent) => {
      if (event.metaKey || event.altKey || event.ctrlKey) return
      if (event.code === 'Home') {
        event.preventDefault()
        stop()
        reset()
      } else if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code)) pressed.add(event.code)
    }
    const release = (event: KeyboardEvent) => { pressed.delete(event.code) }
    surface.addEventListener('pointerdown', focus)
    surface.addEventListener('keydown', key)
    surface.addEventListener('keyup', release)
    surface.addEventListener('blur', stop)
    window.addEventListener('blur', stop)
    return () => {
      if (previous == null) surface.removeAttribute('tabindex')
      else surface.setAttribute('tabindex', previous)
      surface.removeEventListener('pointerdown', focus)
      surface.removeEventListener('keydown', key)
      surface.removeEventListener('keyup', release)
      surface.removeEventListener('blur', stop)
      window.removeEventListener('blur', stop)
      stop()
    }
  }, [id, gl, reset])

  useFrame((_, dt) => {
    const keys = held.current
    const orbit = controls.current
    if (!id || !keys.size || !orbit || gl.xr.isPresenting) return
    const forward = camera.getWorldDirection(new T.Vector3()).setY(0).normalize()
    const side = forward.clone().cross(up)
    const motion = forward.multiplyScalar(+keys.has('KeyW') - +keys.has('KeyS'))
      .addScaledVector(side, +keys.has('KeyD') - +keys.has('KeyA')).normalize()
    const next = camera.position.clone().addScaledVector(motion, Math.min(dt,.1) * 2.6)
    if (id === 'tidewatch') {
      next.z = T.MathUtils.clamp(next.z, -1.54, 20)
      next.x = T.MathUtils.clamp(next.x, -1.94, next.z < 1.54 ? -.18 : .9)
      next.y = 1.55
    } else {
      const hangar = id === 'star-ferry'
      const width = hangar ? 6.69 : 30
      next.x = T.MathUtils.clamp(next.x, -width, width)
      next.z = T.MathUtils.clamp(next.z, hangar ? -2.8 : -30, hangar ? 21 : 30)
      const floor = elevation(next.x,next.z,id)
      next.y = (id === 'aurora-post' ? Math.max(-.038,floor) : floor) + 1.55
    }
    orbit.target.add(next.clone().sub(camera.position))
    camera.position.copy(next)
    orbit.update()
  })
}
