import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Group } from 'three'
import { director } from '../../../../services/stage'
import { castMoves, makeActor, type Asset } from '../dioramas/cast'
import type { JourneyId } from '../environmentTypes'
import { castFor, type JourneyScene } from './sceneCast'
import { visitorModel } from './visitorModel'
import type { Performance } from './performance'
import { meetingView, visitorMotion } from './visitorMotion'

type VisitorProps = {
  show: Performance
  scene: JourneyScene
  selected: string
  scale: number
  from: JourneyId
  away: boolean
}

export default function Visitor({ show, scene, from, away, selected, scale }: VisitorProps) {
  const stage = useRef<Group>(null)
  const actor = useRef<ReturnType<typeof makeActor> | undefined>(undefined)
  const model = useMemo(
    () => visitorModel(from, scene.id, away, selected, show.partner),
    [from, scene.id, away, selected, show.partner]
  )
  const files = useMemo(() => [model, ...castMoves()], [model])
  const assets = useGLTF(files) as unknown as Asset[]
  const walk = useMemo(() => visitorMotion(scene.stage.floor), [scene])
  const pose = useRef<ReturnType<typeof walk>>(undefined)
  useLayoutEffect(() => {
    const player = makeActor(stage.current!, assets[0], assets.slice(1), 1, { model, scale })
    actor.current = player
    player.actor.visible = false
    show.visitorView = (aspect, fov) => {
      const frame = pose.current
      if (!frame) return
      const { host, destination } = frame
      const y = scene.floorHeight?.(host.x, host.z) ?? 0
      return meetingView(host, destination, y, scale, aspect, fov, director.position)
    }
    return () => {
      show.visitorAt = undefined
      show.visitorView = undefined
      pose.current = undefined
      actor.current = undefined
      player.dispose()
    }
  }, [assets, model, scale, show, scene])

  useFrame(({ clock }, dt) => {
    const player = actor.current
    if (!player) return
    const now = performance.now()
    const frame = walk(show, director.position, dt, now)
    pose.current = frame
    player.actor.visible = !!frame
    if (!frame) {
      show.visitorAt = undefined
      return
    }
    const { mark, gesture, gaze } = frame
    show.visitorAt = mark
    const speaking = !!show.visitorSpeaking
    const height = (scene.floorHeight?.(gaze.x, gaze.z) ?? 0) + 1.54 * scale
    player.pose(
      {
        t: clock.elapsedTime,
        a: { ...gaze, yaw: 0, distance: 0, weight: 0 },
        b: mark,
        ground: scene.floorHeight?.(mark.x, mark.z),
        speaker: speaking ? 1 : 0,
        speaking: speaking ? (now - show.since) / 1000 : 100,
        live: speaking,
        fixture: [gaze.x, height, gaze.z],
        exploring: true,
        line: {},
        firstGrip: 0,
        secondGrip: 0,
        prop: [0, 0, 0],
        effect: 0,
        attention: 0,
        asideTime: 0
      },
      undefined,
      speaking ? show.voice?.() : undefined,
      gesture
    )
  })
  return <group ref={stage} name="visiting-companion" userData={{ model, from, name: castFor(from)!.people[1].name }} />
}
