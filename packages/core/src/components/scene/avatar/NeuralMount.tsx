import { createPortal } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { Object3D } from 'three'
import { scalp } from './neuralScalp'
import { fitHead, headBasis } from './neuralBodyFit'

/** Shared neck cut, skull and joint transform for the XR and call portraits. */
export function NeuralMount({
  scene,
  source,
  female,
  children
}: {
  scene: Object3D
  source: string
  female: boolean
  children: ReactNode
}) {
  const { cap, map, short, hair, skin } = useMemo(() => scalp(source), [source])
  useEffect(
    () => () => {
      cap.dispose()
      map.dispose()
    },
    [cap, map]
  )
  const bone = useMemo(() => scene.getObjectByName('Bip01_Head'), [scene])
  const rotation = useMemo(() => headBasis(female).invert(), [female])
  useLayoutEffect(() => bone && fitHead(scene, bone, female), [scene, bone, female])
  if (!bone) throw new Error('No head joint on the selected Gaussian body.')
  return createPortal(
    <group quaternion={rotation} name="Portrait joint">
      <group position={[0, -0.007, 0.024]} scale={female ? 0.89 : 0.98}>
        <mesh geometry={cap} castShadow>
          <meshStandardMaterial map={map} roughness={0.88} />
        </mesh>
        <mesh position={[0, -0.003, -0.029]} scale={[0.047, 0.076, 0.042]} castShadow>
          <sphereGeometry args={[1, 28, 20]} />
          <meshBasicMaterial color={skin} toneMapped={false} />
        </mesh>
        {!short && (
          <mesh position={[0, 0.074, -0.086]} scale={[0.044, 0.046, 0.04]} castShadow>
            <sphereGeometry args={[1, 28, 20]} />
            <meshStandardMaterial color={hair} map={map} roughness={0.95} />
          </mesh>
        )}
        {children}
      </group>
    </group>,
    bone
  )
}
