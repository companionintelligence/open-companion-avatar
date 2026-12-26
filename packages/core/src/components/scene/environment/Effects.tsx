import { useSimpleStore } from '@hexafield/simple-store/react'
import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Vector3, type Group, type Light } from 'three'
import type { Thing } from '@ci-avatar/engine/walk'
import { ConversationStatusState } from '../../../services/conversation/conversationStatus'
import { director, StageState, type StageStatus } from '../../../services/stage'
import {
  playLoop,
  readySound,
  type LoopSound,
  type Playing,
  type ShortSound
} from '../../../services/stage/loopSound'
import { lightOf, resetLevels, sounds, tickLevels } from './levels'
import { RoomLamp } from './RoomLamp'
import { Shade } from './Shade'
import type { Effect, SceneSpec } from './scenes/sceneSpec'

/** How much of its own volume a sound keeps while the avatar talks over it. */
const under = 0.3

function Sound({ id, sound, at }: { id: string; sound: LoopSound; at: Thing['at'] }) {
  const place = useRef<Group>(null)
  const playing = useRef<Playing>(undefined)
  const talking = useRef(false)
  useEffect(() => {
    const now = playLoop(sound, place.current!.getWorldPosition(new Vector3()))
    playing.current = now
    talking.current = false
    sounds.set(id, now)
    return () => {
      sounds.delete(id)
      now.stop()
    }
  }, [id, sound])
  useFrame(() => {
    const speaking = ConversationStatusState.get().status === 'speaking'
    if (speaking === talking.current) return
    talking.current = speaking
    playing.current?.level(speaking ? under : 1)
  })
  return <group ref={place} position={[...at]} />
}

/** What rings under the hand that switches a thing. What is on, or off again, as a visit begins was not switched. */
function Struck({ sound, on, visit, at }: { sound: ShortSound; on: boolean; visit: number; at: Thing['at'] }) {
  const place = useRef<Group>(null)
  const play = useMemo(() => readySound(sound), [sound])
  const was = useRef({ on, visit })
  useEffect(() => {
    const switched = was.current.on !== on && was.current.visit === visit
    was.current = { on, visit }
    if (switched) play(place.current!.getWorldPosition(new Vector3()))
  }, [on, visit, play])
  return <group ref={place} position={[...at]} />
}

/** The light stays in the scene while it is off, because a scene with another light in it compiles every material anew. */
function Glow({ light, id }: { light: NonNullable<Effect['light']>; id: string }) {
  const lamp = useRef<Light>(null)
  const level = lightOf(id)
  useFrame(() => {
    if (lamp.current) lamp.current.intensity = light.intensity * level.value
  })
  return <RoomLamp ref={lamp} {...light} intensity={0} />
}

/** Keeps the levels that the lamps, the walls and the shaders of this scene go by. */
function Levels({ effects, things }: { effects: NonNullable<SceneSpec['effects']>; things: readonly Thing[] }) {
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  // The avatar comes onto the stage a moment later, so what is on already has to be asked of the scene.
  useLayoutEffect(
    () =>
      resetLevels(
        effects,
        things.filter(({ use }) => use?.running).map(({ id }) => id)
      ),
    [effects, things]
  )
  // After the avatar, whose hand switches them, and before everything that is drawn by them.
  useFrame(
    ({ clock }, dt) => tickLevels(effects, director.using, clock.elapsedTime, Math.min(dt, 0.1), still.matches),
    -1
  )
  return null
}

/** The light and the sound of the things in a scene that are on. What moves or lights up is in the room itself. */
export function Effects({ scene }: { scene: SceneSpec }) {
  const [{ using, visit }] = useSimpleStore(StageState) as [StageStatus, unknown]
  const { effects } = scene
  if (!effects) return null
  return (
    <>
      <Levels effects={effects} things={scene.stage.things} />
      {Object.values(effects).some(({ shade }) => shade) && <Shade effects={effects} />}
      {Object.entries(effects).map(([id, { light, sound, struck }]) => {
        const thing = scene.stage.things.find((one) => one.id === id)
        return (
          <group key={id}>
            {light && <Glow light={light} id={id} />}
            {struck && thing && (
              <Struck sound={struck} on={using.includes(id)} visit={visit} at={thing.use?.hand ?? thing.at} />
            )}
            {sound && thing && using.includes(id) && <Sound id={id} sound={sound} at={thing.at} />}
          </group>
        )
      })}
    </>
  )
}
