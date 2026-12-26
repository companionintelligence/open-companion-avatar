import { useCursor } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { useMemo, useRef, useState } from 'react'
import { Box3, DoubleSide, MeshBasicMaterial, Vector3, type Group, type Mesh } from 'three'
import { seatDepth, type Action, type Point, type Stage } from '@ci-avatar/engine/walk'
import { StageState, aimAt, direct, director, type StageStatus } from '../../../services/stage'
import { RealRoomState, type RealRoomStatus } from '../../../services/stage/realRoom'
import { NameTag } from '../xr/NameTag'
import { pointTo } from '../xr/link'
import { greet } from './greet'
import { wasDrag } from './onlooker'
import { chair, seenOver, standing } from './touchable'
import type { TouchDrive } from './touchDrive'
import { walkFloor } from './walkFloor'

/** Never drawn. A ray meets both of its sides, so that it is known where it leaves. */
const unseen = new MeshBasicMaterial({ side: DoubleSide })

const sitOn = (id: string): Action => ({ do: 'sit', on: id })

/** Everything in a scene that has a name and can be tapped, and what a tap on it asks for. */
const named = (
  { things, seats }: Stage,
  carrying?: string,
  placements?: ReadonlyMap<string, string>,
  floorHeight?: (x: number, z: number) => number
) => [
  ...things.flatMap(({ id, label, at, size, use, portable, slot }) => {
    if (id === carrying || !size) return []
    const tap = (): Action => {
      if (slot && carrying) return { do: 'fetch', what: carrying, to: id }
      if (portable) return { do: 'fetch', what: id }
      return { do: use && director.it === id && !director.moving ? 'use' : 'show', what: id }
    }
    const fixture = placements?.get(id)
    const position = fixture ? (things.find((t) => t.id === fixture)?.slot?.at ?? at) : at
    return [{ id, label, at: position, size, use, tap }]
  }),
  ...seats.map(({ id, label, x, z }) => {
    const at = [x, (floorHeight?.(x, z) ?? 0) + chair[1] / 2, z] as const
    return { id, label, at, size: chair, use: undefined, tap: () => sitOn(id) }
  })
]

interface StageTouchProps {
  stage: Stage
  touch?: TouchDrive
  floorHeight?: (x: number, z: number) => number
  inXR: boolean
  /** How high the avatar's head is in the scene, metres. */
  headHeight: () => number
}

/**
 * What can be tapped, clicked or pointed a headset's ray at: the floor to walk there, a seat to sit on, and each
 * thing to be shown it. A second tap on a thing the avatar is at starts it, or stops it. None of it is drawn.
 * Furniture takes its own taps, so a tap on a desk is not one on the floor behind it, and the avatar walks up to
 * the desk. One on a thing that is seen over the desk is for the thing. The seat the avatar is on takes none. They
 * are for the avatar.
 *
 * A headset has no cursor that changes over a thing, so there the thing's name appears.
 */
export function StageTouch({ stage, inXR, headHeight, floorHeight, touch }: StageTouchProps) {
  const [{ seated, carrying, placements }] = useSimpleStore(StageState) as [StageStatus, unknown]
  const group = useRef<Group>(null)
  const [over, setOver] = useState<string>()
  useCursor(over !== undefined)

  const floor = useMemo(() => walkFloor(stage, floorHeight), [stage, floorHeight])
  const blocks = useMemo(() => {
    const shapes = standing(stage)
    if (floorHeight) {
      for (const { block } of shapes) {
        block.computeBoundingBox()
        const centre = block.boundingBox!.getCenter(new Vector3())
        block.translate(0, floorHeight(centre.x, centre.z), 0)
      }
    }
    return shapes
  }, [stage, floorHeight])
  const targets = useMemo(
    () => named(stage, carrying, placements, floorHeight),
    [stage, carrying, placements, floorHeight]
  )
  const raycast = useMemo(() => {
    const box = ({ at, size }: (typeof targets)[number]) =>
      new Box3().setFromCenterAndSize(new Vector3(...at), new Vector3(...size))
    return seenOver(targets.map(box))
  }, [targets])
  const taken = seated ? director.seat?.id : undefined

  const spot = ({ point }: ThreeEvent<MouseEvent>): Point => {
    const { x, z } = group.current?.worldToLocal(point.clone()) ?? point
    return { x, z }
  }
  // The touch volumes for counters and props extend above their visible
  // surfaces. A person behind one must still be selectable above the desk.
  const overDesk = (event: ThreeEvent<MouseEvent>) => {
    if (!touch?.select || !group.current) return false
    const hit = event.intersections.find(
      ({ object }) => object.name.startsWith('cast-touch-') || object.parent?.name === 'avatar-touch'
    )
    if (!hit) return false
    const local = group.current.worldToLocal(hit.point.clone())
    if (local.y - (floorHeight?.(local.x, local.z) ?? 0) < 1.02) return false
    const role = Number(hit.object.name.split('-').at(-1))
    touch.select(role === 1 || role === 2 || role === 3 ? role : 0)
    return true
  }
  const press = (order: (event: ThreeEvent<MouseEvent>) => Action) => (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (wasDrag(event) || overDesk(event)) return
    const action = order(event)
    if (touch?.interact) touch.interact(action)
    else direct(action)
  }
  const walk = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (wasDrag(event) || overDesk(event)) return
    const point = spot(event)
    if (touch?.walk) return touch.walk(point)
    aimAt(point)
    direct({ do: 'there' })
  }
  const under = (id: string) => ({
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      setOver(id)
    },
    onPointerOut: () => setOver((now) => (now === id ? undefined : now))
  })
  const point = inXR ? (event: ThreeEvent<PointerEvent>) => pointTo(spot(event)) : undefined
  const tagged = inXR && targets.find(({ id }) => id === over)

  return (
    <group ref={group} pointerEventsType={{ allow: 'ray' }}>
      {tagged && <NameTag thing={tagged} headHeight={headHeight} />}
      <mesh name="stage-floor" geometry={floor} visible={false} onClick={walk} onPointerMove={point} />
      {blocks.map(({ block, seat }, i) =>
        seat ? (
          seat !== taken && (
            <mesh
              key={i}
              geometry={block}
              material={unseen}
              raycast={raycast}
              visible={false}
              onClick={press(() => sitOn(seat))}
              {...under(seat)}
            />
          )
        ) : (
          <mesh key={i} geometry={block} material={unseen} raycast={raycast} visible={false} onClick={walk} />
        )
      )}
      {targets.map(
        ({ id, at, size, tap }) =>
          id !== taken && (
            <mesh
              key={id}
              name={`stage-thing-${id}`}
              position={[...at]}
              visible={false}
              onClick={press(tap)}
              onPointerMove={inXR ? () => pointTo({ x: at[0], z: at[2] }) : undefined}
              {...under(id)}
            >
              <boxGeometry args={[...size]} />
            </mesh>
          )
      )}
    </group>
  )
}

/**
 * The avatar, for a tap or a headset's ray. It greets the visitor, and is out of the way while it is being
 * placed. One that `floats` does not bend for a seat.
 */
export function AvatarTouch({ floats, touch }: { floats: boolean; touch?: TouchDrive }) {
  const [{ ready, seated }] = useSimpleStore(StageState) as [StageStatus, unknown]
  const [{ state }] = useSimpleStore(RealRoomState) as [RealRoomStatus, unknown]
  const [over, setOver] = useState(false)
  useCursor(over)
  const bent = seated && !floats
  return (
    <group
      name="avatar-touch"
      visible={false}
      pointerEvents={ready && state !== 'placing' ? 'auto' : 'none'}
      pointerEventsType={{ allow: 'ray' }}
      onClick={(event) => {
        event.stopPropagation()
        if (wasDrag(event)) return
        if (touch?.select) touch.select(0)
        else greet()
      }}
      onPointerOver={(event) => {
        event.stopPropagation()
        setOver(true)
      }}
      onPointerOut={() => setOver(false)}
    >
      {bent ? (
        <>
          <mesh position={[0, 0.88, -seatDepth]}>
            <cylinderGeometry args={[0.24, 0.24, 0.92, 12]} />
          </mesh>
          <mesh position={[0, 0.28, -seatDepth / 2]}>
            <boxGeometry args={[0.42, 0.56, seatDepth + 0.3]} />
          </mesh>
        </>
      ) : (
        <mesh position-y={0.88}>
          <cylinderGeometry args={[0.24, 0.24, 1.7, 12]} />
        </mesh>
      )}
    </group>
  )
}

/** A forgiving hit area follows each actor's feet, without raycasting the animated skin. */
export function CastTouch({
  touch,
  role,
  life,
  floorHeight
}: {
  touch: TouchDrive
  role: 1 | 2 | 3
  life: number
  floorHeight?: (x: number, z: number) => number
}) {
  const body = useRef<Mesh>(null)
  useFrame(() => {
    const mesh = body.current
    if (!mesh) return
    const at = touch.position(role)
    if (!at) mesh.position.y = -1000
    else mesh.position.set(at.x, (floorHeight?.(at.x, at.z) ?? 0) + 0.88 * life, at.z)
  })
  return (
    <mesh
      ref={body}
      name={`cast-touch-${role}`}
      position-y={-1000}
      visible={false}
      onClick={(event) => {
        event.stopPropagation()
        if (!wasDrag(event) && touch.position(role)) touch.select?.(role)
      }}
    >
      <cylinderGeometry args={[0.31 * life, 0.31 * life, 1.8 * life, 12]} />
    </mesh>
  )
}
