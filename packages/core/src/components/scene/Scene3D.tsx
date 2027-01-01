import { OrbitControls } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { XR, type XRStore } from '@react-three/xr'
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import type { JuneTalk } from '../../services/stt/useJuneTalk'
import type { SceneConfig } from './sceneTypes'
import type { useAnimationService } from '../../services/animation/useAnimationService'
import type { useEmoteService } from '../../services/emote/useEmoteService'
import type { useVisemeService } from '../../services/visemes/useVisemeService'
import type { useTTSService } from '../../services/tts/ttsService'
import { animalId } from './avatar/animalCatalog'
import { CatTree } from './environment/CatTree'
import { placeCatTree } from './environment/treePlacement'
import { AvatarModel } from './avatar/AvatarModel'
import { setAvatarShadows } from './avatar/avatarShadows'
import { AvatarState, useNobodyHere, useSelectedModel } from './avatar/avatarState'
import { guessAvatarHead, type HeadView } from './avatar/headLocate'
import { isOrbAvatarSource, floatsWithoutBody, neuralBodyFor } from './avatar/orb/orbCatalog'
import { AvatarLightingRig } from '../avatar/AvatarLightingRig'
import { isNativeShell } from '../../config/nativeShell'
import { resolveAvatarScale } from '../avatar/avatarSizing'
import { characterName } from '../../services/characters'
import { StageState, awaitAvatar, direct, enterStage, leaveStage } from '../../services/stage'
import { MachineRoomLight } from './environment/MachineRoomLight'
import { preloadMachineReflections } from './environment/machineReflections'
import { hasJourney } from './environment/live/episodes'
import { sceneFor } from './environment/scenes'
import { dioramaView } from './environment/dioramas/view'
import { useWorldTravel } from './environment/dioramas/useWorldTravel'
import { isDiorama } from './environment/environmentTypes'
import { Room } from './environment/scenes/rooms'
import { openScene } from './environment/scenes/openScene'
import { LocusLoad } from './environment/locus/loadState'
import { locusVisit } from './environment/locus/visit'
import { twice } from './environment/twice'
import { EnvironmentBoundary, StudioEnvironment } from './environment/StudioEnvironment'
import { GraphicsFallback } from './GraphicsFallback'
import { Scene3DNotice } from './Scene3DNotice'
import { WebGLGate } from './WebGLGate'
import { farthest } from './stage/clearance'
import { Onlooker, carry, type Triple } from './stage/onlooker'
import { Stage } from './stage/Stage'
import { useCameraFraming } from './useCameraFraming'
import { AdaptivePicture } from './rendering/AdaptivePicture'
import { useRendererConfig } from './rendering/useRendererConfig'
import { configureRenderer, createWebGLContext } from './rendering/RendererConfig'
import type { DeviceCapabilities, RenderQuality } from './rendering/RendererConfig'
import { desktopCamera, desktopRenderer, requestsWebGPU } from './rendering/guideRenderer'
import { PostProcessing } from './rendering/PostProcessing'
import { XREnhancements } from './rendering/XREnhancements'
import { installSoftShadows } from './rendering/softShadows'
import { installToneCurve } from './rendering/toneCurve'
import { useContextReturns } from './rendering/useContextReturns'
import { Headset } from './xr/Headset'
import { PhoneBar } from './xr/PhoneBar'
import { headset } from './xr/link'
import { createHeadsetStore, useHeadset } from './xr/headsetStore'

installToneCurve()
installSoftShadows()

const LocusRoom = lazy(() => twice(() => import('./environment/locus/LocusRoom')).catch(error => {
  const id = openScene()?.locus
  if (id) LocusLoad.set({ id, status: 'failed' })
  throw error
}))
const Visitor = lazy(() => twice(() => import('./environment/live/Visitor')))
const Guest = lazy(() => twice(() => import('./environment/live/Guest')))
const BuiltWorks = lazy(() => twice(() => import('./environment/live/BuiltWorks')))
const HouseLight = lazy(() => twice(() => import('./environment/live/HouseLight')))
const Field = lazy(() => twice(() => import('./environment/live/Field')))
const RoomPartner = lazy(() => twice(() => import('./environment/live/RoomPartner')))

interface Scene3DProps {
  talk?: JuneTalk
  sceneConfig: SceneConfig
  visemeService?: ReturnType<typeof useVisemeService>
  emoteService?: ReturnType<typeof useEmoteService>
  animationService?: ReturnType<typeof useAnimationService>
  ttsService?: ReturnType<typeof useTTSService>
  setXRStore?: (store: XRStore) => void
  onSceneActionsReady?: (actions: SceneActions) => void
}

export interface SceneActions {
  recenter: () => void
  /** The avatar grows or shrinks by one step, and the room around it stays as it is. */
  resize: (size: 'bigger' | 'smaller') => void
}

/** Where an avatar stands in its own file. */
const middle = { x: 0, y: 0, z: 0, yaw: 0, size: 1 }
const stageSize = () => StageState.get().size

// Resolve very thin geometry on ordinary 1x displays. Do not write this
// temporary inspection setting to the adaptive renderer's device profile.
function useDetailRatio(enabled: boolean) {
  const container = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(0)
  useLayoutEffect(() => {
    const element = container.current
    if (!enabled || !element) return
    const update = () => {
      const pixels = Math.max(1, element.clientWidth * element.clientHeight)
      setRatio(Math.min(2, Math.sqrt(3000000 / pixels)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [enabled])
  return { container, ratio: enabled ? ratio : 0 }
}

const SceneContent = ({
  sceneConfig,
  talk,
  visemeService,
  emoteService,
  animationService,
  ttsService,
  store,
  quality,
  startQuality,
  capabilities,
  worldGroupRef,
  setRecenterHandler
}: Scene3DProps & { store: XRStore; quality: RenderQuality; startQuality: RenderQuality | null; capabilities: DeviceCapabilities; worldGroupRef: React.RefObject<THREE.Group | null>; setRecenterHandler?: (fn: () => void) => void }) => {
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls> | null>(null)
  const { camera, gl, size: viewportSize } = useThree()
  const contextReturns = useContextReturns()
  const inXR = camera === gl.xr?.getCamera()
  const real = useHeadset(store, ({ mode }) => mode === 'immersive-ar')
  const webGPU = 'isWebGPURenderer' in gl
  // Portrait is decided by the drawing buffer, not by a user-agent guess: the capture films
  // 1280x720 and 360x640 through the same browser build, so a UA check would call both
  // desktop and stage the 9:16 cut as a cropped 16:9.
  const isPortrait = viewportSize.height > viewportSize.width
  const selected = useSelectedModel()
  const outing = !real && sceneConfig.outing
  const venue = outing || (sceneConfig.locus ? locusVisit(sceneConfig.locus) : sceneFor(sceneConfig.environment))
  const animal = animalId(selected)
  // Don't add virtual obstacles to sensed floors, guided outings or multiplayer blocking.
  const withTree = !sceneConfig.locus && animal === 'maine-coon' && !real && !outing && !sceneConfig.liveCast && !sceneConfig.diorama && !venue.floorHeight
  const tree = useMemo(() => withTree ? placeCatTree(venue.stage) : undefined, [venue.stage, withTree])
  const scene = useMemo(() => tree ? { ...venue, stage: tree.stage } : venue, [venue, tree])
  // On a phone lying on its side the logo covers a quarter of the picture, and the face has to stay below it. A scene
  // with a console shows no logo.
  const isShort = !isPortrait && !scene.guide && viewportSize.height < 500
  const world = isDiorama(scene.id) ? scene.id : undefined
  const { look } = scene
  const { start } = scene.stage
  const cameraDistance = isPortrait ? look.portraitCameraDistance : look.cameraDistance
  const cameraTargetDrop = isPortrait ? look.portraitCameraTargetDrop : look.cameraTargetDrop * (isShort ? 0.3 : 1)
  // A scene's own light would be wrong in the visitor's room, which nothing here can match. Plain light, a little
  // below a studio's, is right most often.
  const inMachineRoom = scene.id === 'datacenter-1970s' && !real && !outing
  // A new Gaussian portrait needs both its entire rig and a shader. Give the
  // first frame priority over drawing the machine room. Never remove a room
  // that's already displayed, or delay a headset, a tour or a second visitor.
  const canDeferRoom = inMachineRoom && !inXR && !sceneConfig.liveCast && !sceneConfig.diorama && !!neuralBodyFor(selected)
  const [deferRoom, setDeferRoom] = useState(canDeferRoom)
  const showRoom = useMemo(() => () => setDeferRoom(false), [])
  useEffect(() => {
    if (!deferRoom) return
    if (!canDeferRoom) return showRoom()
    // A missing model must never leave the visitor without a room.
    const fallback = setTimeout(showRoom, 1400)
    return () => clearTimeout(fallback)
  }, [canDeferRoom, deferRoom, showRoom])
  const [rigScale, iblIntensity] = real ? [0.7, 0.32] : [look.rigScale, look.iblIntensity]
  const lightRef = useRef<THREE.DirectionalLight>(null)
  const shadowRef = useRef<THREE.Mesh>(null)
  const onlooker = useMemo(() => new Onlooker(), [])

  // The room is already drawn while the avatar is loading, from where most heads would be seen.
  const standIn = useMemo((): HeadView => {
    const { cameraTarget, cameraPosition } = guessAvatarHead({ isVRM: false, cameraDistance, cameraTargetDrop })
    const there = (place: Triple) => carry(place, middle, { ...start, y: 0, size: 1 })
    return { cameraTarget: there(cameraTarget), cameraPosition: there(cameraPosition) }
  }, [cameraDistance, cameraTargetDrop, start])
  // In an ensemble the camera has to fit the actors at both ends of the handoff.
  // Keep measuring the selected avatar's head for speech, reaching and follow.
  const aspect = viewportSize.width / Math.max(1, viewportSize.height)
  const watchingStory = !outing && !!world && !sceneConfig.diorama?.exploring
  useLayoutEffect(() => {
    if (watchingStory) onlooker.reset()
  }, [onlooker, watchingStory])
  const ensemble = useMemo(() => {
    if (sceneConfig.liveCast) {
      // Leave space beside the lead for one partner indoors or two in the open air.
      const x = start.x + (world ? 0 : .4)
      if (outing) {
        const distance = Math.min(7.7, Math.max(5.18, (world ? 3.12 : 2.1) / Math.max(.25, aspect)))
        return { target: [x, 1.54, start.z] as Triple, position: [x, 1.53, start.z + distance] as Triple }
      }
      const width = world ? 2.64 : 1.46
      const back = Math.min(world ? 7 : 4, Math.max(world ? 3.65 : 2.85, width / Math.max(.25, aspect)))
      return { target: [x, 1, start.z] as Triple, position: [x, 1.62, start.z + back] as Triple }
    }
    if (!watchingStory) return undefined
    const { target, position } = dioramaView(aspect, 0)
    const place = ([x,y,z]: Triple): Triple => [x + start.x,y,z + start.z]
    return { target: place(target), position: place(position) }
  }, [watchingStory, aspect, start, sceneConfig.liveCast, world, outing])
  const animalShift = tree ? (tree.x > start.x ? 0.11 : -0.11) : 0.025
  const { frameHead, recenter, headHeight } = useCameraFraming(
    inXR ? null : camera, controlsRef, worldGroupRef, standIn, sceneConfig.bayFraming,
    isPortrait ? 0 : animal ? animalShift : (look.shift ?? 0), onlooker, ensemble, scene.id.startsWith('museum-'), animal
  )
  useWorldTravel(inXR ? undefined : world, recenter, controlsRef)

  // Configure renderer on mount with quality settings.
  //
  // Uses the `capabilities` prop rather than re-deriving it. This used to build a
  // second, partial copy inline — re-sniffing the user agent and asserting
  // `hasWebGL2: true` and `maxTextureSize: 2048` whatever the context actually
  // reported — so the renderer was configured from different facts than the ones
  // that chose `quality`. The detected object is already passed in and now also
  // carries isSoftwareRenderer.
  useEffect(() => {
    if (gl && quality) {
      configureRenderer(
        gl as THREE.WebGLRenderer,
        capabilities,
        inMachineRoom ? { ...quality, toneMapping: THREE.CustomToneMapping } : quality
      )
    }
  }, [gl, quality, capabilities, inMachineRoom])

  useEffect(() => {
    if (!setRecenterHandler) return
    setRecenterHandler(() => {
      recenter()
      if (worldGroupRef.current) {
        worldGroupRef.current.position.set(0, 0, 0)
        worldGroupRef.current.rotation.set(0, 0, 0)
      }
    })
  }, [recenter, setRecenterHandler, worldGroupRef])

  // Here and not in the stage, which is hidden while a character loads, and that is no reason to clear it. Nor to
  // miss an order: what there is here to ask for is known before the character is there.
  useLayoutEffect(() => {
    enterStage(scene.stage, animal)
  }, [scene.stage, animal])
  useLayoutEffect(() => leaveStage, [])
  const nobody = useNobodyHere()
  useLayoutEffect(() => {
    awaitAvatar(!nobody)
    return () => awaitAvatar(false)
  }, [nobody])

  // Determine shadow settings based on quality
  const shadowMapSize = quality?.shadowMapSize || 1024
  const useShadows = quality?.useShadows !== false
  // Not the quality of the moment: the glow would change its strength each time the shadows come or go.
  const effectsQuality = startQuality ?? quality
  // The stage shares this reference scale with walking, reach, shadow bounds and size controls.
  // Leave the actual furniture coordinates, camera travel limits and real-room AR in metres.
  const life = resolveAvatarScale(sceneConfig.avatarSize) * (real ? 1 : (look.figureScale ?? 1))
  const figure = life * useSyncExternalStore(StageState.subscribe, stageSize)
  const [isToon, setIsToon] = useState(false)

  // An avatar that came before the shadows were on takes part from now on. One that comes later does so by itself.
  const avatarRef = useRef<THREE.Group>(null)
  useEffect(() => {
    const drawnInCode = floatsWithoutBody(AvatarState.get().selectedModel)
    if (useShadows && avatarRef.current && !drawnInCode) setAvatarShadows(avatarRef.current, quality.avatarSelfShadows)
  }, [useShadows, quality.avatarSelfShadows])

  return (
    <XR store={store}>
      {/* It reads the state of a WebGL context. A WebGPU trial keeps the picture that it started with. */}
      {startQuality && !sceneConfig.studioDetail && !webGPU && (
        <AdaptivePicture quality={startQuality} avatar={avatarRef} animation={animationService?.state} />
      )}
      <Headset talk={talk} castMenu={sceneConfig.castMenu} floorHeight={scene.floorHeight} stage={scene.stage} headHeight={headHeight} />
      {!inXR && (
        // What it looks at is not a prop: it moves with the avatar, and useCameraFraming sets it. The stage sets how
        // far off and how far down the visitor can go from there.
        <OrbitControls
          ref={controlsRef}
          enablePan={true}
          enableZoom={true}
          enableRotate={true}
          minDistance={look.closest ?? 1}
          maxDistance={farthest}
        />
      )}

      {sceneConfig.lightingPreset ? (
        <AvatarLightingRig preset={sceneConfig.lightingPreset} />
      ) : inMachineRoom ? (
        <MachineRoomLight
          key={contextReturns}
          keyLight={lightRef}
          bakedReflections={capabilities.isAndroidXR}
          castShadow={useShadows}
          mapSize={shadowMapSize}
          figure={figure}
          toon={isToon}
        />
      ) : (
        <>
          {/* Enhanced lighting setup with quality-based shadows.
              Every intensity here is scaled by the environment's rigScale — 1 for the plain
              studio viewport, so those numbers are untouched. */}
          <ambientLight intensity={0.5 * rigScale} color={0xffffff} />
          <directionalLight
            ref={lightRef}
            position={[3, 5, 5]}
            intensity={1.5 * rigScale}
            color={0xffffff}
            castShadow={useShadows}
            shadow-mapSize={[shadowMapSize, shadowMapSize]}
            shadow-bias={-0.0002}
            shadow-normalBias={0.01}
            shadow-camera-near={0.5}
            shadow-camera-far={15}
            // As wide as the avatar, which it goes along with: over a wider area the shadow map is so coarse that faces
            // and clothes shade themselves in stripes.
            shadow-camera-left={-1.4 * figure}
            shadow-camera-right={1.4 * figure}
            shadow-camera-top={2.2 * figure}
            shadow-camera-bottom={-0.8 * figure}
            onUpdate={(light) => light.shadow.camera.updateProjectionMatrix()}
          />
          <directionalLight position={[-3, 3, 2]} intensity={0.6 * rigScale} color={0xeeeeff} />
          <directionalLight position={[0, 3, -5]} intensity={0.4 * rigScale} color={0xffeedd} />
          <directionalLight position={[0, -2, 2]} intensity={0.3 * rigScale} color={0xffffff} />
          <StudioEnvironment key={contextReturns} intensity={iblIntensity} />
        </>
      )}

      {/* XR enhancements for VR/AR */}
      <XREnhancements enabled={true} showGrid={false} />

      {/* A contact shadow needs something to fall on. This plane is invisible
          except for what the avatar casts onto it (ShadowMaterial writes only
          shadow), so the studio viewport keeps its transparent background while
          the figure stops floating. Skipped when shadows are off — a mesh that
          can never darken is just an extra draw call. It goes along under a
          walking avatar, 4 mm above any floor the room has: at the same height
          the two would tear the shadow into stripes. A real room has light of
          its own, and a soft spot under the feet suits any of it. */}
      {useShadows && !scene.softShadow && !real && (
        <mesh ref={shadowRef} receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
          <planeGeometry args={[8, 8]} />
          <shadowMaterial transparent opacity={0.32} />
        </mesh>
      )}

      <group ref={worldGroupRef}>
        {/* Each waits for its own files. A file of the room that is missing takes nobody along, and while
            another avatar is on its way the room stays, as somebody in a headset is standing in it. A second
            location that does not come leaves the way back to the first one open. */}
        <EnvironmentBoundary key={outing ? 'away' : 'home'} fallback={null}>
          <Suspense fallback={null}>
            {outing ? <Field scene={outing}/> : scene.locus ? (
              <LocusRoom id={scene.locus} hidden={real} />
            ) : !(deferRoom && canDeferRoom) && (
              <Room id={scene.id} playback={sceneConfig.diorama} small={!quality.useSSAO} />
            )}
          </Suspense>
        </EnvironmentBoundary>
        {!real && hasJourney(scene) && sceneConfig.finishes?.some(Boolean) && (
          <EnvironmentBoundary fallback={null}>
            <Suspense fallback={null}>
              <BuiltWorks scene={scene} away={!!outing} finishes={sceneConfig.finishes} />
            </Suspense>
          </EnvironmentBoundary>
        )}
        {!outing && !real && !world && hasJourney(scene) && (scene.id !== 'none' || sceneConfig.liveCast) && (
          <EnvironmentBoundary fallback={null}>
            <Suspense fallback={null}><HouseLight scene={scene} live={!!sceneConfig.liveCast} /></Suspense>
          </EnvironmentBoundary>
        )}
        {outing && sceneConfig.liveCast && (
          <EnvironmentBoundary fallback={null}>
            <Suspense fallback={null}>
              <Guest scene={outing} show={sceneConfig.liveCast} selected={selected} scale={life} />
            </Suspense>
          </EnvironmentBoundary>
        )}
        {outing && world && sceneConfig.liveCast && (
          <EnvironmentBoundary fallback={null}>
            <Suspense fallback={null}>
              <RoomPartner scene={scene} show={sceneConfig.liveCast} selected={selected} scale={life} role={0} />
              <RoomPartner scene={scene} show={sceneConfig.liveCast} selected={selected} scale={life} role={1} />
            </Suspense>
          </EnvironmentBoundary>
        )}
        {sceneConfig.liveCast?.partner && !world && !real && (
          <EnvironmentBoundary fallback={null}>
            <Suspense fallback={null}>
              <RoomPartner scene={scene} show={sceneConfig.liveCast} selected={selected} scale={life} />
            </Suspense>
          </EnvironmentBoundary>
        )}
        {!real && hasJourney(scene) && sceneConfig.liveCast && sceneConfig.visitor && (
          <EnvironmentBoundary key={sceneConfig.visitor} fallback={null}>
            <Suspense fallback={null}>
              <Visitor scene={scene} show={sceneConfig.liveCast} from={sceneConfig.visitor}
                away={!!outing} selected={selected} scale={life} />
            </Suspense>
          </EnvironmentBoundary>
        )}
        {tree && (
          <EnvironmentBoundary fallback={null}>
            <Suspense fallback={null}><CatTree place={tree} floor={0} /></Suspense>
          </EnvironmentBoundary>
        )}
        <Suspense fallback={null}>
          <Stage
            scene={scene}
            life={life}
            inXR={inXR}
            portrait={isPortrait}
            guideRoom={(!!animal || !!scene.guide) && isPortrait && !inXR && !sceneConfig.liveCast && (sceneConfig.bayFraming ?? 'room') === 'room'}
            watchingStory={watchingStory}
            liveCast={sceneConfig.liveCast}
            touch={sceneConfig.touch}
            world={worldGroupRef}
            controls={controlsRef}
            onlooker={onlooker}
            recenter={recenter}
            headHeight={headHeight}
            light={lightRef}
            shadow={shadowRef}
          >
            <group ref={avatarRef}>
              <AvatarModel
                staged
                quietEntrance={!!world}
                visemeService={visemeService}
                emoteService={emoteService}
                animationService={animationService}
                ttsService={ttsService}
                onHeadLocated={frameHead}
                onToonShaded={setIsToon}
                onRevealed={deferRoom ? showRoom : undefined}
                cameraDistance={cameraDistance}
                cameraTargetDrop={cameraTargetDrop}
                // Spatialise the voice only in a room, or for somebody in a headset.
                // On the flat studio bust there is nowhere for it to come from, and
                // HRTF just makes a centred figure sound off-axis.
                spatialAudio={scene.room || inXR}
                selfShadows={quality.avatarSelfShadows}
                // A scene with a console has a close-up from 0.7 m. A phone, whose picture is smaller, has enough for
                // that already.
                pixelsPerMetre={
                  quality.avatarPixelsPerMetre / (scene.guide && (capabilities.isDesktop || capabilities.isTablet) ? 0.7 : 1)
                }
                drawnDetail={quality.drawnDetail}
                inRoom={scene.room}
              />
            </group>
          </Stage>
        </Suspense>
      </group>

      {/* Post-processing effects for enhanced visuals */}
      <PostProcessing
        // Not in a headset, and not with WebGPU, which the composer cannot use. Not in the machine room either: the composer
        // draws into its own buffers, where three applies no tone curve, so everything brighter than 1 on a face is cut off
        // to white. The room's glow is painted in already.
        enabled={!inXR && !webGPU && !inMachineRoom}
        quality={effectsQuality.useShadows ? 'high' : effectsQuality.useFXAA ? 'medium' : 'low'}
        isMobile={capabilities ? !capabilities.isDesktop : false}
      />
    </XR>
  )
}

const Scene3DComponent = ({ talk, sceneConfig, visemeService, emoteService, animationService, ttsService, setXRStore, onSceneActionsReady }: Scene3DProps) => {
  // The XR store is an external state container. Recreating it on every render
  // makes the parent callback fire again, which recreates the store and can
  // spiral into a maximum-update-depth loop in the canonical app.
  // The emulator starts on any page served from localhost, and every native shell is. Left on, it
  // rewrites the user agent and the layout inside the app. A shell has no WebXR to emulate anyway.
  const store = useMemo(() => createHeadsetStore(!isNativeShell() && !requestsWebGPU()), [])
  const { capabilities, quality, startQuality } = useRendererConfig()
  const { container, ratio } = useDetailRatio(!!sceneConfig.studioDetail && !!quality)
  const worldGroupRef = useRef<THREE.Group>(null)
  const recenterSceneRef = useRef<(() => void) | undefined>(undefined)
  const [lost, setLost] = useState(false)
  const [trialCamera] = useState(desktopCamera)
  const selectedModel = useSelectedModel()

  useEffect(() => {
    if (setXRStore) {
      setXRStore(store)
    }
  }, [setXRStore, store])

  useEffect(() => {
    if (!onSceneActionsReady) return
    onSceneActionsReady({
      // Somebody in a headset is brought round to the avatar. On the page the view goes back to it, at life size.
      recenter: () => {
        if (store.getState().session) return headset.recenter()
        direct({ do: 'size', size: 'life' })
        recenterSceneRef.current?.()
      },
      resize: (size) => void direct({ do: 'size', size })
    })
  }, [onSceneActionsReady, store])

  // Decode the room's local light atlas while R3F creates the canvas.
  useLayoutEffect(() => {
    if (capabilities?.isAndroidXR && capabilities.hasWebGL2 && sceneConfig.environment === 'datacenter-1970s') {
      preloadMachineReflections()
    }
  }, [capabilities, sceneConfig.environment])

  // The device could not be read, or cannot draw the scene.
  if (!capabilities || !quality || !capabilities.hasWebGL2) return <GraphicsFallback />

  // Create context based on capabilities
  const glConfig = createWebGLContext(capabilities, quality)
  // ShaderMaterial and the other drawn bodies use WebGL. Switch contexts when the visitor
  // enters or leaves the optional Bay 07 desktop WebGPU trial.
  const desktopGPU =
    capabilities.isDesktop && sceneConfig.environment === 'retrofutura' &&
    !isOrbAvatarSource(selectedModel) && requestsWebGPU()

  return (
    <div ref={container} style={{ width: '100%', height: '100%', position: 'relative' }}>
      <Canvas
        key={desktopGPU ? 'webgpu' : 'webgl'}
        // One picture to a screen reader, which can do all that a tap in it does with the strip of moves.
        role="img"
        aria-label={`${characterName(selectedModel) ?? 'The avatar'} in 3D: ${(sceneConfig.locus ? locusVisit(sceneConfig.locus) : sceneFor(sceneConfig.environment)).label}`}
        camera={desktopGPU ? trialCamera : { position: [0, 1.6, 3], fov: 50 }}
        // Out of sight while the graphics chip has let go of it, when a browser may paint it white.
        style={{ background: 'transparent', opacity: lost ? 0 : 1 }}
        // By name: for `true` the canvas asks three for a kind of shadow it no longer has, and gets hard, jagged edges. Also
        // while they are off, because the shaders are made for one kind, and would all be made again.
        shadows={{ enabled: quality.useShadows, type: THREE.PCFShadowMap }}
        dpr={Math.max(quality.pixelRatio, ratio)}
        gl={desktopGPU ? desktopRenderer(glConfig) : glConfig}
        onCreated={(state) => {
          state.gl.domElement.dataset.renderer ??= 'webgl2'
          state.gl.domElement.addEventListener('webglcontextlost', () => setLost(true))
          state.gl.domElement.addEventListener('webglcontextrestored', () => setLost(false))
          // `firstHitOnly` is a three-mesh-bvh extension, not part of three's Raycaster type.
          ;(state.raycaster as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true
        }}
        // WebKit exposes canvas children to VoiceOver even while rendering.
        // The capability gate above handles actual WebGL failures.
        fallback={<span>3D avatar scene</span>}
        // NOTE: frameloop must stay "always" (the default). The avatar pipeline animates every
        // frame — mixer, blink, gaze, lip-sync, spring bones — none of which call invalidate().
        // Under frameloop="demand" the whole avatar froze at rest and only ticked while the
        // camera was being dragged. (Review: docs/ANIMATION-SYSTEM-REVIEW.md, C2.)
        performance={{
          min: capabilities.isMobile ? 0.5 : 0.75, // Lower threshold on mobile
          max: 1,
        }}
      >
        {/* What waits for a file in here has a Suspense of its own. This one is for whatever has not: the canvas
            would hand its wait on to the page, which then takes no press and no letter until the file is there. */}
        <Suspense fallback={null}>
          <SceneContent
            talk={talk}
            sceneConfig={sceneConfig}
            visemeService={visemeService}
            emoteService={emoteService}
            animationService={animationService}
            ttsService={ttsService}
            store={store}
            quality={quality}
            startQuality={startQuality}
            capabilities={capabilities}
            worldGroupRef={worldGroupRef}
            setRecenterHandler={(fn) => {
              recenterSceneRef.current = fn
            }}
          />
        </Suspense>
      </Canvas>
      <Scene3DNotice lost={lost} />
      <PhoneBar store={store} />
    </div>
  )
}

const Scene3DWithWebGL = (props: Scene3DProps) => (
  <WebGLGate>
    <Scene3DComponent {...props} />
  </WebGLGate>
)

// Memoize the component to prevent re-renders when services don't change
export const Scene3D = memo(Scene3DWithWebGL)
