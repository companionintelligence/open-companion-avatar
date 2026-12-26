import { Mesh, Raycaster, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { fieldScene, hasJourney } from '../environment/live/episodes'
import { SCENES, sceneFor, type SceneSpec } from '../environment/scenes'
import { walkFloor } from './walkFloor'

function floor({ stage, floorHeight }: SceneSpec) {
  const geometry = walkFloor(stage, floorHeight)
  const mesh = new Mesh(geometry)
  return {
    triangles: (geometry.index?.count ?? geometry.attributes.position.count) / 3,
    down: (x: number, z: number) =>
      new Raycaster(new Vector3(x, 10, z), new Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point,
    // A tap from eye height would overshoot an uphill target on a flat picking plane.
    miss: (x: number, z: number) => {
      const target = new Vector3(x, floorHeight?.(x, z) ?? 0, z)
      const eye = target.clone().add(new Vector3(0.4, 1.65, 3))
      const ray = new Raycaster(eye, target.clone().sub(eye).normalize())
      return ray.intersectObject(mesh)[0]?.point.distanceTo(target) ?? Infinity
    }
  }
}

it.each(['kitchen', 'star-ferry', 'tidewatch'] as const)('keeps the flat floor of %s small', (id) => {
  const scene = sceneFor(id)
  const surface = floor(scene)
  expect(surface.triangles).toBe(scene.stage.floor.bounds[0].length - 2)
  const { x, z } = scene.stage.start
  expect(surface.miss(x, z)).toBeLessThan(0.001)
})

it.each(SCENES.filter(hasJourney))('picks the walk uphill in $label from an oblique view', ({ id }) => {
  const surface = floor(fieldScene(id))
  expect(surface.triangles).toBeLessThan(2048)
  for (const x of [-8, 0, 8]) {
    for (const z of [2, -3.7, -6, -8.6, -13]) {
      expect(surface.miss(x, z)).toBeLessThan(0.035)
    }
  }
})

it.each(['cinder-gate', 'aurora-post', 'storm-orchard'] as const)(
  'follows the rising trail in %s and leaves its concave cutout untappable',
  (id) => {
    const home = sceneFor(id)
    const surface = floor(home)
    const [bench] = home.stage.seats
    expect(surface.miss(bench.x, bench.z + 0.8)).toBeLessThan(0.04)
    expect(surface.down(0, -10)).toBeUndefined()
  }
)

it('picks the ice basin below the opening level', () => {
  const home = sceneFor('aurora-post')
  const y = floor(home).down(3, -1.7)!.y
  expect(y).toBeLessThan(-0.15)
  expect(Math.abs(y - home.floorHeight!(3, -1.7))).toBeLessThan(0.025)
})
