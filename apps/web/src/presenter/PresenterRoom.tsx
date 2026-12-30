import { Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, RenderTexture, useGLTF } from '@react-three/drei'
import type { Group, WebGLRenderer } from 'three'
import { DatacenterDiorama, MachineRoomLight } from '@ci-avatar/core'
import { neuralBodyFor } from '@ci-avatar/core/components/duet'
import { PresenterBody, type BodyProps } from './PresenterBody'
import {
  DESK_FOV,
  deskTarget,
  framePresenter,
  previewAnchor,
  type Anchor,
  type Focus,
  type Presentation,
} from './presenceFraming'
import { FloorProjection, Study } from './PresenceSet'

type RoomProps = BodyProps & {
  mode?: Presentation
  onRenderer?: (gl: WebGLRenderer | null) => void
  immersive?: boolean
  scale?: number
  anchor?: Anchor
  onPlace?: (value: Anchor) => void
  onFocus?: (target: Focus) => void
  children?: ReactNode
}

// Read the tracked pose when placing the figure. Heading then stays fixed as
// the visitor walks around it. Treat the 2D panel as an upright piece of glass.
function Placed({
  at: [x, y, z],
  scale,
  immersive,
  children,
}: {
  at: Anchor
  scale: number
  immersive: boolean
  children: ReactNode
}) {
  const group = useRef<Group>(null)
  const placing = useRef(true)
  useLayoutEffect(() => {
    placing.current = true
  }, [x, y, z, immersive])
  useFrame(({ camera, gl }) => {
    if (!placing.current || !group.current) return
    const eye = immersive ? gl.xr.getCamera().position : camera.position
    group.current.rotation.y = Math.atan2(eye.x - x, eye.z - z)
    placing.current = false
  }, -1)
  return (
    <group position={[x, y, z]} scale={scale} ref={group}>
      {children}
    </group>
  )
}

function Framing({
  mode,
  female,
  scale,
  immersive,
  onRenderer,
}: {
  mode: Presentation
  female: boolean
  scale: number
  immersive: boolean
  onRenderer: RoomProps['onRenderer']
}) {
  const { camera, gl, size } = useThree()
  useLayoutEffect(() => {
    if (!immersive && 'isPerspectiveCamera' in camera)
      framePresenter(camera, mode, size.width / Math.max(size.height, 1), female, scale)
  }, [camera, mode, female, size, scale, immersive])
  useEffect(() => {
    onRenderer?.(gl)
    return () => onRenderer?.(null)
  }, [onRenderer, gl])
  return null
}

function Target({ at, size, select }: { at: Anchor; size: Anchor; select: () => void }) {
  return (
    <mesh
      position={at}
      visible={false}
      onClick={(event) => {
        event.stopPropagation()
        if (event.delta < 6) select()
      }}
    >
      <boxGeometry args={size} />
    </mesh>
  )
}

function Stage({
  source,
  session,
  onReady,
  mode = 'studio',
  immersive = false,
  scale = 1,
  anchor,
  onPlace,
  onFocus,
}: RoomProps) {
  const size = useThree((state) => state.size)
  const dpr = useThree((state) => state.viewport.dpr)
  const aspect = size.width / Math.max(size.height, 1)
  const female = neuralBodyFor(source)!.includes('Female_')
  const point: Anchor = immersive ? (anchor ?? [0, 0, -2]) : previewAnchor(anchor ?? [0, 0, 0], aspect)
  const holo = mode === 'holo'
  const flat = mode === 'flat'
  const body = (
    <Suspense fallback={null}>
      <PresenterBody source={source} session={session} onReady={onReady} mode={mode} />
    </Suspense>
  )
  const view = (
    <>
      {(!immersive || flat) && <color attach="background" args={[flat ? '#211411' : '#113d40']} />}
      <MachineRoomLight castShadow={false} mapSize={512} figure={1} toon={false} />
      {flat ? <Study onFocus={onFocus} /> : !immersive && <DatacenterDiorama small />}
      {holo && !immersive && (
        <>
          {onFocus && (
            <>
              <Target at={[0, 1.14, -4.32]} size={[4.8, 1.35, 0.05]} select={() => onFocus('tape')} />
              <Target at={[-0.25, 0.99, -1.54]} size={[3.1, 0.46, 0.18]} select={() => onFocus('console')} />
            </>
          )}
          {onPlace && (
            <mesh
              rotation-x={-Math.PI / 2}
              visible={false}
              onClick={(event) => {
                if (event.delta < 6) onPlace(previewAnchor(event.point.toArray(), aspect))
              }}
            >
              <planeGeometry args={[8, 6]} />
            </mesh>
          )}
        </>
      )}
      <Placed at={holo ? point : [0, 0, 0]} scale={holo ? scale : 1} immersive={holo && immersive}>
        {holo && <FloorProjection />}
        {body}
        {mode !== 'studio' && onFocus && (
          <Target at={[0, 1.09, 0]} size={[0.41, 1.35, 0.31]} select={() => onFocus('visitor')} />
        )}
      </Placed>
    </>
  )
  if (!immersive || !flat) return view
  // The body sees the panel camera, never either eye. Both eyes sample the same
  // 16:9 texture while the panel itself has a stable pose in the physical room.
  return (
    <Placed at={[point[0], point[1] + 1.43, point[2]]} scale={scale} immersive>
      <mesh position-z={-0.017}>
        <boxGeometry args={[1.957, 1.117, 0.03]} />
        <meshBasicMaterial color="#18363b" />
      </mesh>
      <mesh>
        <planeGeometry args={[1.92, 1.08]} />
        <meshBasicMaterial>
          <RenderTexture attach="map" width={1280 / dpr} height={720 / dpr} samples={0}>
            <PerspectiveCamera
              makeDefault
              manual
              aspect={16 / 9}
              near={0.1}
              far={60}
              fov={DESK_FOV}
              position={[0, 1.46, 2.1]}
              rotation={[Math.atan2(deskTarget(female) - 1.46, 2.1), 0, 0]}
            />
            {view}
          </RenderTexture>
        </meshBasicMaterial>
      </mesh>
    </Placed>
  )
}

export default function PresenterRoom({ children, onRenderer, ...props }: RoomProps) {
  const { source, mode = 'studio', scale = 1, immersive = false } = props
  const female = neuralBodyFor(source)!.includes('Female_')
  useEffect(() => {
    useGLTF.preload(neuralBodyFor(source)!, false)
    useGLTF.preload(
      '/assets/animations/rocketbox/rocketbox-anims-' + (female ? 'female' : 'male') + '.glb',
      false,
    )
    useGLTF.preload('/assets/environments/machine-room-02.small.glb', false)
  }, [female, source])
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{
        position: [0, female ? 1.575 : 1.604, 2.4],
        rotation: [0, 0, 0],
        fov: 13,
        near: 0.1,
        far: 60,
      }}
      gl={{ antialias: true, alpha: true }}
    >
      <Framing mode={mode} female={female} scale={scale} immersive={immersive} onRenderer={onRenderer} />
      <Stage {...props} />
      {children}
    </Canvas>
  )
}
