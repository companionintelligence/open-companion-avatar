import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { direct, onStageEvent } from '../../../services/stage'
import { forgetFile, holdModel, showModel } from '../avatar/modelMemory'
import { wasDrag } from '../stage/onlooker'
import { FootShadow } from '../stage/StageMarks'
import type { placeCatTree } from './treePlacement'

const source = '/assets/environments/cat-tree.glb'

export function CatTree({ place, floor }: { place: NonNullable<ReturnType<typeof placeCatTree>>; floor: number }) {
  const file = useLoader(GLTFLoader, source)
  const { object, toy } = useMemo(() => {
    const object = file.scene.clone()
    object.traverse(node => {
      if (node instanceof Mesh) node.castShadow = node.receiveShadow = true
    })
    return { object, toy: object.getObjectByName('cat-tree_toy') }
  }, [file])
  const swing = useRef(Infinity)
  const reduced = useMemo(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'), [])
  useEffect(() => {
    const release = holdModel(source, () => useLoader.clear(GLTFLoader, source))
    showModel(source, file.scene)
    forgetFile(file)
    const off = onStageEvent(event => {
      if (event.type === 'perform' && event.move !== 'yawn') swing.current = 0
    })
    return () => { off(); release() }
  }, [file])
  useFrame((_, delta) => {
    if (!toy || swing.current > 5) return
    const age = swing.current += delta
    toy.rotation.z = age > 5 || reduced?.matches ? 0 : 0.63 * Math.exp(-1.2 * age) * Math.sin(6.4 * age)
  })
  return (
    <group position={[place.x, floor, place.z]} rotation-y={place.yaw} scale={place.scale}>
      <FootShadow deep />
      <primitive
        object={object}
        onClick={(event: import('@react-three/fiber').ThreeEvent<MouseEvent>) => {
          event.stopPropagation()
          if (wasDrag(event)) return
          swing.current = 0
          direct({ do: 'perform', move: 'pose' })
        }}
      />
    </group>
  )
}
