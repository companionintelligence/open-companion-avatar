import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Group } from 'three'
import { director } from '../../../../services/stage'
import { AvatarOptions, isFeminineAvatar } from '../../avatar/AvatarOptions'
import type { SceneSpec } from '../scenes'
import { castMoves, makeActor, type Asset } from '../dioramas/cast'
import { companionWalk, type Performance } from './performance'

export default function RoomPartner({
  show,
  scene,
  selected,
  scale
}: {
  show: Performance
  scene: SceneSpec
  selected: string
  scale: number
}) {
  const choice = AvatarOptions[show.partner as keyof typeof AvatarOptions]
  const model = choice !== selected ? choice : isFeminineAvatar(choice) ? AvatarOptions.Tess : AvatarOptions.Brad
  const files = useMemo(() => [model, ...castMoves()], [model])
  const assets = useGLTF(files) as unknown as Asset[]
  const stage = useRef<Group>(null)
  const companion = useRef<ReturnType<typeof makeActor> | undefined>(undefined)
  const walk = useMemo(() => companionWalk(scene.stage.floor, director.position, 1), [scene])
  useLayoutEffect(() => {
    if (!stage.current || !walk) return
    const person = makeActor(stage.current, assets[0], assets.slice(1), 1, { model, scale })
    companion.current = person
    return () => {
      companion.current = undefined
      person.dispose()
    }
  }, [assets, model, scale, walk])
  useFrame(({ clock, camera }, dt) => {
    const lead = director.position
    const mark = walk?.(lead, dt)
    if (!mark || !companion.current) return
    show.listeningTo = mark
    const speaking = show.speaking !== undefined
    companion.current.pose(
      {
        t: clock.elapsedTime,
        a: { ...lead, yaw: director.yaw, weight: 0, distance: 0 },
        b: mark,
        speaker: show.speaking ?? 0,
        speaking: speaking ? (performance.now() - show.since) / 1000 : 100,
        live: speaking,
        fixture: director.showing,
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
      show.voice?.()
    )
  })
  return <group ref={stage} name="scene-partner" />
}
