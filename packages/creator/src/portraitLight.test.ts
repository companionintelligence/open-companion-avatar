import { expect, it } from 'vitest'
import { DirectionalLight, Group, Object3D, Vector3, type WebGLRenderer } from 'three'
import { portraitLight } from './portraitLight'

it('keeps a travelling face inside the soft key and holds lighting through every orbit quadrant', () => {
  const rig = portraitLight({ shadowMap: {} } as WebGLRenderer)
  const actor = new Group()
  const eye = new Object3D()
  eye.name = 'LeftEye'
  eye.position.set(-0.03, 1.65, 0.08)
  actor.add(eye)
  actor.position.set(2, 0, -2)
  const lights = rig.group.children.filter(
    (node): node is DirectionalLight => node instanceof DirectionalLight,
  )
  expect(lights).toHaveLength(3)
  const key = lights.find((l) => l.castShadow)!
  const expected = eye.getWorldPosition(new Vector3())
  const direction = (light: DirectionalLight) =>
    light
      .getWorldPosition(new Vector3())
      .sub(light.target.getWorldPosition(new Vector3()))
      .normalize()
  rig.setup(actor, true, 0)
  const original = lights.map(direction)
  for (let step = 0; step <= 12; step++) {
    const yaw = (step * Math.PI) / 6
    rig.setup(actor, true, yaw)
    expect(key.target.getWorldPosition(new Vector3()).distanceTo(expected)).toBeLessThan(0.05)
    for (const [i, light] of lights.entries()) {
      const relative = direction(light).applyAxisAngle(new Vector3(0, 1, 0), -yaw)
      expect(relative.distanceTo(original[i])).toBeLessThan(0.00001)
    }
  }
  expect(actor.position.toArray()).toEqual([2, 0, -2])
})
