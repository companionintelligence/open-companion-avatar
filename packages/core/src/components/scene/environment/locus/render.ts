import { Group, Vector3, type Camera, type WebGLRenderer } from 'three'
import {
  arrivalState, computeViewGroundY, computeViewRootYawRadians, ModelTransfers, RoomRenderer, rotateYawY,
  showSeconds, SkyViewRenderer, Weather, type Catalog
} from '../../../../../vendor/locus/visuals.js'
import type { LocusId } from '../../../gallery/locusScenes'
import { roomName } from '../scenes/sceneSpec'
import { stories } from './stories'
import { layouts } from './layouts'

const cdn = 'https://web.enterlocus.com/cdn/'

/** A visit downloads the catalog and just this preset’s visual assets. The upstream viewer's input, sound and XR never run. */
export async function loadVisit(
  id: LocusId, renderer: WebGLRenderer, signal: AbortSignal, report: (progress: number) => void
) {
  const response = await fetch(cdn + 'catalog.json', { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
  if (!response.ok) throw Error('The Locus catalog is unavailable')
  const catalog: Catalog = await response.json()
  const preset = stories[id]
  const layout = layouts[preset.room]
  const state = arrivalState(catalog, '?scene=' + id + '&sound=0')
  const room = catalog.rooms.find(item => item.id === 'space.' + preset.room)
  const view = catalog.views.find(item => item.id === 'destination.' + preset.view)
  if (!room || !view || state.roomId !== room.id || state.viewId !== view.id)
    throw Error('The requested Locus scene is unavailable')
  signal.throwIfAborted()
  const sky = new SkyViewRenderer()
  const walls = new RoomRenderer()
  const weather = new Weather()
  const transfers = new ModelTransfers(room, view, ({ loaded, total }) => {
    if (total) report(Math.min(99, Math.round(100 * loaded / total)))
  }, true)
  const cancel = () => transfers.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  const dispose = () => {
    signal.removeEventListener('abort', cancel)
    cancel()
    sky.dispose()
    walls.dispose()
    weather.dispose()
  }
  const options = {
    isCancelled: () => signal.aborted,
    isMobileOrXR: true,
    maxAnisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy())
  }
  try {
    const { air, sunHour, journey } = state
    const stage = await sky.prepare(view, room, {
      ...options, air, sunHour, sharedSky: catalog.sharedSky, openModel: transfers.view,
      fieldTransfer: transfers.field, maxTextureSize: renderer.capabilities.maxTextureSize
    })
    sky.commit(stage)
    signal.throwIfAborted()
    const envYaw = computeViewRootYawRadians(room, view)
    const sun = stage.sunState
    const building = await walls.prepare(room, {
      ...options, renderer, envYaw, openModel: transfers.room, openModules: transfers.modules,
      initialControls: state.interactiveStates, envPano: stage.activeEnvPano,
      sunDir: rotateYawY(sun?.directionToSun ?? [0.35, 0.65, -0.65], envYaw),
      sunColor: sun?.sunLightColor ?? [1, 0.95, 0.85], skyTint: sun?.panoramaGrade ?? [1, 1, 1]
    })
    walls.commit(building)
    signal.throwIfAborted()
    walls.root.name = roomName
    walls.linkWaterSky(stage.reflection)
    walls.applyInteractiveStates(state.interactiveStates, true)
    walls.applyLightingState({
      lightsOn: state.lightsOn, roomEV: state.roomEV, disabledLuminaires: new Set(), activeSeatId: state.seatId
    })
    weather.configure(building.field, computeViewGroundY(room), false, air, 1)
    const root = new Group()
    root.rotation.y = layout.yaw
    root.position.fromArray(layout.origin).negate().applyQuaternion(root.quaternion)
    root.add(walls.root, sky.skyGroup, sky.worldGroup, weather.mesh)
    const eye = new Vector3()
    const route = sky.getRoute()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let elapsed = 0
    let lit = false
    function update(camera: Camera, dt: number, signalOn: boolean) {
      root.worldToLocal(camera.getWorldPosition(eye))
      const moving = !still
      const step = moving ? Math.min(dt, 0.08) : 0
      elapsed += step
      if (journey && route) {
        const speed = journey.speed * (signalOn ? 1.4 : 1)
        journey.time = (journey.time + speed * step) % route.duration
        sky.seekJourney(journey.time)
        walls.setSpeedKmh(moving ? route.meters * 3.6 * speed / route.duration : 0)
      }
      if (air.sky === 'fireworks' || air.sky === 'solar') {
        const duration = air.sky === 'fireworks' ? showSeconds : 60
        air.progress = signalOn && !lit ? (air.sky === 'solar' ? 0.5 : 0.84) : (air.progress + step / duration) % 1
        sky.updateSunHour(sunHour, air)
      }
      lit = signalOn
      sky.update(renderer, elapsed, step, eye, moving, camera, air, state.disc)
      if (preset.room === 'cloud-promenade-terrace') walls.updateModuleVisibility(eye, 0.008, 2400)
      walls.update(renderer, elapsed, step, camera, moving)
      weather.update(elapsed, eye, step)
    }
    return { root, update, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
