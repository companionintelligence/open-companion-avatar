import { Suspense, useEffect } from 'react'
import { Canvas } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { DatacenterDiorama, MachineRoomLight } from '@ci-avatar/core'
import { neuralBodyFor } from '@ci-avatar/core/components/duet'
import { Actor } from '../duet/Stage'
import type { PresenterSession } from './session'

export default function PresenterRoom({ source, session }: { source: string; session: PresenterSession }) {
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
      gl={{ antialias: true, alpha: false }}
    >
      <color attach="background" args={['#113d40']} />
      <MachineRoomLight castShadow={false} mapSize={512} figure={1} toon={false} />
      <Suspense fallback={null}>
        <DatacenterDiorama small />
      </Suspense>
      <Suspense fallback={null}>
        <Actor part={0} player={session} source={source} solo />
      </Suspense>
    </Canvas>
  )
}
