import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Matrix4, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, Vector3 } from 'three'
import { Panel } from '../walk/panel'
import { floorPoint, frontOf } from './spatialInput'
import type { Anchor } from './presenceFraming'
import type { PresenterSession } from './session'

type Props = {
  session: PresenterSession
  mode: 'holo' | 'flat'
  onMode: (mode: Props['mode']) => void
  place: (p: Anchor) => void
  status: string
  handsFree: boolean
}

// Keep the controls in the tracked scene. Most headsets don't provide a DOM
// overlay. Selecting a floor point only moves the avatar, never the viewer.
export default function PresenceMenu({ session, mode, onMode, place, status, handsFree }: Props) {
  const gl = useThree((s) => s.gl)
  const ui = useMemo(
    () => ({
      panel: new Panel(),
      ray: new Raycaster(),
      transform: new Matrix4(),
      cursor: new Mesh(
        new SphereGeometry(0.011, 12, 8),
        new MeshBasicMaterial({ color: 0xffd492, depthTest: false }),
      ),
      head: new Vector3(),
      look: new Vector3(),
      init: false,
      active: undefined as XRInputSource | undefined,
    }),
    [],
  )
  const { panel, ray, transform, cursor, head, look } = ui
  function point(frame: XRFrame, input: XRInputSource, select = false) {
    const space = gl.xr.getReferenceSpace()
    if (!space || frame.session.visibilityState !== 'visible') return false
    const pose = frame.getPose(input.targetRaySpace, space)
    if (!pose || !ui.init) return false
    transform.fromArray(pose.transform.matrix)
    ray.ray.origin.setFromMatrixPosition(transform)
    ray.ray.direction.set(0, 0, -1).transformDirection(transform)
    const button = panel.pick(ray)
    const floor = button ? null : floorPoint(ray.ray.origin, ray.ray.direction, head)
    panel.hover = button?.action
    cursor.visible = Boolean(button || floor)
    if (button) cursor.position.copy(button.point)
    if (floor) cursor.position.set(floor[0], 0.015, floor[2])
    if (select) {
      ui.active = input
      if (floor) place(floor)
      switch (button?.action) {
        case 'Holo':
          onMode('holo')
          break
        case 'Flat':
          onMode('flat')
          break
        case 'Talk':
          void session.listen()
          break
        case 'Send':
          session.sendMic()
          break
        case 'Stop':
          session.discard()
          session.interrupt()
          break
        case 'Reset':
          ui.init = false
          break
        case 'Exit':
          void frame.session.end().catch(() => {})
          break
      }
    }
    return cursor.visible
  }
  useEffect(() => {
    const xr = gl.xr.getSession()
    if (!xr) return
    const select = (e: XRInputSourceEvent) => {
      point(e.frame, e.inputSource, true)
    }
    const stop = () => {
      session.discard()
      session.interrupt()
    }
    const reset = () => {
      ui.init = false
    }
    const space = gl.xr.getReferenceSpace()
    space?.addEventListener('reset', reset)
    xr.addEventListener('select', select)
    xr.addEventListener('squeeze', stop)
    return () => {
      space?.removeEventListener('reset', reset)
      xr.removeEventListener('select', select)
      xr.removeEventListener('squeeze', stop)
    }
  })
  useEffect(() => { panel.reset() }, [mode, panel])
  useEffect(() => {
    cursor.renderOrder = 31
    return () => {
      panel.mesh.material.map?.dispose()
      for (const m of [panel.mesh, cursor]) {
        m.geometry.dispose()
        m.material.dispose()
      }
    }
  }, [panel, cursor])
  useFrame((_, _dt, frame) => {
    cursor.visible = false
    const space = gl.xr.getReferenceSpace()
    if (!frame || !space || frame.session.visibilityState !== 'visible') return
    const viewer = frame.getViewerPose(space)
    if (!viewer) return
    transform.fromArray(viewer.transform.matrix)
    head.setFromMatrixPosition(transform)
    look.set(0, 0, -1).transformDirection(transform)
    if (!ui.init) {
      const start = frontOf(head, look)
      if (!start) return
      ui.init = true
      panel.reset()
      place(start)
    }
    const talk =
      session.phase === 'Ready' ? 'Talk' : session.phase === 'Listening' && !handsFree ? 'Send' : 'Stop'
    // Position the menu below the guide's hands rather than covering the face.
    head.y -= mode === 'holo' ? 0.48 : 0.32
    panel.update(
      head,
      Math.atan2(look.x, look.z),
      handsFree ? 'Mic on · ' + status : status,
      ['Holo', 'Flat', talk, 'Reset', 'Exit'],
      mode === 'flat' ? 'Flat' : 'Holo',
    )
    const inputs = Array.from(frame.session.inputSources)
    if (ui.active && inputs.includes(ui.active) && point(frame, ui.active)) return
    for (const input of inputs) if (point(frame, input)) return
    panel.hover = undefined
  })
  return (
    <>
      <primitive object={panel.mesh} />
      <primitive object={cursor} />
    </>
  )
}
