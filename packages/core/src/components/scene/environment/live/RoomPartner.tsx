import { working } from './workActor'
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Group } from 'three'
import { director } from '../../../../services/stage'
import { AvatarOptions } from '../../avatar/AvatarOptions'
import type { SceneSpec } from '../scenes'
import { isDiorama } from '../environmentTypes'
import { castFiles, castMoves, ensembleSkin, makeActor, type Asset } from '../dioramas/cast'
import {
  companionWalk,
  routineGesture,
  routineWalk,
  routineStation,
  speakerAt,
  waitingFor,
  type Performance
} from './performance'

export default function RoomPartner({
  show,
  scene,
  selected,
  role = 1,
  scale
}: {
  show: Performance
  scene: SceneSpec
  role?: 0 | 1
  selected: string
  scale: number
}) {
  const choice = isDiorama(scene.id)
    ? castFiles(scene.id, selected)[role]
    : AvatarOptions[show.partner as keyof typeof AvatarOptions]
  const model = ensembleSkin(choice, selected)
  const files = useMemo(() => [model, ...castMoves()], [model])
  const assets = useGLTF(files) as unknown as Asset[]
  const stage = useRef<Group>(null)
  const companion = useRef<ReturnType<typeof makeActor> | undefined>(undefined)
  const table = scene.stage.things.find((t) => t.id === 'guest')?.at
  const errand = useMemo(routineWalk, [])
  const inspect = useMemo(routineGesture, [])
  const walk = useMemo(() => companionWalk(scene.stage.floor, scene.stage.start, role ? 1 : -1), [scene, role])
  useLayoutEffect(() => {
    if (!stage.current || !walk) return
    const person = makeActor(stage.current, assets[0], assets.slice(1), role, { model, scale })
    companion.current = person
    return () => {
      if (role === 1) show.listeningTo = undefined
      else show.firstAt = undefined
      companion.current = undefined
      person.dispose()
    }
  }, [assets, model, scale, walk, role, show])
  useFrame(({ clock, camera }, dt) => {
    if (role === 1 && companion.current && working(companion.current, show, 1, clock.elapsedTime, scene.floorHeight)) return
    const lead = director.position
    const actor = role ? 1 : 3
    const stop = role ? routineStation(show, 1, lead) : undefined
    const task = errand(stop, show.listeningTo, dt)
    const mark = walk?.(
      lead,
      dt,
      role ? show.firstAt : show.listeningTo,
      role ? show.station : undefined,
      show.manual?.[actor] ?? task,
      show.guestAt,
      show.approach,
      waitingFor(show, actor, lead),
      show.visitorAt
    )
    if (!mark || !companion.current) return
    if (role === 1) {
      show.listeningTo = mark
      show.reportPosition?.(mark)
    } else show.firstAt = mark
    const guide = { ...lead, yaw: director.yaw, weight: 0, distance: 0 }
    const speaking = !show.guestSpeaking && show.speaking !== undefined
    const speaker = speakerAt(show, actor, lead)
    const gesture = inspect(scene.stage.things, stop, mark, show.routine?.stand)
    companion.current.pose(
      {
        t: clock.elapsedTime,
        a: role ? guide : mark,
        b: role ? mark : guide,
        ground: scene.floorHeight?.(mark.x, mark.z),
        speaker: show.speaking ?? 0,
        speaking: speaking ? (performance.now() - show.since) / 1000 : 100,
        live: speaking,
        fixture:
          director.showing ??
          (speaker
            ? [speaker.x, 1.52, speaker.z]
            : show.guestSpeaking && table
              ? [table[0], 1.57, table[2] - 1.02]
              : gesture?.at),
        visitor:
          show.addressing && !director.showing ? stage.current?.worldToLocal(camera.position.clone()) : undefined,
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
      show.signals?.[actor] ?? gesture
    )
  })
  return <group ref={stage} name="scene-partner" />
}
