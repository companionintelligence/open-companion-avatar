import {
  Bone,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Scene,
  SkinnedMesh,
  WebGLRenderer,
  type Material,
  type Skeleton
} from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'

const expressions = ['Neutral', 'Blink', 'Smile', 'Jaw']
const tile = 384,
  pad = 32,
  gutter = 10,
  top = 112
const span = 4 * tile + 3 * gutter

/** Duplicate transforms, rig state and materials. Geometry and texture data stay shared, read only. */
function snapshot(source: Object3D, materials: Material[], skeletons: Set<Skeleton>) {
  const model = clone(source)
  const copy = (material: Material) => {
    const local = material.clone()
    materials.push(local)
    return local
  }
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.material = Array.isArray(object.material) ? object.material.map(copy) : copy(object.material)
    if (object instanceof SkinnedMesh) skeletons.add(object.skeleton)
    object.frustumCulled = false
  })
  for (const skeleton of skeletons) skeleton.pose()
  model.traverse((object) => {
    if (object instanceof Bone && object.userData.portraitRest) {
      const { x, y, z } = object.userData.portraitRest
      if ([x, y, z].every(Number.isFinite)) object.position.set(x, y, z)
    }
  })
  return model
}

function expression(head: Object3D, name: string) {
  head.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const values = node.morphTargetInfluences
    if (values && node.morphTargetDictionary) {
      values.fill(0)
      const index = node.morphTargetDictionary[name]
      if (index !== undefined) values[index] = 1
    }
    if (node.material.name === 'smile_folds') node.material.opacity = name === 'smile' ? 1 : 0
  })
}

/** Fixed camera intrinsics and lighting make a new head or hair fit easy to compare. */
export async function portraitSheet(
  head: Object3D,
  hair?: Object3D,
  signal?: AbortSignal,
  alternate = false
): Promise<Blob> {
  const angles = alternate ? [0, -38, -65, -90] : [0, 38, 80, 180]
  const page = document.createElement('canvas')
  page.width = span + 2 * pad
  page.height = top + span + pad
  const ctx = page.getContext('2d')
  if (!ctx) throw Error('The device could not prepare a portrait sheet.')
  ctx.fillStyle = '#0e2429'
  ctx.fillRect(0, 0, page.width, page.height)
  ctx.fillStyle = '#f0faf9'
  ctx.font = '600 37px system-ui, sans-serif'
  ctx.fillText('Portrait study', pad, 64)
  ctx.fillStyle = '#90d6c7'
  ctx.font = '600 18px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText('COMPANION AVATAR  /  STUDIO', page.width - pad, 43)
  ctx.fillStyle = '#c4d4d6'
  ctx.font = '19px system-ui, sans-serif'
  ctx.fillText(
    [hair ? 'Head and hair' : 'Head', alternate ? 'Side light' : 'Studio light', 'Rest pose'].join('  ·  '),
    page.width - pad,
    73
  )
  ctx.textAlign = 'left'

  const scene = new Scene()
  scene.background = new Color(0x61787b)
  const key = new DirectionalLight(0xfffbf3, 1.9)
  const rim = new DirectionalLight(0xc8f1ff, 2.4)
  if (alternate) {
    key.position.set(-4, 2, 1)
    rim.position.set(3, 2, -2)
  } else {
    key.position.set(2, 3, 5)
    rim.position.set(-3, 1, -2)
  }
  scene.add(key, rim, new HemisphereLight(0xffffff, 0xdbc6b5, 1.55))
  const camera = new PerspectiveCamera(25, 1, 0.01, 5)
  camera.position.set(0, 0.013, 0.785)
  camera.lookAt(0, 0.01, -0.02)
  const renderer = new WebGLRenderer({ antialias: true, alpha: false })
  const materials: Material[] = []
  const skeletons = new Set<Skeleton>()
  try {
    renderer.setSize(tile, tile)
    const portrait = snapshot(head, materials, skeletons)
    const turntable = new Object3D()
    turntable.add(portrait)
    if (hair) turntable.add(snapshot(hair, materials, skeletons))
    scene.add(turntable)
    for (const [row, pose] of expressions.entries()) {
      expression(portrait, pose.toLowerCase())
      for (const [column, angle] of angles.entries()) {
        if (signal?.aborted) throw Error('Portrait study cancelled.')
        turntable.rotation.y = (-angle * Math.PI) / 180
        renderer.render(scene, camera)
        if (renderer.getContext().isContextLost())
          throw Error('The portrait renderer stopped. Try reduced hair.')
        const x = pad + column * (tile + gutter)
        const y = top + row * (tile + gutter)
        ctx.drawImage(renderer.domElement, x, y)
        ctx.fillStyle = '#0e2429df'
        ctx.fillRect(x, y + tile - 38, tile, 38)
        ctx.fillStyle = '#f0faf9'
        ctx.font = '600 17px system-ui, sans-serif'
        ctx.fillText(pose, x + 14, y + tile - 13)
        ctx.fillStyle = '#a0e0d3'
        ctx.textAlign = 'right'
        ctx.fillText(angle + '°', x + tile - 14, y + tile - 13)
        ctx.textAlign = 'left'
        // Yield between views so the live actor can continue responding.
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
    }
    return await new Promise<Blob>((resolve, reject) =>
      page.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(Error('Could not save this portrait sheet.'))
      }, 'image/png')
    )
  } finally {
    for (const material of materials) material.dispose()
    for (const skeleton of skeletons) skeleton.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    page.width = page.height = 0
  }
}
