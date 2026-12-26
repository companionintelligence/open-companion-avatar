import { entryPlants } from '../live/entryPlants'
import type { Point, Vec3 } from '@ci-avatar/engine/walk'
import { worldPlans } from '../scenes/worlds'
import { destinations } from './destinations'
import { fieldLight } from './fieldLight'
import { storyAt, type StoryFrame } from './stories'
import { storyProps } from './props'
import { stormOrchard } from './stormOrchard'
import { starFerry } from './starFerry'
import { harbourSignal } from './harbourSignal'
import { paperCrane } from './paperCrane'
import { iceShield } from './iceShield'
import type { WorldAssets } from './worldAssets'
import { Kit } from './kit'
import { landscape } from './landscape'
import { auroraPost } from './auroraPost'
import { tidewatch } from './tidewatch'
import { cinderGate } from './cinderGate'
import { DIORAMAS, type DioramaId } from '../environmentTypes'
import type { SceneConfig } from '../../sceneTypes'

// Each set returns the moving object that the actors follow with their eyes.
function scenery(kit: Kit, id: DioramaId) {
  if (id === 'storm-orchard') return stormOrchard(kit)
  if (id === 'star-ferry') return starFerry(kit)
  if (id === 'cinder-gate') {
    cinderGate(kit)
    return paperCrane(kit)
  }
  if (id === 'tidewatch') {
    const skiff = tidewatch(kit)
    harbourSignal(kit)
    return skiff
  }
  auroraPost(kit)
  return iceShield(kit)
}

/** One clock drives the scenery, its lighting and the main effect. An explicit
 * replay rewinds only the stage. A late first frame should never skip the reveal. */
export function stageClock(id: DioramaId) {
  let elapsed = 0
  let lastReplay: number | undefined
  return (delta: number, playback?: SceneConfig['diorama'], captureTime?: number) => {
    const replay = playback?.replay ?? 0
    if (captureTime !== undefined) elapsed = captureTime
    else if (lastReplay !== replay) elapsed = playback?.paused ? DIORAMAS[id].still : 0
    else if (!playback?.paused) elapsed += Math.min(delta, playback?.audio ? .6 : .1)
    lastReplay = replay
    return elapsed
  }
}

export type Exploration = {
  visitor: Point
  at: Vec3
  installed: boolean
  using: readonly string[]
}

export function buildStage(id: DioramaId, assets?: WorldAssets) {
  const kit = new Kit(assets)
  kit.root.name = id
  landscape(kit, id)
  const focus = scenery(kit, id)
  const poseProps = storyProps(kit, id)
  destinations(kit,id)
  const light = fieldLight(kit, id)
  const { residents } = worldPlans[id]
  let switched: number | undefined
  entryPlants(kit, id)
  kit.finish()
  let last: number | undefined
  let frame: StoryFrame
  return {
    root: kit.root,
    focus,
    poseProps,
    clock: stageClock(id),
    update(seconds: number, manual?: Exploration) {
      if (!manual && !frame?.exploring && last === seconds) return frame
      frame = storyAt(id, seconds)
      light(seconds, !!manual?.using.includes('searchlight'))
      if (!manual?.using.includes('receiver')) switched = undefined
      else switched ??= seconds
      if (manual) {
        // Once the visitor takes charge, no scripted handoff can overwrite the real placement.
        frame.exploring = true
        frame.speaking = 100
        frame.firstGrip = frame.secondGrip = 0
        frame.effect = switched === undefined ? 0 : Math.min(10, seconds - switched)
        frame.prop = [...manual.at]
        frame.owner = manual.installed ? 'socket' : 'stand'
        for (const [i,p] of [frame.a,frame.b].entries()) {
          const [x,z] = residents[i]
          p.x = x
          p.z = z
          p.weight = p.distance = 0
          p.yaw = Math.atan2(manual.visitor.x-x, manual.visitor.z-z)
        }
        frame.t = seconds
      }
      poseProps(frame)
      for (const tick of kit.ticks) tick(seconds, frame.effect)
      last = seconds
      return frame
    },
    dispose: () => kit.dispose()
  }
}
