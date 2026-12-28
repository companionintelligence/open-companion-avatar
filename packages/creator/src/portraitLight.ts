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
  const key = new DirectionalLight(0xffede2, 2.38)
  const bounce = new DirectionalLight(0xd6e2ff, 0.82)
  const rim = new DirectionalLight(0xffecd9, 1.2)
  const sky = new HemisphereLight(0xfff7ee, 0xdcbeb5, 0.91)
  group.add(key, key.target, bounce, rim, sky)
  bounce.position.set(2.92, 1.58, 3.41)
  rim.position.set(1.68, 3.83, -4.5)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -0.00007
  key.shadow.normalBias = 0.00065
  key.shadow.radius = 8
  const point = new Vector3()
  function setup(root: Object3D, close: boolean) {
    const eye = root.getObjectByName('LeftEye')!
    eye.getWorldPosition(point)
    point.x = 0
    if (!close) point.y *= 0.54
    key.target.position.copy(point)
    key.position.set(-3.36, 3.58, 3.8).add(point)
    const cam = key.shadow.camera
    const radius = close ? 0.41 : 1.34
    cam.near = 3.5
    cam.far = 8
    cam.left = cam.bottom = -radius
    cam.right = cam.top = radius
    cam.updateProjectionMatrix()
    root.traverse((o) => {
      o.castShadow = o.name !== 'Brows'
      o.receiveShadow = true
    })
  }
  return { group, setup }
}
