import { working } from './workActor'
import { WorkTable } from './WorkTable'
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Group } from 'three'
import { director } from '../../../../services/stage'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import { castFiles, castMoves, ensembleSkin, makeActor, type Asset } from '../dioramas/cast'
import { isDiorama } from '../environmentTypes'
import type { JourneyScene } from './episodes'
import { guestModels } from './guestModels'
import { guestMotion } from './guestMotion'
import { guestFloor, residentWalk } from './manualWalk'
import {
  routineGesture,
  routineWalk,
  routineStation,
  speakerAt,
  type ManualWalk,
  type Performance
} from './performance'

type GuestProps = {
  show: Performance
  scene: JourneyScene
  selected: string
  scale: number
}

export default function Guest({ show, scene, selected, scale }: GuestProps) {
  const stage = useRef<Group>(null)
  const attendant = useRef<ReturnType<typeof makeActor> | undefined>(undefined)
  const model = useMemo(() => {
    const partner = AvatarOptions[show.partner as keyof typeof AvatarOptions]
    const crew = isDiorama(scene.id)
      ? castFiles(scene.id, selected).slice(0, 2)
      : partner
        ? [ensembleSkin(partner, selected)]
        : []
    return ensembleSkin(AvatarOptions[guestModels[scene.id]], selected, crew)
  }, [show.partner, scene.id, selected])
  const files = useMemo(() => [model, ...castMoves()], [model])
  const assets = useGLTF(files) as unknown as Asset[]
  const table = scene.stage.things.find((t) => t.id === 'guest')!
  const perform = useMemo(() => guestMotion(table.at, scene.id), [table, scene.id])
  const inspect = useMemo(routineGesture, [])
  const errand = useMemo(routineWalk, [])
  const walk = useMemo(() => residentWalk(guestFloor(scene.stage.floor, table.at)), [scene, table])
  const away = useRef(false)
  const listening = useRef<ManualWalk>({ right: 0, forward: 0, look: 0, moving: false })

  useLayoutEffect(() => {
    if (!stage.current) return
    const player = makeActor(stage.current, assets[0], assets.slice(1), 0, { model, scale })
    attendant.current = player
    return () => {
      show.guestAt = undefined
      attendant.current = undefined
      player.dispose()
    }
  }, [assets, model, scale, show])

  useFrame(({ clock }, dt) => {
    const player = attendant.current
    if (!player || working(player, show, 2, clock.elapsedTime, scene.floorHeight)) return
    const speaking = !!show.guestSpeaking
    // Pause a return to the counter for the greeting. Otherwise the walk
    // blend can hide the answering hand before the visitor sees it.
    const invited = show.waiting?.listener === 2 || !!show.signals?.[2]
    const stop = routineStation(show, 2, director.position)
    const task = errand(stop, show.guestAt, dt)
    const input =
      show.manual?.[2] ??
      (invited || (!task && away.current && (speaking || show.speaking !== undefined)) ? listening.current : task)
    const speaker = speakerAt(show, 2, director.position)
    const {
      mark: home,
      visitor,
      prop,
      grip
    } = perform(
      input || away.current ? 0 : dt,
      speaker ?? director.position,
      show.listeningTo,
      director.using.includes('guest'),
      speaking || !!speaker
    )
    const mark = walk(home, dt, input, director.position, [show.listeningTo, show.firstAt])
    away.current = mark !== home
    show.guestAt = mark
    const gesture = inspect(scene.stage.things, stop, mark, show.routine?.stand)
    player.pose(
      {
        t: clock.elapsedTime,
        a: mark,
        b: { ...visitor, yaw: 0, weight: 0, distance: 0 },
        ground: scene.floorHeight?.(mark.x, mark.z),
        speaker: speaking ? 0 : 1,
        speaking: speaking ? (performance.now() - show.since) / 1000 : 100,
        live: speaking,
        fixture: !away.current && grip > 0.18 ? prop : speaker ? [speaker.x, 1.52, speaker.z] : gesture?.at,
        exploring: true,
        line: {},
        firstGrip: away.current ? 0 : grip,
        secondGrip: 0,
        prop,
        effect: 0,
        attention: 0,
        asideTime: 0
      },
      undefined,
      speaking ? show.voice?.() : undefined,
      show.signals?.[2] ?? gesture
    )
  })
  return (
    <group ref={stage} name="scene-guest" userData={{ model }}>
      <WorkTable scene={scene} show={show} scale={scale} />
    </group>
  )
}
