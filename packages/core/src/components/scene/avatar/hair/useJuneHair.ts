import { useSimpleStore } from '@hexafield/simple-store/react'
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import {
  DoubleSide,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type Object3D
} from 'three'
import { JUNE } from '../AvatarOptions'
import { JuneHair } from './style'
import { hideTie, rest } from './fit'
import { decodeLocks, makeMotion } from './motion'

const urls = {
  bob: new URL('./bob.bin', import.meta.url).href,
  pony: new URL('./pony.bin', import.meta.url).href,
  waves: new URL('./waves.bin', import.meta.url).href
}

export function useJuneHair(scene: Object3D | undefined, source: string) {
  const [{ style, breeze }] = useSimpleStore(JuneHair)
  const tick = useRef<((dt: number, wind: boolean) => void) | null>(null)
  useEffect(() => {
    if (!scene || source !== JUNE || style === 'original') return
    const head = scene.getObjectByName('Bip01_Head')
    if (!head) return
    const clavicles = ['L', 'R']
      .map((side) => scene.getObjectByName('Bip01_' + side + '_Clavicle'))
      .filter((v): v is Object3D => !!v)
    const shoulders = clavicles.map(() => new Vector3())
    const inverse = new Matrix4()
    const across = new Vector3()
    let release: (() => void) | undefined
    const request = new AbortController()
    async function fit(root: Object3D, joint: Object3D, src: string) {
      const response = await fetch(src, { signal: request.signal })
      if (!response.ok) throw Error('Hair unavailable')
      const data = await response.arrayBuffer()
      if (request.signal.aborted) return
      const map = await new TextureLoader().loadAsync(new URL('./silk.png', import.meta.url).href)
      if (request.signal.aborted) {
        map.dispose()
        return
      }
      map.flipY = false
      map.colorSpace = SRGBColorSpace
      const locks = decodeLocks(data)
      const mat = new MeshPhysicalMaterial({
        map,
        roughness: 0.72,
        specularIntensity: 0.25,
        sheen: 0.16,
        sheenRoughness: 0.67,
        sheenColor: 0x99523b,
        alphaTest: 0.3,
        side: DoubleSide
      })
      const hair = new Mesh(locks.geometry, mat)
      const move = makeMotion(locks)
      const cleanup = () => {
        hair.removeFromParent()
        map.dispose()
        mat.dispose()
        locks.geometry.dispose()
      }
      release = cleanup
      const restore = hideTie(root, joint)
      release = () => {
        restore()
        cleanup()
      }
      hair.name = 'June / ' + style
      hair.quaternion.copy(rest).invert()
      hair.frustumCulled = false
      joint.add(hair)
      const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
      tick.current = (dt, wind) => {
        hair.updateWorldMatrix(true, false)
        inverse.copy(hair.matrixWorld).invert()
        for (let i = 0; i < clavicles.length; i++) {
          clavicles[i].getWorldPosition(shoulders[i]).applyMatrix4(inverse)
        }
        if (shoulders.length === 2) {
          // Shoulder line follows the blazer even when the head looks away from the torso.
          across.subVectors(shoulders[0], shoulders[1]).setLength(0.064)
          shoulders[0].add(across).y -= 0.011
          shoulders[1].sub(across).y -= 0.011
        }
        move(hair.matrixWorld, dt, wind, shoulders, reduce?.matches)
      }
    }
    void fit(scene, head, urls[style]).catch((error) => {
      if (request.signal.aborted) return
      release?.()
      release = undefined
      console.warn('June hair unavailable', error)
      JuneHair.set((s) => ({ ...s, style: 'original', unavailable: true }))
    })
    return () => {
      request.abort()
      tick.current = null
      release?.()
    }
  }, [scene, source, style])
  useFrame((_, delta) => tick.current?.(delta, breeze))
}
