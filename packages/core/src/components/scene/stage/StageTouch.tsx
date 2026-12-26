import { useCursor } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { useMemo, useRef, useState } from 'react'
import { Box3, DoubleSide, MeshBasicMaterial, ShapeGeometry, Vector3, type Group } from 'three'
import { distance, seatDepth, type Action, type Point, type Stage } from '@ci-avatar/engine/walk'
import { StageState, aimAt, direct, director, type StageStatus } from '../../../services/stage'
import { RealRoomState, type RealRoomStatus } from '../../../services/stage/realRoom'
import { NameTag } from '../xr/NameTag'
import { pointTo } from '../xr/link'
import { greet } from './greet'
import { wasDrag } from './onlooker'
import { chair, gap, handle, outline, seenOver, standing } from './touchable'

/** Never drawn. A ray meets both of its sides, so that it is known where it leaves. */
const unseen = new MeshBasicMaterial({ side: DoubleSide })

const sitOn = (id: string): Action => ({ do: 'sit', on: id })

/**
 * Everything in a scene that has a name and can be tapped, and what a tap on it asks for. A thing that is started some
 * way off, as the sky is by a bell, can be tapped there as well: it is what the avatar tells the visitor to touch.
 */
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
    const thing = { key: id, id, label, at: position, size, use, tap }
    const hand = use?.hand
    return hand && gap(hand, at, size) > 0.3 ? [thing, { ...thing, key: `${id} by hand`, at: hand, size: handle }] : [thing]
  }),
  ...seats.map(({ id, label, x, z }) => {
    const at = [x, (floorHeight?.(x, z) ?? 0) + chair[1] / 2, z] as const
    return { key: id, id, label, at, size: chair, use: undefined, tap: () => sitOn(id) }
  })
]

interface StageTouchProps {
  stage: Stage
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
export function StageTouch({ stage, inXR, headHeight, floorHeight }: StageTouchProps) {
  const [{ seated, carrying, placements }] = useSimpleStore(StageState) as [StageStatus, unknown]
  const group = useRef<Group>(null)
  /** The key of what is pointed at. */
  const [over, setOver] = useState<string>()
  useCursor(over !== undefined)

  const floor = useMemo(
    () => new ShapeGeometry(stage.floor.bounds.map(outline)).rotateX(-Math.PI / 2),
    [stage]
  )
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
  const targets = useMemo(() => named(stage, carrying, placements, floorHeight), [stage, carrying, placements, floorHeight])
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
  const press = (order: (event: ThreeEvent<MouseEvent>) => Action) => (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (!wasDrag(event)) direct(order(event))
  }
  const walk = press((event) => {
    aimAt(spot(event))
    return { do: 'there' }
  })
  const under = (key: string) => ({
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      setOver(key)
    },
    onPointerOut: () => setOver((now) => (now === key ? undefined : now))
  })
  const pointsAt = (thing?: string) =>
    inXR ? (event: ThreeEvent<PointerEvent>) => pointTo(spot(event), thing, event.pointerId) : undefined
  /**
   * For each piece of furniture that belongs to a thing, the place where that thing's name hangs: over the hand that
   * starts it or over the thing, whichever is near. Where neither is, the piece is a second one like it.
   */
  const pieces = useMemo(
    () =>
      blocks.map(({ part }, i) => {
        const places = targets.filter(({ id }) => id === part?.of)
        if (!part || !places.length) return undefined
        const away = ({ at: [x, , z] }: (typeof targets)[number]) => distance({ x, z }, part.middle)
        const near = places.reduce((best, place) => (away(place) < away(best) ? place : best))
        if (away(near) < 1) return near
        const { x, z } = part.middle
        return { ...places[0], key: `${part.of} ${i}`, at: [x, places[0].at[1], z] as const }
      }),
    [blocks, targets]
  )
  const tagged = inXR && [...targets, ...pieces].find((place) => place?.key === over)

  return (
    <group ref={group} pointerEventsType={{ allow: 'ray' }}>
      {tagged && <NameTag thing={tagged} headHeight={headHeight} />}
      <mesh name="stage-floor" geometry={floor} visible={false} onClick={walk} onPointerMove={pointsAt()} />
      {blocks.map(({ block, seat }, i) => {
        const thing = pieces[i]
        if (thing)
          return (
            <mesh
              key={i}
              name={`stage-foot-${thing.id}`}
              geometry={block}
              visible={false}
              onClick={press(thing.tap)}
              onPointerMove={pointsAt(thing.id)}
              {...under(thing.key)}
            />
          )
        return seat ? (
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
      })}
      {targets.map(
        ({ key, id, at, size, tap }) =>
          id !== taken && (
            <mesh
              key={key}
              name={`stage-thing-${id}`}
              position={[...at]}
              visible={false}
              onClick={press(tap)}
              onPointerMove={
                inXR
                  ? ({ pointerId }: ThreeEvent<PointerEvent>) => pointTo({ x: at[0], z: at[2] }, id, pointerId)
                  : undefined
              }
              {...under(key)}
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
export function AvatarTouch({ floats }: { floats: boolean }) {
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
        if (!wasDrag(event)) greet()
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
