import { SkinnedMesh, Texture, Vector3, type Object3D } from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, it, expect, vi } from 'vitest'
import { prepare } from './humanMask'
import { hull } from './humanHull'
import { rigHuman } from './humanRig'
import { addCaptureSprings, registerCaptureSprings } from './humanSprings'

function dispose(scene: Object3D) {
  scene.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return
    node.skeleton.dispose()
    node.geometry.dispose()
    node.material.dispose()
  })
}

function subject(height: number) {
  const width = 128,
    rows = 240
  const pixels = { width, height: rows, data: new Uint8ClampedArray(width * rows * 4) } as ImageData
  const alpha = new Uint8Array(width * rows)
  for (let i = 0; i < alpha.length; i++) {
    const x = Math.abs((i % width) - width / 2),
      y = Math.floor(i / width)
    if (y >= 10 && y < 230 && x < (y < 43 ? 12 : 21)) alpha[i] = 255
  }
  const views = prepare([{ pixels, alpha }])
  const map = new Texture()
  const root = rigHuman(hull(views, 104), map, views[0], height)
  root.traverse((n) => {
    if (n instanceof SkinnedMesh) n.material.map = null
  })
  map.dispose()
  // Pin an extra interior vertex where the panel would otherwise move.
  const top = root.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
  const p = top.geometry.attributes.position
  const pin = Array.from({ length: p.count }, (_, i) => i).find(
    (i) =>
      Math.abs(p.getX(i)) < height * 0.02 &&
      p.getZ(i) > height * 0.025 &&
      Math.abs(p.getY(i) - height * 0.55) < 0.01 * height
  )
  expect(pin).toBeDefined()
  top.userData.scanPins.push(pin)
  return root
}
afterEach(() => vi.unstubAllGlobals())
it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true]
])('keeps captured seams, face and skin intact for hair=%s and cloth=%s', async (hair, cloth) => {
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
  const height = hair ? 0.8 : 2.45
  const rig = subject(height)
  const exporter = new GLTFExporter()
  addCaptureSprings(rig, hair, cloth)
  registerCaptureSprings(exporter, rig)
  const bytes = (await exporter.parseAsync(rig, { binary: true, trs: true })) as ArrayBuffer
  const { parser, scene } = await new GLTFLoader().parseAsync(bytes, '')
  dispose(rig)
  const ext = parser.json.extensions?.VRMC_springBone
  expect(ext?.springs.length ?? 0).toBe(Number(hair) + 2 * Number(cloth))
  for (const spring of ext?.springs ?? []) {
    expect(spring.joints).toHaveLength(2)
    const [joint, tip] = spring.joints.map(({ node }: { node: number }) =>
      scene.getObjectByName(parser.json.nodes[node].name)
    )
    expect(tip.parent).toBe(joint)
    joint.rotation.z = 0.18
  }
  scene.updateMatrixWorld(true)
  for (const name of ['CapturedBody', 'Wolf3D_Outfit_Top']) {
    const isHair = name === 'CapturedBody'
    const mesh = scene.getObjectByName(name) as SkinnedMesh
    const pins = new Set(mesh.userData.scanPins)
    const { position, skinWeight } = mesh.geometry.attributes
    let moved = 0
    for (let i = 0; i < position.count; i++) {
      const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i)
      if (Math.abs(sum - 1) > 1e-6) throw Error('Invalid skin weights')
      const bind = new Vector3().fromBufferAttribute(position, i)
      const delta = bind.distanceTo(mesh.getVertexPosition(i, new Vector3())) / height
      if (!Number.isFinite(delta) || delta > 0.006) throw Error('Excessive secondary motion')
      if (delta < 1e-6) continue
      moved++
      const { y, z } = bind.divideScalar(height)
      if (pins.has(i) || (isHair ? z >= 0 || y < 0.85 || y > 0.98 : y < 0.51 || y > 0.63))
        throw Error('Moved outside selected region')
    }
    if (isHair ? hair : cloth) expect(moved).toBeGreaterThan(10)
    else expect(moved).toBe(0)
  }
  dispose(scene)
})
