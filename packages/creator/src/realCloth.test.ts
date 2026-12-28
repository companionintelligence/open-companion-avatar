import { expect, it, vi } from 'vitest'
import {
  Triangle,
  Ray,
  AnimationMixer,
  Mesh,
  SkinnedMesh,
  Vector3,
  Texture,
  type Object3D,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import {
  animationClips,
  createAvatar,
  createFabric,
  disposeAvatar,
  people,
  poseAvatar,
  sparseExpressions,
} from './index'
import { bakePortraitCloth } from './fabric'

function displacement(mesh: SkinnedMesh, proxy: Mesh) {
  const base = mesh.geometry.attributes.position
  const solved = proxy.geometry.attributes.position
  const a = new Vector3(),
    b = new Vector3()
  let max = 0
  for (let j = 0; j < base.count; j++) {
    mesh.applyBoneTransform(j, a.fromBufferAttribute(base, j))
    max = Math.max(max, a.distanceTo(b.fromBufferAttribute(solved, j)))
  }
  return max
}

it.each(people)(
  'drapes the fitted $name outfit without detaching its seams or altering the base skin',
  ({ recipe }) => {
    const scene = createAvatar(recipe)
    poseAvatar(scene, 0, 'walk')
    const cloth = createFabric(scene)
    expect(cloth.count).toBe(1)
    const { mesh, proxy } = cloth.renderSurfaces[0]
    expect(mesh.userData.workshopFabric.cut).toBe('portrait')
    const bind = mesh.geometry.attributes.position.array.slice()
    expect(displacement(mesh, proxy)).toBeLessThan(1e-5)
    for (let i = 1; i <= 9; i++) {
      poseAvatar(scene, i / 30, 'walk')
      cloth.update(1 / 30, 6)
    }
    const offset = displacement(mesh, proxy)
    expect(offset).toBeGreaterThan(0.002)
    expect(offset).toBeLessThan(0.075)
    expect(cloth.stats.body).toBeGreaterThan(0)
    expect(proxy.geometry.attributes.normal.array.every(Number.isFinite)).toBe(true)
    expect(mesh.geometry.attributes.position.array.every((v, i) => v === bind[i])).toBe(true)
    const seam = new Map<string, Vector3>()
    let duplicates = 0,
      error = 0
    const pos = proxy.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const key = bind.subarray(3 * i, 3 * i + 3).join()
      const value = new Vector3().fromBufferAttribute(pos, i)
      const old = seam.get(key)
      if (old) {
        duplicates++
        error = Math.max(error, old.distanceTo(value))
      } else seam.set(key, value)
    }
    expect(duplicates).toBeGreaterThan(40)
    expect(error).toBeLessThan(0.0002)
    cloth.reset()
    expect(displacement(mesh, proxy)).toBeLessThan(1e-5)
    cloth.dispose()
    expect(mesh.layers.isEnabled(0)).toBe(true)
    expect(proxy.parent).toBeNull()
    disposeAvatar(scene)
  },
)

it('covers the wrist through a stride on the fitted pinstripe cuffs', () => {
  const scene = createAvatar(people[6].recipe)
  poseAvatar(scene, 0, 'walk')
  const solver = createFabric(scene)
  const { proxy, mesh } = solver.renderSurfaces[0]
  const hand = mesh.skeleton.getBoneByName('LeftHand')!
  const wrist = new Vector3().setFromMatrixPosition(
    mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(hand)].clone().invert(),
  )
  const skin = scene.getObjectByName('Expression') as SkinnedMesh
  const origin = skin.geometry.attributes.position
  const ids = Array.from({ length: origin.count }, (_, i) => i).filter(
    (i) => origin.getX(i) > wrist.x - 0.078 && origin.getX(i) < wrist.x - 0.024,
  )
  expect(ids.length).toBeGreaterThan(20)
  const index = proxy.geometry.index!
  const triangles: number[] = []
  for (let k = 0; k < index.count; k += 3)
    if (mesh.geometry.attributes.position.getX(index.getX(k)) > wrist.x - 0.18) triangles.push(k)
  const ray = new Ray(),
    hit = new Vector3()
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  for (let frame = 0; frame < 36; frame++) {
    poseAvatar(scene, frame / 30, 'walk')
    solver.update(1 / 30, 4)
    let exposed = 0
    for (const id of ids) {
      skin.getVertexPosition(id, ray.origin)
      skin.applyBoneTransform(id, hit.set(origin.getX(id), wrist.y, wrist.z))
      ray.direction.subVectors(ray.origin, hit).normalize()
      const pos = proxy.geometry.attributes.position
      if (
        !triangles.some((k) =>
          ray.intersectTriangle(
            a.fromBufferAttribute(pos, index.getX(k)),
            b.fromBufferAttribute(pos, index.getX(k + 1)),
            c.fromBufferAttribute(pos, index.getX(k + 2)),
            false,
            hit,
          ),
        )
      )
        exposed++
    }
    expect(exposed, 'frame ' + frame).toBe(0)
  }
  solver.dispose()
  disposeAvatar(scene)
})

// Check the under-skirt skin samples against the actual triangles rather
// than only measuring particle travel. A tight fitted skirt previously let
// the front of each thigh appear through the fabric during a stride.
function thighCoverage(scene: Object3D, skirt: Mesh) {
  const skin = scene.getObjectByName('Expression') as SkinnedMesh
  const p = skin.geometry.attributes.position
  const g = skirt.geometry
  const index = g.index!
  const pos = g.attributes.position
  const test = new Ray(new Vector3(), new Vector3(0, 0, 1))
  const hit = new Vector3()
  const tris: Triangle[] = []
  for (let i = 0; i < index.count; i += 3) {
    const tri = new Triangle()
    for (const [k, point] of [tri.a, tri.b, tri.c].entries()) {
      const j = index.getX(i + k)
      if (skirt instanceof SkinnedMesh) skirt.getVertexPosition(j, point)
      else point.fromBufferAttribute(pos, j)
    }
    if (Math.min(tri.a.y, tri.b.y, tri.c.y) < 0.85) tris.push(tri)
  }
  let exposed = 0,
    checked = 0
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    if (y < 0.57 || y > 0.68 || p.getZ(i) < 0.09) continue
    skin.getVertexPosition(i, test.origin)
    checked++
    if (!tris.some((t) => test.intersectTriangle(t.a, t.b, t.c, false, hit))) exposed++
  }
  expect(checked).toBeGreaterThan(20)
  return exposed
}
it('keeps the skirt over both thighs at rest and through a full step', () => {
  const scene = createAvatar(people[2].recipe)
  poseAvatar(scene, 0, 'idle')
  const fabric = createFabric(scene)
  const { mesh, proxy } = fabric.renderSurfaces[0]
  expect(thighCoverage(scene, mesh)).toBe(0)
  for (let i = 0; i <= 36; i++) {
    poseAvatar(scene, i / 30, 'walk')
    fabric.update(1 / 30, 4)
    expect(thighCoverage(scene, proxy), 'frame ' + i).toBe(0)
  }
  fabric.dispose()
  disposeAvatar(scene)
})

it('round trips baked cloth, restarts from the unmodified garment under a new motion and can change wind', async () => {
  const scene = createAvatar(people[2].recipe)
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.material.map = null
      o.material.roughnessMap = null
    }
  })
  vi.stubGlobal(
    'FileReader',
    class {
      result?: ArrayBuffer
      onloadend?: () => void
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer()
        this.onloadend?.()
      }
    },
  )
  try {
    const clips = animationClips(scene)
    await bakePortraitCloth(scene, clips)
    // Calling the exporter again must leave earlier cloth keys intact.
    await bakePortraitCloth(scene, clips)
    const exporter = new GLTFExporter()
    sparseExpressions(exporter)
    const bytes = (await exporter.parseAsync(scene, {
      binary: true,
      trs: true,
      animations: clips,
    })) as ArrayBuffer
    const parsed = await new GLTFLoader()
      .register(() => ({ name: 'SKIP', loadTexture: async () => new Texture() }))
      .parseAsync(bytes, '')
    const mesh = parsed.scene.getObjectByName('Wardrobe') as SkinnedMesh
    expect(mesh.geometry.morphAttributes.position!.length).toBeGreaterThan(30)
    const mixer = new AnimationMixer(parsed.scene)
    for (const clip of parsed.animations) {
      const tracks = clip.tracks.filter((t) => t.name === 'Wardrobe.morphTargetInfluences')
      expect(tracks).toHaveLength(1)
      const action = mixer.clipAction(clip).play()
      mixer.setTime(0.39)
      expect(mesh.morphTargetInfluences!.reduce((s, w) => s + w, 0)).toBeCloseTo(1)
      action.stop()
    }
    const walk = mixer.clipAction(parsed.animations[2]).play()
    for (let i = 0; i < 36; i++) {
      mixer.setTime(i / 30)
      parsed.scene.updateMatrixWorld(true)
      expect(thighCoverage(parsed.scene, mesh), 'baked walk ' + i).toBe(0)
    }
    walk.stop()
    const solver = createFabric(parsed.scene)
    expect(solver.count).toBe(1)
    const proxy = solver.renderSurfaces[0].proxy
    const spine = parsed.scene.getObjectByName('Spine1')!
    const perform = (wind: number) => {
      spine.rotation.x = 0
      solver.reset()
      for (let i = 1; i <= 12; i++) {
        spine.rotation.x = 0.19 * Math.sin(i * 0.15)
        solver.update(1 / 30, wind)
      }
      return proxy.geometry.attributes.position.array.slice()
    }
    const calm = perform(0),
      gust = perform(14)
    expect(calm.some((v, i) => Math.abs(v - gust[i]) > 0.002)).toBe(true)
    solver.dispose()
    const denim = createFabric(parsed.scene, 'Denim')
    spine.rotation.x = 0
    denim.reset()
    for (let i = 1; i <= 12; i++) {
      spine.rotation.x = 0.19 * Math.sin(i * 0.15)
      denim.update(1 / 30, 14)
    }
    expect(
      denim.renderSurfaces[0].proxy.geometry.attributes.position.array.some(
        (v, i) => Math.abs(v - gust[i]) > 0.002,
      ),
    ).toBe(true)
    denim.dispose()
  } finally {
    vi.unstubAllGlobals()
    disposeAvatar(scene)
  }
}, 20000)
