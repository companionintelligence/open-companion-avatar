import { useXR } from '@react-three/xr'
import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType } from 'react'
import { DefaultLoadingManager } from 'three'
import type { SceneConfig } from '../../sceneTypes'
import { isDiorama, type EnvironmentPreset } from '../environmentTypes'
import { roomName } from './sceneSpec'
import { sceneFor } from '.'
import { BakedRoom } from '../BakedRoom'
import { Bay07 } from '../Bay07'
import { DatacenterDiorama } from '../DatacenterDiorama'
import { LocalRoom } from '../../splats/LocalRoom'
import { Effects } from '../Effects'
import { Ready } from '../Ready'
import { EnvironmentBoundary } from '../StudioEnvironment'
import type { ShowProps } from '../shows/shaderKit'
import { twice } from '../twice'

const World = lazy(() => import('../dioramas/Diorama'))
const MuseumRoom = lazy(() => import('../museum/MuseumRoom').then(({ MuseumRoom }) => ({ default: MuseumRoom })))

/** The rooms with a component of their own. The others use a baked model or the Studio's local capture. */
const rooms: Partial<Record<EnvironmentPreset, ComponentType<{ small?: boolean }>>> = {
  'museum-1960s': () => <MuseumRoom era={0} />,
  'museum-1970s': () => <MuseumRoom era={1} />,
  'museum-1980s': () => <MuseumRoom era={2} />,
  'museum-1990s': () => <MuseumRoom era={3} />,
  retrofutura: Bay07,
  'gaussian-workshop': lazy(() =>
    import('../GaussianWorkshop').then((module) => ({
      default: module.GaussianWorkshop
    }))
  ),
  'datacenter-1970s': DatacenterDiorama
}

/**
 * A show in a file of its own. Three.js counts it among the files of the room, so that `Scene3DNotice` tells the visitor
 * while it is on its way, and if it is lost. Safari does not ask again for a file of the program, and needs the reload
 * that is offered then.
 */
const showIn = (id: EnvironmentPreset, load: () => Promise<ComponentType<ShowProps>>) => {
  const name = `/assets/environments/${id}/show`
  return lazy(async () => {
    DefaultLoadingManager.itemStart(name)
    try {
      return { default: await twice(load) }
    } catch (trouble) {
      DefaultLoadingManager.itemError(name)
      throw trouble
    } finally {
      DefaultLoadingManager.itemEnd(name)
    }
  })
}

/**
 * What is drawn besides a baked room: fire, smoke, a sky, whatever moves by itself. The room stands without it, if it
 * has to.
 */
const shows: Partial<Record<EnvironmentPreset, ComponentType<ShowProps>>> = {
  'old-gate': showIn('old-gate', async () => (await import('../shows/OldGate')).OldGate),
  'northern-lights': showIn('northern-lights', async () => (await import('../shows/NorthernLights')).NorthernLights),
  'star-deck': showIn('star-deck', async () => (await import('../shows/StarDeck')).StarDeck),
  'concert-stage': showIn('concert-stage', async () => (await import('../shows/ConcertStage')).ConcertStage)
}

/** In the place of a show that will not come. */
function Lost({ tell }: { tell: () => void }) {
  useEffect(tell, [tell])
  return null
}

/**
 * The room around the avatar, with its own lights. In augmented reality the visitor's own room is the scene,
 * so this one is put away, and is back at once when they leave. `small` is for phones and tablets, where a room has a
 * smaller picture for them.
 */
export function Room({ id, small, playback }: { id: EnvironmentPreset; small?: boolean; playback?: SceneConfig['diorama'] }) {
  const real = useXR((state) => state.mode === 'immersive-ar')
  /** The place whose walls are ready to be seen, and the one whose show is, or will not come. */
  const [walls, setWalls] = useState<EnvironmentPreset>()
  const [show, setShow] = useState<EnvironmentPreset>()
  const onWalls = useCallback(() => setWalls(id), [id])
  const onShow = useCallback(() => setShow(id), [id])
  if (id === 'none') return real ? null : <LocalRoom />
  if (isDiorama(id)) {
    return <group name={roomName} visible={!real}><World id={id} playback={playback} /></group>
  }
  const [Walls, Show] = [rooms[id], shows[id]]
  const scene = sceneFor(id)
  const { baked, effects } = scene
  // A jetty under no sky, or a sky round no jetty, is not to be seen, however short.
  const whole = walls === id && (!Show || show === id)
  return Walls || baked ? (
    <group name={roomName} visible={!real}>
      {Walls ? (
        <Walls small={small} />
      ) : (
        <BakedRoom key={id} {...baked!} effects={effects} shown={whole} onReady={onWalls} />
      )}
      {effects && <Effects scene={scene} />}
      {Show && (
        <group visible={whole}>
          <EnvironmentBoundary key={id} fallback={<Lost tell={onShow} />}>
            <Suspense fallback={null}>
              <Ready onReady={onShow}>
                <Show small={small} />
              </Ready>
            </Suspense>
          </EnvironmentBoundary>
        </group>
      )}
    </group>
  ) : null
}
