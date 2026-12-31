import { AnimationMixer, Mesh, SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { animationClips, createFabric, exportGlb, people } from './index'

beforeEach(() => {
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
})
afterEach(() => vi.unstubAllGlobals())

it('gives an ordinary GLB loader cloth playback and lets a solver take over the same file', async () => {
  const bytes = await exportGlb(
    people[4].recipe,
    'portable',
    undefined,
    (scene) => {
      // Exercise the real rig and GLB writer without a browser canvas for image encoding.
      scene.traverse((o) => {
        if (o instanceof Mesh)
          for (const m of [o.material].flat())
            m.map = m.roughnessMap = m.metalnessMap = m.normalMap = null
      })
      const take = animationClips(scene)[1]
      take.name = 'Custom turn'
      return take
    },
    10,
  )
  const { scene, animations, parser } = await new GLTFLoader().parseAsync(bytes, '')
  const mesh = scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
  expect(parser.json.extensionsRequired ?? []).not.toContain('VRMC_springBone')
  expect(parser.json.extensions.VRMC_springBone.springs.length).toBeGreaterThan(0)
  expect(scene.userData.companionClothSolver.panels[0].node).toBe(mesh.name)
  const size = mesh.morphTargetInfluences!.length
  expect(size).toBeGreaterThan(1)
  expect(size).toBeLessThanOrEqual(8)
  expect(mesh.geometry.morphAttributes.normal?.length).toBe(size)
  const mixer = new AnimationMixer(scene)
  for (const clip of animations) {
    const track = clip.tracks.find((t) => t.name === mesh.name + '.morphTargetInfluences')!
    expect(track.getValueSize()).toBe(size)
    expect(track.values.every((w) => w >= 0 && w <= 1)).toBe(true)
    expect(track.times.at(-1)).toBeCloseTo(clip.duration)
    const action = mixer.clipAction(clip).play()
    const positions = new Set<string>()
    for (let i = 0; i < 12; i++) {
      mixer.setTime((i / 12) * clip.duration)
      const active = mesh.morphTargetInfluences!.filter((w) => w > 0)
      expect(active.length).toBeLessThanOrEqual(4)
      positions.add(mesh.morphTargetInfluences!.map((w) => w.toFixed(3)).join(','))
    }
    expect(positions.size).toBeGreaterThan(1)
    action.stop()
  }
  const fabric = createFabric(scene)
  expect(fabric.count).toBe(1)
  const run = (wind: number) => {
    fabric.reset()
    for (let i = 0; i < 12; i++) fabric.update(1 / 60, wind)
    return fabric.renderSurfaces[0].proxy.geometry.attributes.position.array.slice()
  }
  const left = run(-12)
  const right = run(12)
  expect(right.some((x, i) => Math.abs(x - left[i]) > 0.0001)).toBe(true)
  fabric.dispose()
}, 45000)
