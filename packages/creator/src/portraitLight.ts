import {
  DirectionalLight,
  Group,
  HemisphereLight,
  PCFShadowMap,
  Vector3,
  type WebGLRenderer,
  type Object3D,
} from 'three'

export function portraitLight(renderer: WebGLRenderer) {
  const group = new Group()
  renderer.shadowMap.type = PCFShadowMap
  const key = new DirectionalLight(0xfff0e6, 2.25)
  const bounce = new DirectionalLight(0xe2edff, 1.01)
  const rim = new DirectionalLight(0xfff5ed, 1.06)
  const sky = new HemisphereLight(0xf4f8ff, 0xead6cb, 1.0)
  group.add(key, key.target, bounce, rim, sky)
  // All three lamps orbit the same focus. Rotating a turntable by moving
  // the camera keeps the exposure stable without disturbing cloth inertia.
  bounce.target = rim.target = key.target
  key.position.set(-3.12, 3.16, 4.36)
  bounce.position.set(3.4, 0.96, 3.65)
  rim.position.set(1.68, 3.83, -4.5)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -0.00007
  key.shadow.normalBias = 0.00065
  key.shadow.intensity = 0.84
  const point = new Vector3()
  function setup(root: Object3D, close: boolean, yaw = 0) {
    const eye = root.getObjectByName('LeftEye')
    if (eye) eye.getWorldPosition(point)
    else point.set(0, 1.6, 0).applyMatrix4(root.matrixWorld)
    if (!close) point.y *= 0.54
    group.position.copy(point)
    group.rotation.y = yaw
    const cam = key.shadow.camera
    const radius = close ? 0.41 : 1.34
    // Scale the penumbra with the orthographic frustum. A fixed texel
    // radius cast broad speckled shadows when switching to full body.
    key.shadow.radius = (0.0041 * 1024) / radius
    cam.near = 3.5
    cam.far = 8
    cam.left = cam.bottom = -radius
    cam.right = cam.top = radius
    cam.updateProjectionMatrix()
    root.traverse((o) => {
      o.castShadow = o.name !== 'Brows' && o.name !== 'Lashes'
      o.receiveShadow = true
    })
  }
  return { group, setup }
}
