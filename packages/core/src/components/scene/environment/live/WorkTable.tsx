import { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { director } from '../../../../services/stage'
import type { SceneSpec } from '../scenes/sceneSpec'
import type { Performance } from './performance'
import type { ExchangeRun } from './exchangePlay'
import type { Pose } from '../dioramas/stories'
import { exchangeInside, exchangeTop, makeExchangeKit } from './exchangeKit'
import { exchangeFor } from './exchangeStories'
import { workSite } from './exchangePlay'
import { gates, planWork } from './exchangeMotion'

type Session = { run: ExchangeRun; plan: NonNullable<ReturnType<typeof planWork>>; time: number }

export function WorkTable({ show, scene, scale }: { show: Performance; scene: SceneSpec; scale: number }) {
  const ref = useRef<Group>(null)
  const table = scene.stage.things.find((t) => t.id === 'guest')!.at
  const site = workSite(table[0])
  const current = useRef<Session | undefined>(undefined)
  const kit = useRef<ReturnType<typeof makeExchangeKit> | undefined>(undefined)
  const complete = useRef(false)
  useLayoutEffect(() => {
    const story = exchangeFor(scene.id)
    const group = ref.current
    if (!story || !group) return
    const set = (kit.current = makeExchangeKit(story))
    group.add(set.root)
    complete.current = false
    show.workReady = true
    return () => {
      show.workReady = false
      group.remove(set.root)
      set.dispose()
      kit.current = undefined
      current.current = undefined
    }
  }, [show, scene.id])

  // Update the prop and publish both marks before the camera and actor mixers.
  // All three transforms sample the very same clock, even after a slow frame.
  useFrame((_, delta) => {
    const group = ref.current
    const set = kit.current
    if (!group || !set || document.hidden) return
    const run = show.exchange
    if (current.current && current.current.run !== run) {
      current.current = undefined
      set.setOpen(0)
      set.setFocus(0)
      set.object.position.fromArray(complete.current ? exchangeTop : exchangeInside)
      set.object.rotation.z = 0
      group.userData.phase = complete.current ? 'done' : 'idle'
    }
    if (!run) return
    if (show.manual || director.steering) {
      run.finish(false)
      return
    }
    if (!current.current) {
      const a = show.listeningTo as Pose | undefined,
        b = show.guestAt as Pose | undefined
      if (!a || !b || !Number.isFinite(a.distance + b.distance)) return
      const avoid = [director.position]
      if (show.firstAt) avoid.push(show.firstAt)
      const plan = planWork(run.story, scene.stage.floor, table, [{ ...a }, { ...b }], scale, avoid)
      if (!plan) {
        run.finish(false)
        return
      }
      current.current = { run, plan, time: 0 }
      run.view = (aspect, fov) => {
        const tangent = Math.tan((fov * Math.PI) / 360)
        const portrait = aspect < 0.94
        const zoom = current.current?.run.phase === 'walk' || current.current?.run.phase === 'return'
        const back = scale * Math.min(6, Math.max((zoom ? 1.54 : 0.87) / tangent, 1.05 / (tangent * aspect)))
        const offset = portrait ? 0 : Math.min(0.84, 0.225 * back * tangent * aspect)
        const x = plan.site.x - offset
        const z = plan.site.z + 0.34 * scale
        return {
          eye: [x, 1.53 * scale + 0.093 * back, z + back],
          target: [x, (portrait ? 1.38 : zoom ? 1.05 : 1.19) * scale, z]
        }
      }
    }
    const session = current.current
    const { plan } = session
    let next = session.time + Math.min(0.12, Math.max(0, delta))
    // Only wait at a stable hold. Never let a long spoken line interrupt a
    // handoff or let a faster device release an item before the other hand closes.
    if (run.talking) {
      const gate = gates.find((t) => plan.approach + t > session.time)
      if (gate !== undefined) next = Math.min(next, plan.approach + gate - 0.00001)
    }
    session.time = next
    const frame = plan.sample(next)
    set.setOpen(frame.opening)
    set.setFocus(frame.focus)
    set.object.position.fromArray(frame.item)
    set.object.rotation.z = frame.roll
    run.players = frame.actors
    run.move(frame.phase)
    Object.assign(group.userData, { phase: frame.phase, holder: frame.holder, door: frame.opening, object: frame.item })
    if (next >= plan.duration) {
      complete.current = true
      group.userData.phase = 'done'
      run.finish(true)
    }
  }, -3)
  return <group ref={ref} name="scene-exchange" position={[site.x, 0, site.z]} scale={scale} />
}
