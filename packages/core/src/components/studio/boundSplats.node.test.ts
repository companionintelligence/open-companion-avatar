import { expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, PerspectiveCamera, Scene } from 'three'
import { bindSplats } from './boundSplats'
function setup() {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([-0.01, 0, 0, 0.01, 0, 0, -0.01, 0.02, 0], 3))
  const sample = [128 * 256 + 150, 128 * 256 + 100, 128 * 256 + 60, 1]
  g.setAttribute('_splat', new Float32BufferAttribute([...sample, ...sample, ...sample], 4))
  g.setIndex([0, 1, 2])
  g.morphTargetsRelative = true
  g.morphAttributes.position = [new Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3)]
  const mesh = new Mesh(g)
  const scene = new Scene()
  scene.userData.companionSplats = { version: 1 }
  scene.add(mesh)
  const camera = new PerspectiveCamera()
  camera.position.z = 1
  camera.updateMatrixWorld()
  return { mesh, scene, camera }
}
it('moves and stretches the splat with a deformed triangle and rejects a collapsed face', () => {
  const { scene, camera, mesh } = setup()
  const field = bindSplats(scene)!
  expect(field.count).toBe(1)
  let data = field.project(camera)
  expect(data[0]).toBeCloseTo(-0.01 / 3)
  expect(data[1]).toBeCloseTo(0.02 / 3)
  expect(data[2]).toBeCloseTo(-1)
  const radius = data[4]
  mesh.morphTargetInfluences![0] = 1
  data = field.project(camera)
  expect(data[0]).toBeCloseTo(0)
  expect(data[1]).toBeCloseTo(0.01)
  expect(data[4]).toBeCloseTo(1.5 * radius)
  mesh.geometry.attributes.position.setXYZ(2, -0.01, -0.01, 0)
  field.project(camera)
  expect(field.drawable.geometry.instanceCount).toBe(0)
  field.dispose()
  expect(scene.children).toEqual([mesh])
})
it('preserves the mesh when metadata or vertex data is missing or invalid', () => {
  const { scene, mesh } = setup()
  delete scene.userData.companionSplats
  expect(bindSplats(scene)).toBeUndefined()
  scene.userData.companionSplats = { version: 1 }
  mesh.geometry.attributes._splat.setX(0, NaN)
  expect(bindSplats(scene)).toBeUndefined()
})
