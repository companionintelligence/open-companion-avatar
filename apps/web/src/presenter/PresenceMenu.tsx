import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Matrix4, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, Vector3 } from 'three'
import { Panel } from '../walk/panel'
import { inputKind } from '../walk/inputs'
import { choosePointer, HandPresses, releaseAction } from './menuInput'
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
      presses: new HandPresses<XRInputSource, { action?: string; point?: Vector3 }>(),
      active: undefined as XRInputSource | undefined,
    }),
    [],
  )
  const { panel, ray, transform, cursor, head, look } = ui
  function point(frame: XRFrame, input: XRInputSource) {
    const space = gl.xr.getReferenceSpace()
    if (!space || frame.session.visibilityState !== 'visible') return undefined
    const pose = frame.getPose(input.targetRaySpace, space)
    if (!pose || !ui.init) return undefined
    transform.fromArray(pose.transform.matrix)
    ray.ray.origin.setFromMatrixPosition(transform)
    ray.ray.direction.set(0, 0, -1).transformDirection(transform)
    const button = panel.pick(ray)
    const floor = button ? null : floorPoint(ray.ray.origin, ray.ray.direction, head)
    const press = ui.presses.get(input)
    if (press === null) return undefined
    const action = press
      ? press.action && press.point
        ? releaseAction(press.action, button?.action, ray.ray.distanceToPoint(press.point))
        : undefined
      : button?.action
    // A pinch begun over the strip must never relocate the avatar.
    const placement = press?.point ? null : floor
    const target = button?.point ?? (action ? press?.point : undefined)
    return { source: input, action, target, placement, priority: action ? 3 : target ? 2 : placement ? 1 : 0 }
  }
  useEffect(() => {
    const xr = gl.xr.getSession()
    if (!xr) return
    const start = (e: XRInputSourceEvent) => {
      const input = e.inputSource
      if (inputKind(input) !== 'hand') return
      ui.presses.end(input)
      const hit = point(e.frame, input)
      ui.presses.start(input, hit ? { action: hit.action, point: hit.target } : null)
    }
    const end = (e: XRInputSourceEvent) => {
      ui.presses.end(e.inputSource)
    }
    const select = (e: XRInputSourceEvent) => {
      const hit = point(e.frame, e.inputSource)
      end(e)
      if (!hit) return
      ui.active = e.inputSource
      if (hit.placement) place(hit.placement)
      switch (hit.action) {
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
          void xr.end().catch(() => {})
          break
      }
    }
    const stop = () => {
      session.discard()
      session.interrupt()
    }
    const cancel = () => ui.presses.cancel()
    const changed = (e: XRInputSourcesChangeEvent) => {
      for (const input of e.removed) {
        if (ui.presses.get(input) !== undefined) ui.presses.start(input, null)
        if (ui.active === input) ui.active = undefined
      }
    }
    const reset = () => {
      cancel()
      ui.init = false
    }
    const space = gl.xr.getReferenceSpace()
    space?.addEventListener('reset', reset)
    xr.addEventListener('selectstart', start)
    xr.addEventListener('selectend', end)
    xr.addEventListener('visibilitychange', cancel)
    xr.addEventListener('inputsourceschange', changed)
    xr.addEventListener('select', select)
    xr.addEventListener('squeeze', stop)
    return () => {
      space?.removeEventListener('reset', reset)
      xr.removeEventListener('selectstart', start)
      xr.removeEventListener('selectend', end)
      xr.removeEventListener('visibilitychange', cancel)
      xr.removeEventListener('inputsourceschange', changed)
      xr.removeEventListener('select', select)
      xr.removeEventListener('squeeze', stop)
    }
  })
  useEffect(() => {
    ui.presses.cancel()
    panel.reset()
  }, [mode, panel, ui])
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
    let hover: ReturnType<typeof point>
    for (const input of frame.session.inputSources) {
      const hit = point(frame, input)
      if (hit) hover = choosePointer(hover, hit, ui.active)
    }
    panel.hover = hover?.action
    if (hover?.target) cursor.position.copy(hover.target)
    else if (hover?.placement) cursor.position.set(hover.placement[0], 0.015, hover.placement[2])
    else return
    cursor.visible = true
  })
  return (
    <>
      <primitive object={panel.mesh} />
      <primitive object={cursor} />
    </>
  )
}
