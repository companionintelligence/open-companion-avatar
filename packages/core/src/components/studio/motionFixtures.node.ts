import { readFileSync } from 'node:fs'
import { type AnimationClip, BoxGeometry, MeshStandardMaterial, Texture, Vector3, type Object3D } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rigScan } from './scanRig'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { vi } from 'vitest'
import { loadGenerator } from './motionInference'
import { assemble } from './assemble'
import { start, changeFace, type Face } from './design'

const read = (file: string) => Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + file, import.meta.url)))
export const generator = loadGenerator(read('sprongmotion.wasm').buffer, [read('sprongmotion-14m-v1.gguf')])
export async function rig(face: Face) {
  const {
    gltf: { scene }
  } = await assemble(
    { ...changeFace(start, face), height: face === 'Toby' ? 70 : -55 },
    async (loader: GLTFLoader, path: string) => {
      loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
      const bytes = readFileSync(new URL('../../../../..' + path, import.meta.url))
      return loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    }
  )
  return scene
}

export function measuredRig() {
  const joints = Array.from({ length: 33 }, () => new Vector3())
  const parts = [new BoxGeometry(0.34, 0.91, 0.17).translate(0, 1.3, 0)]
  for (const side of [0, 1]) {
    const sign = side ? -1 : 1
    joints[11 + side].set(sign * 0.18, 1.44, 0)
    joints[13 + side].set(sign * 0.3, 1.2, -0.03)
    joints[15 + side].set(sign * 0.4, 0.98, 0.04)
    joints[23 + side].set(sign * 0.085, 0.9, 0)
    joints[25 + side].set(sign * (side ? 0.153 : 0.115), 0.51, -0.02)
    joints[27 + side].set(sign * 0.145, 0.1, -0.02)
    joints[31 + side].set(sign * 0.16, 0.04, 0.16)
    parts.push(new BoxGeometry(0.106, 0.09, 0.28).translate(sign * 0.145, 0.045, 0.05))
  }
  return rigScan(mergeGeometries(parts), new MeshStandardMaterial(), joints)
}

export async function reopen(source: Object3D, clip: AnimationClip) {
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    }
  )
  try {
    const bytes = await new GLTFExporter().parseAsync(source, { binary: true, trs: true, animations: [clip] })
    const reloaded = await new GLTFLoader().parseAsync(bytes as ArrayBuffer, '')
    return { scene: reloaded.scene, playback: reloaded.animations[0] }
  } finally {
    vi.unstubAllGlobals()
  }
}
