import { useFrame, useThree } from '@react-three/fiber'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { useEffect, useState } from 'react'

import { direct, StageState } from '../../../../services/stage'
import type { LocusId } from '../../../gallery/locusScenes'
import { LocusLoad } from './loadState'
import { loadVisit } from './render'
import { locusVisit } from './visit'

type Visit = Awaited<ReturnType<typeof loadVisit>>

function Signal({ id, lit }: { id: LocusId; lit: boolean }) {
  const [x, y, z] = locusVisit(id).stage.things[1].at
  return (
    <group position={[x, 0, z]} name="Signal" onClick={(event) => {
      if (event.delta > 5) return
      event.stopPropagation()
      direct({ do: 'use', what: 'signal', on: !lit })
    }}>
      <mesh position-y={0.04}>
        <cylinderGeometry args={[0.088, 0.14, 0.08, 28]} />
        <meshStandardMaterial color="#293640" metalness={0.55} roughness={0.32} />
      </mesh>
      <mesh position-y={y / 2}>
        <cylinderGeometry args={[0.016, 0.028, y, 16]} />
        <meshStandardMaterial color="#9c7856" metalness={0.65} />
      </mesh>
      {[-0.106, 0.106].map(offset => (
        <mesh key={offset} position-y={y + offset}>
          <cylinderGeometry args={[0.076, 0.098, 0.039, 28]} />
          <meshStandardMaterial color="#73553c" roughness={0.24} metalness={0.6} />
        </mesh>
      ))}
      <mesh position-y={y}>
        <cylinderGeometry args={[0.068, 0.068, 0.21, 24]} />
        <meshStandardMaterial color="#969988" emissive="#ffb54f" emissiveIntensity={lit ? 4 : 0.08} />
      </mesh>
      {[0, 1, 2, 3].map(side => (
        <group key={side} rotation-y={side * Math.PI / 2 + Math.PI / 4}>
          <mesh position={[0.078, y, 0]}>
            <cylinderGeometry args={[0.004, 0.004, 0.21, 8]} />
            <meshStandardMaterial color="#835939" metalness={0.62} roughness={0.4} />
          </mesh>
        </group>
      ))}
      <mesh position-y={y + 0.137}>
        <cylinderGeometry args={[0.021, 0.066, 0.03, 20]} />
        <meshStandardMaterial color="#8e6138" metalness={0.68} />
      </mesh>
      <pointLight position={[0, y + 0.04, 0]} color="#ffba6a" intensity={lit ? 3.8 : 0} distance={3.6} />
    </group>
  )
}

export default function LocusRoom({ id, hidden }: { id: LocusId; hidden: boolean }) {
  const renderer = useThree(state => state.gl)
  const [visit, setVisit] = useState<Visit>()
  const [{ using }] = useSimpleStore(StageState)
  const lit = using.includes('signal')

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let active: Visit | undefined
    LocusLoad.set({ id, status: 'loading' })
    const timer = setTimeout(() => {
      controller.abort()
      LocusLoad.set({ id, status: 'failed' })
    }, 60000)
    loadVisit(id, renderer, signal, progress => {
      if (!signal.aborted) LocusLoad.set({ id, status: 'loading', progress })
    }).then(result => {
      if (signal.aborted) return result.dispose()
      active = result
      setVisit(result)
      LocusLoad.set({ id, status: 'ready' })
    }).catch(error => {
      if (signal.aborted) return
      console.warn('[locus] Failed to load scenery', error)
      LocusLoad.set({ id, status: 'failed' })
    }).finally(() => clearTimeout(timer))
    return () => {
      controller.abort()
      clearTimeout(timer)
      active?.dispose()
    }
  }, [renderer, id])

  useFrame(({ camera }, dt) => {
    if (visit && !hidden) visit.update(camera, dt, lit)
  })
  if (hidden || !visit) return null
  return (
    <>
      <primitive object={visit.root} dispose={null} />
      <Signal id={id} lit={lit} />
    </>
  )
}
