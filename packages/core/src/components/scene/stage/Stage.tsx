import { animalViews } from '../avatar/animalView'
import { useFrame, useThree } from '@react-three/fiber'
import { useXR } from '@react-three/xr'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject
} from 'react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { Matrix4, Vector3, type DirectionalLight, type Group, type Mesh, type PerspectiveCamera } from 'three'
import { delta as turnBetween, distance, type Action, type Point } from '@ci-avatar/engine/walk'
import { ConversationStatusState } from '../../../services/conversation/conversationStatus'
import {
  StageState,
  aimed,
  director,
  enterStage,
  fitUnder,
  onStageEvent,
  sensedFloor,
  setStageStatus,
  sight,
  stick
} from '../../../services/stage'
import { detailView, MuseumView } from '../environment/scenes/museumView'
import { playClap } from '../../../services/stage/clap'
import { setEars, setVoicePosition } from '../../../services/tts/audioGraph'
import { animalId } from '../avatar/animalCatalog'
import { AvatarState, nobodyHere } from '../avatar/avatarState'
import { floatsWithoutBody } from '../avatar/orb/orbCatalog'
import { avatarName, type SceneSpec } from '../environment/scenes'
import type { Glide } from '../useCameraFraming'
import { handTurn, hands, hold } from '../xr/link'
import { stageAnchors } from './anchors'
import { farthest, headroom, overFloor, retreat } from './clearance'
import { onGrasp } from './grasp'
import { fitConversation, type Onlooker, type Place } from './onlooker'
import { FootShadow, GoalMark, SelectionMark, StudioFloor } from './StageMarks'
import { AvatarTouch, CastTouch, StageTouch } from './StageTouch'
import type { TouchDrive, TouchRole } from './touchDrive'
import { GuideLens } from './guideLens'
import { uncovered } from './uncovered'
import { useArrowKeys } from './useArrowKeys'

/** The part of OrbitControls that is moved along with the avatar. */
interface ViewControls {
  target: Vector3
  /** How far up and down round the avatar the visitor can take the view, radians from straight above, and how far off. */
  minPolarAngle: number
  maxPolarAngle: number
  minDistance: number
  maxDistance: number
  domElement?: HTMLElement | null
}

/**
 * The visitor's view stays this far above the floor, metres, and looks up at the avatar by no more than twenty degrees.
 * From close by it would else end between their feet, under a skirt as well. The camera's own looks stay below twelve.
 */
const knee = 0.12
const steepest = -Math.sin(Math.PI / 9)

interface StageProps {
  scene: SceneSpec
  /** How big the page wants its avatar, against life. */
  life: number
  inXR: boolean
  portrait: boolean
  guideRoom?: boolean
  /** An ensemble needs the whole scene visible until the visitor directs the avatar. */
  watchingStory?: boolean
  liveCast?: import('../environment/live/performance').Performance
  touch?: TouchDrive
  world: RefObject<Group | null>
  controls: RefObject<ViewControls | null>
  onlooker: Onlooker
  /** Bring the opening view back to the avatar. */
  recenter: (glide?: Glide) => void
  headHeight: () => number
  /** The light that casts the avatar's shadow, and what it falls on. Both go where the avatar goes. */
  light: RefObject<DirectionalLight | null>
  shadow: RefObject<Mesh | null>
  /** The avatar. */
  children: ReactNode
}

/** From here the whole body fits, with room to move, metres. */
const wide = { landscape: 2.9, portrait: 3.2 }
/** How far the camera may back up by itself, metres. */
const longest = 4
/** How much of the upper half of the picture is used at most. What the page lays over it can leave less. */
const clear = { landscape: 0.88, portrait: 0.72 }
/** Seconds between two looks at how much of the picture the page covers, and at what is behind the camera. */
const glances = 0.25
/** How near two palms come before they have met, metres. */
const clapped = 0.14

const sun = [3, 5, 5] as const
const overhead = { x: 0, y: 1, z: 0 }

/**
 * Where the avatar lives in a scene. It runs the director, stands the avatar where the director has it,
 * tells the avatar where the visitor is, and on a flat screen keeps the avatar in the picture.
 *
 * In augmented reality the scene is the visitor's own room. The headset's side fills that stage in, and
 * there is no avatar in it until it has been given a place.
 */
export function Stage({
  scene,
  life,
  inXR,
  portrait,
  guideRoom,
  watchingStory,
  liveCast,
  touch: pad,
  world,
  controls,
  onlooker,
  recenter,
  headHeight,
  light,
  shadow,
  children
}: StageProps) {
  const mover = useRef<Group>(null)
  /** The last size that was held against the ceiling. */
  const fitted = useRef(1)
  const real = useXR((state) => state.mode === 'immersive-ar')
  const phone = useXR((state) => state.session?.interactionMode === 'screen-space')
  const [avatar] = useSimpleStore(AvatarState)
  const { selectedModel } = avatar
  const animal = animalId(selectedModel)
  const profile = animal && animalViews[animal]
  const calm = useMemo(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'), [])
  useArrowKeys()

  // A new scene, a new character and a new kind of visitor each start from the scene's own mark, or in the
  // visitor's room from where the last one was put. This is a layout effect because the avatar measures its
  // head, for the camera, in an ordinary one.
  const { look, stage } = scene
  const [inspection] = useSimpleStore(MuseumView)
  const inspecting = inspection.room === scene.id && inspection.exhibit
  const touch = inXR || inspecting ? undefined : pad
  const following = useRef<TouchRole>(undefined)
  const sharing = useRef<TouchRole>(undefined)
  const centered = useRef(0)
  useLayoutEffect(() => {
    following.current = undefined
    sharing.current = undefined
  }, [watchingStory, touch])
  const closeView = useMemo(() => ({
    eye: new Vector3(), target: new Vector3(), savedEye: new Vector3(), savedTarget: new Vector3(), active: false
  }), [])
  useLayoutEffect(() => {
    const here = real ? director.stage : stage
    enterStage(here, animal)
    onlooker.reset()
    following.current = undefined
    fitted.current = 1
    sight.life = life
    sight.size = life * StageState.get().size
    // An orb has no hands, and would leave these as the last body had them.
    sight.gesturing = false
    sight.grip = undefined
    sight.palm = undefined
    mover.current?.position.set(here.start.x, 0, here.start.z)
    mover.current?.rotation.set(0, here.start.yaw, 0)
    mover.current?.scale.setScalar(sight.size)
    mover.current?.updateWorldMatrix(true, true)
  }, [stage, selectedModel, inXR, real, life, onlooker, animal])

  // While another character is on its way this one is only hidden, and nobody is there to take an order. The new
  // one has the size that was asked for and, in the visitor's own room, the place where the last one stood.
  const now = useRef(real)
  now.current = real
  const hidden = useRef<{ ready: boolean; real: boolean }>(undefined)
  useLayoutEffect(() => {
    if (hidden.current?.ready && hidden.current.real && now.current) setStageStatus({ ready: true })
    return () => {
      hidden.current = { ready: StageState.get().ready, real: now.current }
      setStageStatus({ ready: false })
    }
  }, [])

  /** An orb hangs in the air. It has no hands, and no seat to bend for. */
  const floats = floatsWithoutBody(selectedModel)
  /** Whether a voice comes from somewhere. On a flat screen without a room there is nowhere for it to be. */
  const placed = scene.room || inXR
  const away = wide[portrait ? 'portrait' : 'landscape']
  const picture = useThree((state) => state.gl.domElement)
  const viewport = useThree((state) => state.size)
  /** How far back from there the camera can go. */
  const room = useCallback(
    (from: Place, way: Point) => retreat(world.current, from, { ...way, y: 0 }, longest),
    [world]
  )
  /** In a room that is only finished on the inside: how far there is floor from a place in a direction. */
  const indoors = useMemo(
    () =>
      look.indoors &&
      ((from: Point, way: Point) =>
        Math.min(...stage.floor.bounds.map((outline) => overFloor(outline, from, way)))),
    [look, stage]
  )
  // The workshop walls are splats, invisible to mesh raycasts. Allow a
  // little space outside the walking area for the camera, inside the scan.
  const workshop = useMemo(() => scene.id === 'gaussian-workshop' &&
    ((from: Point, way: Point) => overFloor(stage.floor.bounds[0], from, way) + .45), [scene.id, stage])
  /** On whose order the avatar is going back, and how near to its start the view goes ahead of it. */
  const later = useRef<{ order?: Action; from: number }>(undefined)
  useEffect(
    () =>
      onStageEvent((event) => {
        // Back to where the scene is composed for goes the view as well, and ahead of one who has started something that
        // fills the scene. If the visitor took hold of it meanwhile it stays theirs, and so does one from too far
        // round, unless the way back is what they asked for.
        const asked = director.current?.do === 'home'
        if (!inXR && (asked || !onlooker.taken)) {
          // A picture that is narrower than it is high would have nobody in it so early, and waits until halfway.
          const from = portrait ? distance(director.position, director.stage.start) / 2 : Infinity
          if (event.type === 'return') later.current = { order: director.current, from }
          if (event.type === 'home') recenter(asked || 'or stay')
        }
        if (event.type === 'met' && event.way === 'five' && !floats) playClap(placed ? sight.palm : undefined)
      }),
    [floats, inXR, onlooker, placed, portrait, recenter]
  )
  useEffect(() => {
    const surface = controls.current?.domElement
    if (!inXR && surface) return onGrasp(surface, () => onlooker.grasp())
  }, [controls, inXR, onlooker])

  const order = useRef<Action | 'steer'>(undefined)
  const heading = useRef(Math.PI)
  const lens = useMemo(() => new GuideLens(), [])
  useLayoutEffect(() => () => lens.clear(), [lens, guideRoom, scene.id, animal, inXR, watchingStory, liveCast])
  const scratch = useRef({
    stage: new Matrix4(),
    eye: new Vector3(),
    hand: new Vector3(),
    ahead: new Vector3(),
    up: new Vector3(),
    shown: new Vector3(),
    other: new Vector3(),
    middle: new Vector3(),
    pair: false,
    retryAt: 0,
    back: new Vector3(),
    free: { top: 1, right: 1, guideY: undefined } as ReturnType<typeof uncovered>,
    far: farthest,
    over: farthest,
    glanced: 0
  }).current

  // Re-read the dock before rendering the first frame after rotation or a change of shot.
  useLayoutEffect(() => {
    if (guideRoom || animal) scratch.glanced = Infinity
  }, [guideRoom, animal, viewport, scene.id, scratch])
  const listeningTurn = useRef(0)
  // Before the camera controls and the avatar's own layers, which all start from where this puts them.
  useFrame(({ camera }, dt) => {
    const group = world.current
    const body = mover.current
    if (!group || !body) return

    // The visitor, in the scene's own metres.
    group.updateWorldMatrix(true, false)
    if (!inXR) camera.updateWorldMatrix(true, false)
    const { eye, ahead, up } = scratch
    const inStage = scratch.stage.copy(group.matrixWorld).invert()
    eye.setFromMatrixPosition(camera.matrixWorld)
    ahead.set(0, 0, -1).transformDirection(camera.matrixWorld)
    if (placed) setEars(eye, ahead, up.set(0, 1, 0).transformDirection(camera.matrixWorld))
    eye.applyMatrix4(inStage)
    ahead.transformDirection(inStage)
    Object.assign(sight.visitor, { x: eye.x, y: eye.y, z: eye.z })
    // Looking straight down has no heading, and keeps the last one.
    if (Math.hypot(ahead.x, ahead.z) > 0.1) heading.current = Math.atan2(ahead.x, ahead.z)
    const manual = touch?.manual
    if (manual) manual.look = heading.current

    // The avatar. It has no place in a real room until it is given one, and stands still while the headset
    // has lost its own.
    const here = !nobodyHere(avatar) && (!real || StageState.get().ready)
    director.solid = inXR
    if (here && hold.moves()) {
      const { palm } = sight
      const met = (hand: Vector3) =>
        palm && scratch.hand.copy(hand).applyMatrix4(inStage).distanceTo(palm) < clapped
      const steering = manual && !touch?.role && (manual.right || manual.forward) ? manual : stick
      director.steer(steering.right, steering.forward, dt)
      director.tick(dt, {
        viewer: { x: eye.x, z: eye.z },
        look: heading.current,
        // Half as wide as the picture: a phone shows far less to a side than a headset does.
        view: inXR ? Math.atan(1 / camera.projectionMatrix.elements[0]) : undefined,
        phone,
        area: sensedFloor(),
        aim: aimed(),
        talking: ConversationStatusState.get().status === 'speaking',
        gesturing: sight.gesturing,
        hands: hands.length > 0,
        met: hands.some(met)
      })
      handTurn.tick(dt)
    }
    const { position, yaw, walker, current } = director
    const { start } = director.stage
    const { current: due } = later
    if (due && (due.order !== current || distance(position, start) <= due.from)) {
      later.current = undefined
      if (due.order === current && !onlooker.taken) recenter('ahead')
    }
    const less = calm?.matches
    // It grows no further than the ceiling lets it. That of the visitor's own room is not known.
    const asked = StageState.get().size
    if (asked > 1 && asked !== fitted.current && !real) {
      const { feet, now } = stageAnchors(group)
      fitted.current = fitUnder(headroom(group, feet, (headHeight() - now.y) / now.size))
    }
    const size = life * StageState.get().size
    const growing = Math.abs(size - sight.size) > 1e-3
    sight.life = life
    sight.size = growing && !less ? sight.size + (size - sight.size) * Math.min(1, dt * 5) : size
    body.visible = here && (inXR || !inspecting)
    const ground = real ? 0 : scene.floorHeight?.(position.x, position.z) ?? 0
    sight.ground = ground
    body.position.set(position.x, ground, position.z)
    // Ease towards the person who took the floor. Never change the actual
    // path heading, a seated pose, or a reach. A signal is directed at its recipient.
    const focus = touch?.focus
    const partner = focus ?? (liveCast?.visitorSpeaking ? liveCast.visitorAt : undefined) ?? (liveCast?.guestSpeaking
      ? liveCast.guestAt
      : liveCast?.speaking === 1 && !liveCast.addressing ? liveCast.listeningTo : undefined)
    const freeToTurn =
      !director.busy && !director.steering && director.posture === 'stand' && (!!focus || !sight.gesturing)
    const turn = partner && freeToTurn
      ? turnBetween(yaw, Math.atan2(partner.x-position.x, partner.z-position.z)) : 0
    const limit = focus ? 2.2 : liveCast?.guestSpeaking ? 1.66 : .86
    listeningTurn.current += (Math.max(-limit,Math.min(limit,turn))-listeningTurn.current) * (1-Math.exp(-6*dt))
    body.rotation.y = yaw + (freeToTurn ? listeningTurn.current : 0)
    body.scale.setScalar(sight.size)
    setStageStatus({
      animal,
      ready: here,
      text: director.status,
      busy: director.busy || director.steering,
      gesturing: sight.gesturing,
      seated: director.posture !== 'stand',
      following: walker.mode === 'Follow',
      paused: !!director.paused,
      placements: director.placements,
      carrying: director.carrying,
      using: director.using,
      away: distance(position, start) > 0.3 || Math.abs(turnBetween(yaw, start.yaw)) > 0.6
    })

    const { now } = stageAnchors(group)
    const head = headHeight()
    if (placed) setVoicePosition([now.x, head, now.z], 0.05)
    if (light.current) {
      light.current.position.set(now.x + sun[0], sun[1], now.z + sun[2])
      light.current.target.position.set(now.x, 0, now.z)
      light.current.target.updateMatrixWorld()
    }
    if (shadow.current) shadow.current.position.set(now.x, shadow.current.position.y, now.z)

    // The camera.
    const view = controls.current
    if (inXR || !view) return
    // It goes by the size the avatar is changing to. What a small one shows has kept its size, so that one is
    // seen from as far away as any other.
    const scale = Math.max(1, size)
    const { fov = 50, aspect = 1 } = camera as PerspectiveCamera
    // Never redirect the headset camera. Save the visitor's orbit for the return from a case.
    const slot = liveCast?.exhibit
    const display = slot !== undefined && group.getObjectByName('improvement-' + slot)?.userData.examine?.(aspect, fov)
    const detail = (!manual && !director.steering && liveCast?.exchange?.view?.(aspect, fov)) || display || (inspecting && detailView(scene, inspecting, aspect, fov))
      || (!manual && !director.steering && liveCast?.visitorView?.(aspect, fov))
    if (detail) {
      lens.clear()
      if (!closeView.active) {
        closeView.savedEye.copy(camera.position)
        closeView.savedTarget.copy(view.target)
        closeView.active = true
      }
      closeView.eye.fromArray(detail.eye).applyMatrix4(group.matrixWorld)
      closeView.target.fromArray(detail.target).applyMatrix4(group.matrixWorld)
      const blend = less ? 1 : 1 - Math.exp(-dt * 9)
      camera.position.lerp(closeView.eye, blend)
      view.target.lerp(closeView.target, blend)
      view.maxDistance = farthest
      if (display) view.minDistance = 0.2
      view.minPolarAngle = 0
      view.maxPolarAngle = Math.PI
      return
    }
    if (closeView.active) {
      camera.position.copy(closeView.savedEye)
      view.target.copy(closeView.savedTarget)
      closeView.active = false
    }
    const half = Math.tan((fov * Math.PI) / 360)
    const glance = (scratch.glanced += dt) > glances
    if (glance) {
      scratch.glanced = 0
      scratch.free = uncovered(picture, guideRoom, !!animal)
    }
    if (guideRoom || (animal && !watchingStory && !liveCast)) {
      const height = profile ? profile.touch[1] * sight.size : 0
      const focusY = profile ? now.y + height * 0.45 : head
      const focus = scratch.shown.set(now.x, focusY, now.z)
      const span = scratch.free.guideSpan
      // Project the standing height at the front paws. A close camera and
      // the portrait transcript can otherwise cut off both ears and feet.
      const depth = profile && span ? camera.position.distanceTo(focus) - profile.touch[2] * 0.29 * sight.size : 0
      const fit = span && depth > 0 ? height / (2 * half * depth * span * 0.92) : 1
      lens.frame(camera as PerspectiveCamera, focus, scratch.free.guideY, dt, !!less, onlooker.taken || !!manual, fit)
    }
    const { showing, posture } = director
    const doing = manual ? undefined : director.steering ? 'steer' : current
    const role = manual && touch?.role
    const actor = role && touch?.position(role)
    const base = actor ? scene.floorHeight?.(actor.x, actor.z) ?? 0 : ground
    const person = actor ? scratch.shown.set(actor.x, base, actor.z).applyMatrix4(group.matrixWorld) : now
    const peer = manual && touch?.peer
    const separation = peer ? distance(actor || position, peer) : Infinity
    const other = peer && separation <= 2
      ? scratch.other.set(peer.x, base, peer.z).applyMatrix4(group.matrixWorld)
      : undefined
    const shared = (other || look.landmark) && touch?.peerRole
    const middle = other && scratch.middle.copy(other).lerp(person, 0.5)
    // Tilt down once when taking the controls. From then on the visitor can
    // orbit and pinch freely, with the view travelling alongside this actor.
    const height = base + Math.min(look.touchEyeHeight ?? 2.55, 2.4 * life)
    const floor = (manual && workshop) || indoors
    const recentering = !!manual && (
      centered.current !== (touch?.recenter ?? 0) || sharing.current !== shared || separation < scratch.retryAt
    )
    if (!watchingStory && (following.current !== role || recentering) && (!role || actor)) {
      const changingActor = !!following.current || !!role
      following.current = role
      sharing.current = shared
      centered.current = touch?.recenter ?? 0
      if (manual || changingActor) {
        const orbit = scratch.back.subVectors(camera.position, view.target).setY(0).normalize()
        if (!orbit.lengthSq()) orbit.set(0, 0, 1)
        const pair = other && middle && fitConversation(person, other, orbit, half * aspect, life, (way, wanted) => {
          const from = { x: middle.x, y: height, z: middle.z }
          return Math.min(
            floor ? floor(middle, way) : Infinity,
            retreat(world.current, from, { ...way, y: 0 }, wanted)
          )
        })
        scratch.pair = !!pair
        // A listener may still be approaching through a doorway. Try again
        // only after they have come a substantial step closer.
        scratch.retryAt = other && !pair ? separation - 0.4 : shared !== undefined && !other ? 2 : 0
        const subject = pair ? scratch.middle : person
        let way = pair?.way ?? orbit
        const from = { x: subject.x, y: height, z: subject.z }
        const wanted = 3.65 * Math.max(.9, life)
        const space = (dir: Point) => Math.min(wanted, floor ? floor(from, dir) : Infinity, room(from, dir))
        let back = pair?.back ?? Math.max(.35, space(way))
        // A listener may still be on the approach when we arrive at a wall.
        // Keep enough distance to frame the lead until they catch up.
        if (!pair && manual && (look.landmark || workshop) && back < 2.5 * life) {
          for (const sign of [1, -1]) {
            const side = { x: sign * orbit.z, z: -sign * orbit.x }
            const free = space(side)
            if (free > back) [way, back] = [side, free]
            if (back >= wanted) break
          }
        }
        onlooker.reset(base)
        onlooker.goTo(
          [subject.x + way.x * back, height, subject.z + way.z * back],
          [subject.x, base + .76 * life, subject.z], subject
        )
      }
    }
    const subject = scratch.pair && middle ? middle : person
    onlooker.update(
      dt,
      actor || (scratch.pair && middle) ? {
        x: subject.x, z: subject.z, ground: base, head: base + 1.62 * life,
        size: life, active: !!manual?.moving
      } : {
        x: now.x,
        z: now.z,
        head,
        ground,
        size: sight.size,
        active:
          director.moving || director.steering || growing || posture === 'sitting' || posture === 'rising',
        busy: director.busy || sight.gesturing,
        same: order.current === doing,
        floats,
        shows: showing && {
          ...scratch.shown.fromArray(showing).applyMatrix4(group.matrixWorld),
          size: director.stage.things.find(({ at }) => at === showing)?.size
        }
      },
      camera.position,
      view.target,
      {
        track: !!manual,
        eyeHeight: look.touchEyeHeight,
        pairHeight: scratch.pair && middle ? height : undefined,
        half,
        wide: half * aspect,
        landmark: real || watchingStory || manual ? undefined : look.landmark,
        top: Math.min(clear[portrait ? 'portrait' : 'landscape'], scratch.free.top),
        right: scratch.free.right,
        near: (profile?.follow ?? away) * scale,
        far: watchingStory ? farthest + 2 : Math.max(other ? 7 : 4.2, away * 1.45) * scale,
        floor: floor || undefined,
        over: scratch.over,
        jump: less
      }
    )
    // Two fingers push the whole view down, and with it what it looks at.
    view.target.y = Math.max(knee, view.target.y)
    const back = scratch.back.subVectors(camera.position, view.target)
    const off = back.length()
    view.maxPolarAngle = Math.acos(Math.min(0, Math.max(steepest, (knee - view.target.y) / off)))
    // Nor does it go through the ceiling. One who is that high already, since the avatar walked under something, is not
    // pulled down.
    if (glance) scratch.over = retreat(world.current, view.target, overhead, farthest)
    view.minPolarAngle = Math.acos(Math.min(1, Math.max(scratch.over, back.y) / off))
    // The visitor can go back as far as the wall behind them. One who is farther off already, since they turned the
    // view or the avatar came closer, is not pulled in.
    if (glance) scratch.far = off + retreat(world.current, camera.position, back, farthest - off)
    view.maxDistance = Math.max(scratch.far, off)
    view.minDistance = animal ? 0.45 : look.closest ?? 1
    // Where the view has to stay over the floor and under the ceiling, that decides.
    const { held } = onlooker
    if (held) {
      view.minDistance = Math.min(view.minDistance, held.near)
      view.maxDistance = Math.min(farthest, held.far)
    }
    if (order.current !== doing) {
      // Where they had turned the view before counts no more.
      if (!order.current) onlooker.taken = false
      order.current = doing
      if (doing) onlooker.heed(doing, camera.position, view.target, room, director.last)
    }
  }, -2)

  return (
    <>
      {!real && <StageTouch stage={stage} floorHeight={scene.floorHeight} inXR={inXR} headHeight={headHeight} touch={touch} />}
      <GoalMark touch={touch} floorHeight={scene.floorHeight} />
      {touch && <>
        <SelectionMark touch={touch} floorHeight={scene.floorHeight} />
        {([1, 2, 3] as const).map(role => (
          <CastTouch key={role} role={role} touch={touch} life={life} floorHeight={scene.floorHeight} />
        ))}
      </>}
      {!scene.room && !real && <StudioFloor always={inXR} />}
      <group ref={mover} name={avatarName}>
        {profile ? (
          <group scale={profile.shadow}><FootShadow faint={real} /></group>
        ) : (scene.softShadow || real) && <FootShadow faint={real} deep={!real && scene.softShadow === 'deep'} />}
        {/* A headset's rays are cast every frame, and a skinned body is far too much to cast them at. */}
        <group pointerEvents={inXR ? 'none' : undefined}>{children}</group>
        <AvatarTouch floats={floats} touch={touch} />
      </group>
    </>
  )
}
