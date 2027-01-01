import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { CanvasTexture } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { NeuralMount } from '../scene/avatar/NeuralMount'
import NeuralHead from '../scene/avatar/orb/bodies/NeuralHead'
import type { OrbUniforms } from '../scene/avatar/orb/orbUniforms'
import { bodyFiles, createCallMotion } from './callMotion'

// A feathered footprint under the shoes, without an additional render pass.
function shadowTexture() {
  const surface = document.createElement('canvas')
  surface.width = surface.height = 128
  const ctx = surface.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, '#0c2127b0')
  gradient.addColorStop(0.45, '#0c212758')
  gradient.addColorStop(1, '#0c212700')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return new CanvasTexture(surface)
}

interface CallBodyProps {
  source: string
  uniforms: OrbUniforms
  gesture?: 'wave'
}

/** A host browser has one caller, one rig, and one clock for the body and face. */
export default function CallBody({ source, uniforms, gesture }: CallBodyProps) {
  const { female, files } = bodyFiles(source)
  const [{ scene }, { animations }] = useLoader(GLTFLoader, files, (loader) => loader.setMeshoptDecoder(MeshoptDecoder))
  const motion = useMemo(() => createCallMotion(scene, animations), [scene, animations])
  const shadow = useMemo(shadowTexture, [])
  useEffect(() => () => motion.dispose(), [motion])
  useEffect(() => () => shadow.dispose(), [shadow])
  useFrame((_, dt) => motion.frame(dt, uniforms.portrait.value, gesture), -1)
  return (
    <>
      <hemisphereLight args={['#fff3e7', '#c9dfeb', 1.75]} />
      <directionalLight position={[-2, 3, 3]} intensity={1.25} />
      <directionalLight position={[2, 2, -2]} intensity={1.65} color="#cdeeff" />
      <primitive object={scene} />
      <NeuralMount scene={scene} female={female} source={source}>
        <NeuralHead mounted uniforms={uniforms} source={source} detail={1} />
      </NeuralMount>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[1.32, 0.94]} />
        <meshBasicMaterial map={shadow} transparent depthWrite={false} />
      </mesh>
    </>
  )
}
