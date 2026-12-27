import { worldAssets, worldFiles, type WorldAssets } from './worldAssets'
import { useGLTF, useTexture } from '@react-three/drei'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { useFrame, useThree } from '@react-three/fiber'
import { useXR } from '@react-three/xr'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FogExp2, Matrix4, type Group } from 'three'
import { castVoices } from './voices'
import { addressVisitor, advanceExchange, exchangeAt } from './director'
import { director, sight } from '../../../../services/stage'
import { stories } from './stories'
import { stageSound } from './foley'
import { ConversationStatusState } from '../../../../services/conversation/conversationStatus'
import { isCaptureMode } from '../../../../services/capture/captureMode'
import type { SceneConfig } from '../../sceneTypes'
import { DIORAMAS, type DioramaId } from '../environmentTypes'
import { companionWalk, routineWalk, routineStation, routineGesture, waitingFor } from '../live/performance'
import { residentFloor, residentWalk } from '../live/manualWalk'
import { worldPlans } from '../scenes/worlds'
import { sceneFor } from '../scenes'
import { buildStage } from './stage'
import { AvatarBoundary } from '../../avatar/AvatarBoundary'
import { AvatarState } from '../../avatar/avatarState'
import { castFiles, makeActor, type Asset } from './cast'
import type { StoryFrame } from './stories'

type Props = { id: DioramaId; playback?: SceneConfig['diorama'] }

export default function Diorama(props: Props) {
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  const files = useMemo(() => castFiles(props.id, selectedModel), [props.id, selectedModel])
  const [failed, setFailed] = useState<string>()
  const ar = useXR(state => state.mode === 'immersive-ar')
  if (ar) return null
  const source = files.join('|')
  // Keep the island, captions and primary chat avatar available if an
  // optional cast file fails to download.
  if (source === failed) return <Performance {...props} />
  return (
    <AvatarBoundary key={source} source={source} onFail={setFailed}>
      <WithCast {...props} files={files} />
    </AvatarBoundary>
  )
}

function WithCast({ files, ...props }: Props & { files: string[] }) {
  const filesForWorld = useMemo(() => worldFiles(props.id), [props.id])
  const loaded = useGLTF([...files, ...filesForWorld.models])
  const maps = useTexture(filesForWorld.maps)
  const assets = useMemo(() => loaded.slice(0, files.length), [loaded, files.length])
  const world = useMemo(() => worldAssets(props.id, maps, loaded.slice(files.length)),
    [loaded, maps, props.id, files.length])
  return <Performance {...props} assets={assets} world={world} />
}

function Performance({ id, playback, assets = [], world }: Props & { assets?: Asset[]; world?: WorldAssets }) {
  const [first, second] = assets
  const scene = useThree(state => state.scene)
  useLayoutEffect(() => {
    const original = scene.fog
    const haze = {
      'cinder-gate': new FogExp2('#283956', .061),
      'aurora-post': new FogExp2('#264361', .031),
      tidewatch: new FogExp2('#243452', .023),
      'storm-orchard': new FogExp2('#535f74', .036),
      'star-ferry': null
    }
    scene.fog = haze[id]
    return () => { scene.fog = original }
  }, [id, scene])
  const group = useRef<Group>(null)
  const actors = useRef<ReturnType<typeof makeActor>[]>([])
  const previous = useRef<StoryFrame | undefined>(undefined)
  const live = playback?.liveCast
  const cast = live ?? playback?.touchCast
  const residents = useMemo(() => {
    if (!playback?.touchCast || !playback.exploring || live) return
    const floor = residentFloor(sceneFor(id).stage.floor, worldPlans[id].residents)
    return [residentWalk(floor), residentWalk(floor)]
  }, [id, live, playback?.touchCast, playback?.exploring])
  useLayoutEffect(() => {
    if (!cast) return
    return () => {
      cast.firstAt = undefined
      cast.listeningTo = undefined
    }
  }, [cast, id])
  const errand = useMemo(routineWalk, [])
  const inspect = useMemo(routineGesture, [])
  const company = useMemo(() => {
    if (!live) return
    const { floor, start } = sceneFor(id).stage
    return [companionWalk(floor, start, -1), companionWalk(floor, start, 1)]
  }, [live, id])
  const current = useRef<ReturnType<typeof buildStage> | null>(null)
  const sound = useRef<ReturnType<typeof stageSound> | null>(null)
  useLayoutEffect(() => {
    const container = group.current!
    const stage = buildStage(id, world)
    container.add(stage.root)
    current.current = stage
    return () => {
      current.current = null
      container.remove(stage.root)
      stage.dispose()
    }
  }, [id, world])

  useLayoutEffect(() => {
    if (!first) return
    const container = group.current!
    actors.current = [
      makeActor(container, first, assets.slice(2), 0, id),
      makeActor(container, second, assets.slice(2), 1, id)
    ]
    previous.current = undefined
    return () => {
      actors.current.forEach(actor => actor.dispose())
      actors.current = []
    }
  }, [first, second, assets, id])

  const speech = useRef<ReturnType<typeof castVoices> | null>(null)
  const interruption = useRef({ serial: -1, elapsed: 0, completed: false })
  const epilogue = useRef(false)
  const guide = useRef<{ note?: NonNullable<SceneConfig['diorama']>['field']; elapsed: number }>({ elapsed: 0 })
  const context = playback?.audio
  useLayoutEffect(() => {
    if (!context) return
    const player = stageSound(id, context)
    sound.current = player
    const voices = castVoices(id, context)
    speech.current = voices
    return () => {
      speech.current = null
      voices.dispose()
      sound.current = null
      player.dispose()
    }
  }, [id, context])

  // During a heavy render the Web Audio clock keeps running. Follow that
  // clock while audible, otherwise a slow GPU repeats fragments of speech.
  const audioTime = useRef<number | undefined>(undefined)
  const view = useMemo(() => new Matrix4(), [])
  useFrame(({ camera }, dt) => {
    const audible = context?.state === 'running'
    const now = audible ? context.currentTime : undefined
    const delta = now !== undefined && audioTime.current !== undefined
      ? Math.max(0, now - audioTime.current) : dt
    audioTime.current = now
    const stage = current.current
    if (!stage || document.hidden) return
    const exploring = playback?.exploring
    const exchange = !exploring && playback?.exchange?.id === id ? playback.exchange : undefined
    const busy = ConversationStatusState.get().status !== 'idle'
    const paused = !!playback?.paused || !!playback?.waiting
    const seconds = playback?.waiting ? 0 : stage.clock(exchange ? 0 : delta, playback, isCaptureMode() ? DIORAMAS[id].still : undefined)
    const grip = exploring && director.carrying === 'parcel' && sight.grip
    let frame = stage.update(seconds, exploring ? {
      visitor: director.position,
      installed: !grip && director.placements.get('parcel') === 'receiver',
      at: grip ? [grip.x, grip.y - .033, grip.z] : (director.item('parcel')?.at ?? stories[id].start),
      using: director.using
    } : undefined)
    const clock = interruption.current
    if (exchange && clock.serial !== exchange.serial) {
      clock.serial = exchange.serial
      clock.elapsed = 0
      clock.completed = false
    }
    const replying = exchange && exchange.parts.length > 0
    if (replying && !paused && !busy && (!audible || speech.current?.prepare(exchange.parts))) {
      clock.elapsed = advanceExchange(exchange, clock.elapsed, Math.min(.6, delta))
    }
    const aside = exchange && exchangeAt(exchange, clock.elapsed)
    if (exchange && aside) {
      frame = addressVisitor(frame, aside, clock.elapsed, exchange)
      stage.poseProps(frame)
    } else if (exchange && replying && !clock.completed) {
      clock.completed = true
      playback?.onComplete?.(exchange.serial)
    }
    if (group.current) view.multiplyMatrices(camera.matrixWorldInverse, group.current.matrixWorld)
    const note = exploring ? playback?.field : undefined
    if (guide.current.note !== note) guide.current = { note, elapsed: 0 }
    if (note) {
      frame.speaker = note.who
      frame.speaking = guide.current.elapsed
      if (!paused && !busy && (!audible || speech.current?.prepare([note]))) {
        guide.current.elapsed += delta
      }
    }
    const silent = paused || busy || (exploring ? !note : !!exchange && !aside)
    const articulation = speech.current?.sync(frame, silent, note ?? aside?.part, view)
    if (speech.current?.failed) playback?.onVoiceFailure?.()
    if (previous.current !== frame) {
      if (live && exploring && company) {
        const { floorHeight, stage: floorStage } = sceneFor(id)
        const stop = routineStation(live, 1, director.position)
        const task = errand(stop, live.listeningTo, delta)
        const a = company[0]?.(director.position, delta, previous.current?.b, undefined, live.manual?.[3],
          undefined, live.approach, waitingFor(live, 3, director.position), live.visitorAt) ?? frame.a
        const b = company[1]?.(director.position, delta, a, live.station, live.manual?.[1] ?? task,
          undefined, live.approach, waitingFor(live, 1, director.position), live.visitorAt) ?? frame.b
        const gesture = inspect(floorStage.things, stop, b, live.routine?.stand)
        live.reportPosition?.(b)
        frame = { ...frame, t: performance.now()/1000, a, b, speaker: live.speaking ?? 0, speaking: live.speaking === undefined ? 100 : (performance.now()-live.since)/1000 }
        const fixture = director.showing ?? (live.visitorAt
          ? [live.visitorAt.x, 1.54, live.visitorAt.z] as const
          : undefined) ?? (frame.effect > 0 && frame.effect < 6 ? frame.prop : undefined)
        const visitor = live.addressing && !fixture ? group.current?.worldToLocal(camera.position.clone()) : undefined
        const voice = live.visitorSpeaking ? undefined : live.voice?.()
        actors.current.forEach((actor,i) => {
          const mark = i ? b : a
          actor.pose({ ...frame, visitor, fixture: fixture ?? (i ? gesture?.at : undefined), live: live.speaking !== undefined, ground: floorHeight?.(mark.x,mark.z) }, undefined, voice, live.signals?.[i ? 1 : 3] ?? (i ? gesture : undefined))
        })
      } else if (residents && cast) {
        // Start both actors on their last visible marks when taking over mid-scene.
        const from = cast.manual && !previous.current?.exploring ? previous.current : undefined
        const visit = cast.demonstration
        const a = residents[0](frame.a, dt, cast.manual?.[3], director.position, [cast.listeningTo], from?.a,
          visit?.listener === 3 ? visit.stand : undefined)
        const b = residents[1](frame.b, dt, cast.manual?.[1], director.position, [a], from?.b,
          visit?.listener === 1 ? visit.stand : undefined)
        const { floorHeight } = sceneFor(id)
        frame = { ...frame, a, b }
        actors.current.forEach((actor, i) => {
          const mark = i ? b : a
          actor.pose({ ...frame, ground: floorHeight?.(mark.x, mark.z) }, stage.focus.position, articulation, cast.signals?.[i ? 1 : 3])
        })
      } else {
        for (const actor of actors.current) actor.pose(frame, stage.focus.position, articulation)
      }
      const last = previous.current?.line
      if (!exploring && (!last || last.index !== frame.line.index || last.id !== id ||
          last.turn !== frame.line.turn || last.reply !== frame.line.reply)) playback?.onLine?.(frame.line)
      previous.current = frame
    }
    if (cast && actors.current.length) {
      cast.firstAt = frame.a
      cast.listeningTo = frame.b
    }
    // Once per joined performance the two characters get an unscripted
    // exchange before the return to their marks. A visitor can interrupt it.
    if (exploring) {
      epilogue.current = false
      const effect = frame.effect
      sound.current?.sync(stories[id].install + effect, paused || !effect || effect >= 10, busy)
      return
    }
    if (frame.t < 20) epilogue.current = false
    if (frame.t >= 21.32 && !epilogue.current && !paused && !busy && !isCaptureMode()) {
      epilogue.current = true
      if (!exchange) playback?.onEpilogue?.()
    }
    sound.current?.sync(seconds, paused || !!exchange, busy || !!speech.current?.playing)
  })
  return <group ref={group} />
}
