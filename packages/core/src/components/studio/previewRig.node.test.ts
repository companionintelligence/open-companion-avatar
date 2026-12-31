import { readFileSync } from 'node:fs'
import { starter } from '@ci-avatar/creator/recipes'
import {
  AnimationClip,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Scene,
  Texture,
  Vector3,
  VectorKeyframeTrack,
  type SkinnedMesh,
  type PerspectiveCamera
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { freeModel } from '../scene/avatar/modelMemory'
import * as clipFiles from '../scene/avatar/clipFiles'
import { openRig } from './importRig'
import { loadGenerator } from './motionInference'
import { assemble } from './assemble'
import { bakeCloth } from './bakeCloth'
import { start, changeFace, fromRecipe } from './design'
import { prepareExport } from './exportModel'
import { createPreview, type Pose } from './preview'
import { openPreviewRig, openRigTake } from './previewRig'

// Exercise the Studio playback loop with real GLBs and an animation mixer.
// Only the final GPU draw and facial texture upload need a browser.
let render: (time: number) => void
let scene: Scene, camera: PerspectiveCamera
vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three')>()),
  WebGLRenderer: class {
    shadowMap = { enabled: false }
    setAnimationLoop(tick: typeof render) {
      render = tick
    }
    render(s: Scene, c: PerspectiveCamera) {
      scene = s
      camera = c
      s.updateMatrixWorld(true)
    }
    dispose() {}
  }
}))
vi.mock('../scene/avatar/faceShapes', () => ({ packFaceShapes: vi.fn() }))

async function encode(root: Scene, animations: AnimationClip[]) {
  const bytes = await new GLTFExporter().parseAsync(root, { binary: true, trs: true, animations })
  return new File([bytes as ArrayBuffer], 'local.glb')
}
const path = (name: string, y: number, x: number) =>
  new AnimationClip('Shift', 0.5, [new VectorKeyframeTrack(name + '.position', [0, 0.5], [0, y, 0, x, y, 0])])
async function studioFile() {
  const design = { ...changeFace(start, 'Toby'), height: 70, cape: true, fabric: 'Silk' as const, breeze: 72 }
  const { gltf } = await assemble(design, async (loader, file) => {
    loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) }))
    return loader.parseAsync(
      Uint8Array.from(readFileSync(new URL('../../../../..' + file, import.meta.url))).buffer,
      ''
    )
  })
  const root = new Scene()
  root.add(gltf.scene)
  try {
    root.traverse((o) => {
      if (o instanceof Mesh) o.material = new MeshStandardMaterial()
    })
    const y = root.getObjectByName('Hips')!.position.y
    const clip = await bakeCloth(root, design, path('Hips', y, 0.4))
    prepareExport(root, design)
    return await encode(root, [clip])
  } finally {
    freeModel(root)
  }
}
async function extraFile() {
  const root = new Scene(),
    hips = new Object3D()
  hips.name = 'mixamorigHips'
  hips.position.y = 1
  root.add(hips)
  const ignored = new AnimationClip('Scale', 0.5, [
    new VectorKeyframeTrack(hips.name + '.scale', [0, 0.5], [1, 1, 1, 2, 2, 2])
  ])
  return encode(root, [ignored, path(hips.name, 1, -0.4)])
}

describe('Studio preview for reopened GLBs and Workshop characters', () => {
  let rig: File, other: File
  beforeAll(async () => {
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
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    )
    vi.stubGlobal('document', { hidden: false })
    vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => draw(0))
    rig = await studioFile()
    other = await extraFile()
  }, 30000)
  afterAll(() => vi.unstubAllGlobals())

  it.each(['dragon', 'stag', 'cat'] as const)(
    'frames %s ears and horns in the saved portrait and body preview',
    async (family) => {
      const canvas = { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as HTMLCanvasElement
      const report = vi.fn()
      const preview = createPreview(canvas, report, vi.fn())
      const design = fromRecipe({ ...starter(family), headSize: 100, earSize: 100, height: 100 })
      const pose: Pose = { yaw: 0, view: 'Face', paused: false, action: 'Wave', expression: 'Smile' }
      try {
        await preview.update(design, pose)
        expect(report).toHaveBeenLastCalledWith('')
        render(0)
        const face = scene.getObjectByName('Face') as SkinnedMesh
        const v = new Vector3()
        let time = 0
        for (const [view, aspect] of [
          ['Face', 16 / 9],
          ['Body', 16 / 9],
          ['Body', 0.45]
        ] as const) {
          camera.aspect = aspect
          await preview.update(design, { ...pose, view })
          // Saved portraits crop the centre of the full view to a 4:5 image.
          const crop = view === 'Face' ? camera.aspect / 0.8 : 1
          let extent = 0
          for (let tick = 1; tick <= 35; tick++) {
            render((time += 80))
            camera.updateMatrixWorld()
            for (let i = 0; i < face.geometry.attributes.position.count; i += 4) {
              face.getVertexPosition(i, v).applyMatrix4(face.matrixWorld).project(camera)
              extent = Math.max(extent, Math.abs(v.x) * crop, Math.abs(v.y), Math.abs(v.z))
            }
          }
          expect(extent, view + ' aspect ' + aspect).toBeLessThan(1)
        }
      } finally {
        preview.dispose()
      }
    }
  )

  it('keeps the rig settings, removes recorded cloth and fits the first compatible external clip', async () => {
    const { gltf, live, scale, embedded } = await openPreviewRig(rig)
    try {
      expect(live.settings).toEqual({ face: 'Toby', fabric: 'Silk', breeze: 72 })
      expect(scale).toBeCloseTo(1.07)
      expect(embedded?.tracks.some((track) => track.name.includes('morphTargetInfluences'))).toBe(false)
      expect(embedded?.tracks.find((track) => track.name === 'Hips.position')?.values[3]).toBeCloseTo(0.4)
      const bound = await openRigTake(other, gltf.scene)
      expect(bound.tracks.map((track) => track.name)).toEqual(['Hips.position'])
      const y = gltf.scene.getObjectByName('Hips')!.position.y
      expect(bound.tracks[0].values[3]).toBeCloseTo(-0.4 * y)
    } finally {
      freeModel(gltf.scene)
    }
  })

  it('switches the reopened rig between built-in and locally generated movement', async () => {
    const load = vi
      .spyOn(clipFiles, 'loadClipFile')
      .mockImplementation(async (path) =>
        openRig(
          new File([Uint8Array.from(readFileSync(new URL('../../../../..' + path, import.meta.url)))], 'motion.glb')
        )
      )
    const canvas = { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as HTMLCanvasElement
    const report = vi.fn()
    const preview = createPreview(canvas, report, vi.fn())
    const pose: Pose = { rig, yaw: 0, view: 'Body', paused: false, action: 'Wave', expression: 'Neutral' }
    try {
      await preview.update(start, pose)
      expect(report).toHaveBeenLastCalledWith('')
      render(0)
      const hips = scene.getObjectByName('Hips')!
      const read = (name: string) =>
        Uint8Array.from(readFileSync(new URL('../../../studio-assets/' + name, import.meta.url)))
      const generate = await loadGenerator(read('sprongmotion.wasm').buffer, [read('sprongmotion-14m-v1.gguf')])
      const generated = generate({ prompt: 'walk forward 1 m for 2s', seed: 73, seconds: 2 })
      await preview.update(start, { ...pose, generated, action: 'Idle' })
      expect(report).toHaveBeenLastCalledWith('')
      const initial = hips.getWorldPosition(new Vector3()).setY(0)
      for (let i = 1; i <= 39; i++) render(i * 50)
      expect(hips.getWorldPosition(new Vector3()).setY(0).distanceTo(initial)).toBeCloseTo(1, 4)
      expect(load).toHaveBeenCalledTimes(1)
      expect(scene.getObjectByName('Hips')).toBe(hips)
    } finally {
      preview.dispose()
      load.mockRestore()
    }
  }, 30000)

  it('follows the hips, resimulates clothing for a new clip and ignores obsolete loads', async () => {
    const canvas = { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as HTMLCanvasElement
    const report = vi.fn()
    const preview = createPreview(canvas, report, vi.fn())
    const pose: Pose = {
      rig,
      take: 'embedded',
      yaw: 0,
      view: 'Body',
      paused: false,
      action: 'Idle',
      expression: 'Neutral'
    }
    try {
      await preview.update(start, pose)
      expect(report).toHaveBeenLastCalledWith('')
      render(0)
      const point = () => scene.getObjectByName('Hips')!.getWorldPosition(new Vector3())
      const cape = scene.getObjectByName('Studio_Cape') as SkinnedMesh
      const vertices = cape.geometry.attributes.position.array
      const rest = vertices.slice()
      for (let i = 1; i <= 6; i++) render(40 * i)
      expect(point().x).toBeGreaterThan(0.15)
      expect(camera.position.x).toBeCloseTo(point().x)
      expect(vertices.some((v, i) => Math.abs(v - rest[i]) > 0.001)).toBe(true)
      const first = vertices.slice()
      await preview.update({ ...start, height: -80, fabric: 'Off' }, { ...pose, take: other })
      expect(report).toHaveBeenLastCalledWith('')
      expect(vertices).toEqual(rest)
      for (let i = 7; i <= 12; i++) render(40 * i)
      expect(point().x).toBeLessThan(-0.12)
      expect(camera.position.x).toBeCloseTo(point().x)
      expect(vertices.some((v, i) => Math.abs(v - first[i]) > 0.001)).toBe(true)
      expect(vertices.some((v, i) => Math.abs(v - rest[i]) > 0.001)).toBe(true)
      const invalid = new File(['broken'], 'bad.glb')
      await preview.update(start, { ...pose, take: invalid })
      expect(report).toHaveBeenLastCalledWith(expect.stringMatching(/compatible/), true)
      const pending = preview.update(start, { ...pose, take: other })
      await preview.update(start, pose)
      await pending
      render(520)
      expect(point().x).toBeGreaterThan(0)
      expect(report).toHaveBeenLastCalledWith('')
      const release = vi.spyOn(cape.geometry, 'dispose')
      await preview.update(start, { ...pose, rig: invalid })
      expect(release).toHaveBeenCalled()
      expect(report).toHaveBeenLastCalledWith(expect.stringMatching(/Studio/), true)
    } finally {
      preview.dispose()
    }
  }, 30000)
})
