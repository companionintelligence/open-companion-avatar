import { readFileSync } from 'node:fs'
import { Box3, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it } from 'vitest'
import { Kit } from '../dioramas/kit'
import { SCENES } from '../scenes'
import { artifact, artifacts } from './artifacts'
import { fieldScene, hasJourney } from './episodes'

it.each(SCENES.filter(hasJourney))('fits the inspection mark in $label without modifying the cached model', async ({ id }) => {
  const path = artifacts[id]
  const bytes = readFileSync(new URL('../../../../../../..' + path, import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer,
    ''
  )
  expect(scene.getObjectByName(id)).toBeDefined()
  const { stage } = fieldScene(id)
  const [x, , z] = stage.things[0].at
  const obstacle = stage.floor.circles![0]
  const kit = new Kit()
  const releases: string[] = []
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return
    node.geometry.addEventListener('dispose', () => releases.push('geometry'))
    node.material.addEventListener('dispose', () => releases.push('finish'))
  })
  const tick = artifact(kit, id, x, z, scene)
  tick(true, 3)
  const prop = kit.root.getObjectByName('artifact-' + id)!
  const box = new Box3().setFromObject(prop)
  expect(box.min.y).toBeCloseTo(0, 1)
  expect(box.max.y).toBeGreaterThan(0.9)
  let radius = 0
  const vertex = new Vector3()
  prop.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const { position, uv, color } = node.geometry.attributes
    expect(uv.count).toBe(position.count)
    expect(color.count).toBe(position.count)
    expect(node.geometry.index!.array.every((v: number) => v < position.count)).toBe(true)
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld)
      radius = Math.max(radius, Math.hypot(vertex.x - obstacle.x, vertex.z - obstacle.z))
    }
  })
  expect(radius).toBeLessThanOrEqual(obstacle.radius)
  kit.dispose()
  expect(releases).toEqual([])
})
