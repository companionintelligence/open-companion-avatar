import { Group, Mesh, SkinnedMesh, Texture, type Material, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { makeActor, type Asset } from '../../core/src/components/scene/environment/dioramas/cast'
import { makeExchangeKit } from '../../core/src/components/scene/environment/live/exchangeKit'
import { gates, workMotion } from '../../core/src/components/scene/environment/live/exchangeMotion'
import { exchangeStories } from '../../core/src/components/scene/environment/live/exchangeStories'
import { loadContactGestures, type ContactCue } from '../../core/src/components/scene/environment/live/contactRig'

/** Asset names also select the biped clip bank. Preserve the case of the filenames. */
const models = {
  rose: 'Female_Adult_09.plum-02.glb',
  liv: 'Female_Party_02.low.glb',
  felix: 'Male_Adult_04.hd.glb',
  nadia: 'Business_Female_04.low.glb',
  nell: 'Female_Adult_11.low.glb',
  hugo: 'Gardener_Male_01.low.glb'
} as const

export type ActorName = keyof typeof models
type Point = { x: number; y: number; z: number }
export type HarbourMark = Point & { yaw: number }
export type ActorPose = HarbourMark & {
  /** Total distance walked in metres. Used to lock the stride to the floor. */
  distance: number
  /** Blend between the standing and walking clips, from 0 to 1. */
  walking?: number
  speaking?: boolean
  attention?: Point
}

export const HANDOFF_SECONDS = gates[3]!
export type HandoffStatus = {
  ready: boolean
  phase: 'open' | 'lift' | 'pass' | 'pair' | 'place' | 'close'
  holder: string
  door: number
}
export interface HarbourBench {
  readonly root: Group
  marks(seconds: number): [ActorPose, ActorPose]
  pose(giver: ActorName, receiver: ActorName, seconds: number, speaker?: ActorName): HandoffStatus
  reset(): void
  dispose(): void
}
export interface HarbourCast {
  load(name: ActorName): Promise<Group>
  root(name: ActorName): Group | undefined
  pose(name: ActorName, pose: ActorPose, seconds: number): boolean
  bench(prop: 'reel' | 'tin', location: HarbourMark): HarbourBench
  dispose(): void
}

type Actor = ReturnType<typeof makeActor>
type Resident = { actor: Actor; started?: number }
type Coordinates = [number, number, number]

// makeActor owns its cloned skeleton and mixer. The loader below owns the
// original buffers, materials, textures and skin, shared by those clones.
function release(asset: Asset) {
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  asset.scene.traverse((node) => {
    if (!(node instanceof Mesh)) return
    node.geometry.dispose()
    if (node instanceof SkinnedMesh) node.skeleton.dispose()
    for (const material of [node.material].flat()) materials.add(material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value)
    material.dispose()
  }
  for (const texture of textures) {
    texture.dispose()
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close()
  }
}

function setPose(resident: Resident, pose: ActorPose, t: number, contact?: ContactCue) {
  const { x, y, z, yaw, distance, attention, speaking } = pose
  const a = { x, z, yaw, distance, weight: Math.max(0, Math.min(1, pose.walking ?? 0)) }
  const b = { ...a, x: attention?.x ?? x + Math.sin(yaw), z: attention?.z ?? z + Math.cos(yaw) }
  const target: Coordinates = [b.x, attention?.y ?? y + 1.5, b.z]
  if (!speaking) resident.started = undefined
  else if (resident.started === undefined || t < resident.started) resident.started = t
  resident.actor.pose({
    a,
    b,
    t,
    ground: y,
    speaker: speaking ? 0 : 1,
    speaking: resident.started === undefined ? 100 : t - resident.started,
    exploring: true,
    live: !!speaking,
    fixture: target,
    prop: target,
    line: {},
    effect: 0,
    attention: 0,
    firstGrip: 0,
    secondGrip: 0,
    asideTime: 0,
    contact
  })
}

/**
 * One renderable cast per host scene. The host owns the clock, camera, motion
 * paths and renderer. All inputs use metres and radians in the parent's frame,
 * with zero yaw facing +Z. Calling dispose() only removes this cast's objects.
 */
export function createHarbourCast(parent: Object3D, assetBase: string): HarbourCast {
  const stage = new Group()
  stage.name = 'OpenCompanion cast'
  parent.add(stage)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const sources = new Map<string, Promise<Asset>>()
  const pending = new Map<ActorName, Promise<Group>>()
  const residents = new Map<ActorName, Resident>()
  const benches = new Set<HarbourBench>()
  let disposed = false
  const base = assetBase && !assetBase.endsWith('/') ? assetBase + '/' : assetBase
  const fingers = base + 'handcraft-grips.glb'
  function asset(file: string): Promise<Asset> {
    let p = sources.get(file)
    if (!p) {
      p = loader.loadAsync(base + file).catch((error) => {
        sources.delete(file)
        throw error
      })
      sources.set(file, p)
    }
    return p
  }
  async function create(name: ActorName) {
    if (disposed) throw new Error('Cast has been disposed')
    const model = models[name]
    const [avatar, moves] = await Promise.all([
      asset(model),
      asset(model.includes('Female') ? 'rocketbox-anims-female.glb' : 'rocketbox-anims-male.glb'),
      loadContactGestures(fingers)
    ])
    if (disposed) throw new Error('Cast was disposed during load')
    // Only the selected clip bank needs to be requested by this host.
    const actor = makeActor(stage, avatar, [moves, moves], 0, { model, scale: 1 }, fingers)
    actor.actor.name = 'OpenCompanion · ' + name
    actor.actor.userData.resident = name
    residents.set(name, { actor })
    return actor.actor
  }
  function load(name: ActorName) {
    let promise = pending.get(name)
    if (!promise) {
      promise = create(name).catch((error) => {
        pending.delete(name)
        throw error
      })
      pending.set(name, promise)
    }
    return promise
  }
  function bench(prop: 'reel' | 'tin', site: HarbourMark): HarbourBench {
    if (disposed) throw new Error('Cast has been disposed')
    const story = exchangeStories[prop === 'tin' ? 'kitchen' : 'record-shop']
    const kit = makeExchangeKit(story)
    const { x, y, z, yaw } = site
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    kit.root.position.set(x, y, z)
    kit.root.rotation.y = yaw
    stage.add(kit.root)
    const sample = (seconds: number) => workMotion(story, Math.max(0, Math.min(seconds, HANDOFF_SECONDS)))
    // Actor marks, gaze and hand targets must rotate about the same hinge frame
    // as the item. The work surface's location need not be at the world origin.
    const point = ([u, v, w]: Readonly<Coordinates>): Coordinates => [x + cos * u + sin * w, y + v, z - sin * u + cos * w]
    function mark({ mark: m, gaze }: ReturnType<typeof sample>['actors'][number]): ActorPose {
      const [px, py, pz] = point([m.x, 0, m.z])
      const [gx, gy, gz] = point(gaze)
      return {
        x: px,
        y: py,
        z: pz,
        yaw: yaw + m.yaw,
        distance: m.distance,
        walking: m.weight,
        attention: { x: gx, y: gy, z: gz }
      }
    }
    function display(frame: ReturnType<typeof sample>) {
      kit.setOpen(frame.opening)
      kit.setFocus(frame.focus)
      kit.object.position.fromArray(frame.item)
      kit.object.rotation.z = frame.roll
    }
    const interaction: HarbourBench = {
      root: kit.root,
      marks(seconds) {
        const {
          actors: [a, b]
        } = sample(seconds)
        return [mark(a), mark(b)]
      },
      pose(giver, receiver, seconds, speaker) {
        if (!benches.has(interaction)) throw new Error('Bench has been disposed')
        const a = residents.get(giver),
          b = residents.get(receiver)
        const ready = !!a && !!b && a !== b
        const frame = sample(ready ? seconds : 0)
        if (ready) {
          display(frame)
          for (const [i, worker] of frame.actors.entries()) {
            const pose = mark(worker)
            pose.speaking = speaker === (i === 0 ? giver : receiver)
            const hand = worker.hand
            setPose(i === 0 ? a : b, pose, seconds, hand && { ...hand, target: point(hand.target) })
          }
        }
        return { ready, phase: frame.phase, holder: frame.holder, door: frame.opening }
      },
      reset() {
        if (benches.has(interaction)) display(sample(0))
      },
      dispose() {
        if (!benches.delete(interaction)) return
        kit.root.removeFromParent()
        kit.dispose()
      }
    }
    benches.add(interaction)
    return interaction
  }
  return {
    load,
    bench,
    root: (name) => residents.get(name)?.actor.actor,
    pose(name, pose, seconds) {
      const resident = residents.get(name)
      if (!resident) return false
      setPose(resident, pose, seconds)
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const b of benches) b.dispose()
      for (const { actor } of residents.values()) actor.dispose()
      for (const p of sources.values()) void p.then(release, () => {})
      residents.clear()
      pending.clear()
      sources.clear()
      stage.removeFromParent()
    }
  }
}
