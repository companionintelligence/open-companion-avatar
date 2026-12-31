import {
  Box3,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Texture,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { inspectSnapHead, maxHeadBytes } from './snapHead.mjs'

// Static reference viewer. Loading a mesh never executes project files, calls
// SnapHead, replaces the rig, or persists the source model or its textures.
export async function studyHead(file: File, renderer: WebGLRenderer, scene: Scene) {
  if (file.size > maxHeadBytes || file.size < 28)
    throw Error('Choose a standalone SnapHead GLB up to 64 MiB.')
  const bytes = await file.arrayBuffer()
  const { vertices, triangles } = inspectSnapHead(bytes)
  let textureError = false
  const urls = new Set<string>()
  const manager = new LoadingManager().setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw Error('External files are disabled.')
    urls.add(url)
    return url
  })
  manager.onError = () => {
    textureError = true
  }
  const { scene: head } = await new GLTFLoader(manager).parseAsync(bytes, '').finally(() => {
    for (const url of urls) URL.revokeObjectURL(url)
  })
  const clay = new MeshStandardMaterial({ color: 0xc5b6a1, roughness: 0.77 })
  const size = 440,
    canvas = document.createElement('canvas')
  canvas.width = 3 * size
  canvas.height = 2 * size
  const ctx = canvas.getContext('2d')!
  const visible = scene.children.filter((o) => o.visible && o.userData.labActor)
  const shadows = renderer.shadowMap.enabled
  const original = scene.overrideMaterial
  const previous = renderer.getSize(new Vector2())
  try {
    if (textureError || !ctx) throw Error('Unable to decode this reference.')
    visible.forEach((o) => (o.visible = false))
    scene.add(head)
    const bounds = new Box3().setFromObject(head, true)
    const center = bounds.getCenter(new Vector3())
    const extent = bounds.getSize(new Vector3())
    const d = Math.max(extent.x, extent.y, extent.z) * 0.56
    if (!Number.isFinite(d) || d < 0.001) throw Error('Invalid head dimensions.')
    const camera = new OrthographicCamera(-d, d, d, -d, 0.001, 10 * d)
    renderer.shadowMap.enabled = false
    renderer.setSize(size, size, false)
    for (let row = 0; row < 2; row++) {
      scene.overrideMaterial = row ? clay : null
      for (const [i, a] of [0, 0.68, 1.52].entries()) {
        ctx.fillStyle = row ? '#c7c4ba' : '#8c908c'
        ctx.fillRect(i * size, row * size, size, size)
        camera.position
          .set(Math.sin(a), 0, Math.cos(a))
          .multiplyScalar(5 * d)
          .add(center)
        camera.lookAt(center)
        renderer.render(scene, camera)
        ctx.drawImage(renderer.domElement, i * size, row * size, size, size)
      }
    }
    return { canvas, vertices, triangles }
  } finally {
    scene.overrideMaterial = original
    renderer.shadowMap.enabled = shadows
    scene.remove(head)
    visible.forEach((o) => (o.visible = true))
    renderer.setSize(previous.x, previous.y, false)
    const maps = new Set<Texture>()
    head.traverse((o) => {
      if (!(o instanceof Mesh)) return
      o.geometry.dispose()
      for (const mat of [o.material].flat()) {
        for (const prop of Object.values(mat)) if (prop instanceof Texture) maps.add(prop)
        mat.dispose()
      }
    })
    for (const map of maps) {
      map.dispose()
      if (typeof ImageBitmap !== 'undefined' && map.image instanceof ImageBitmap) map.image.close()
    }
    clay.dispose()
  }
}
