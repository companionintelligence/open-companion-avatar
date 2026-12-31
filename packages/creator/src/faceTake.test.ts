import { AnimationMixer, Mesh, Vector3, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import { createAvatar, disposeAvatar, people, poseHumanFace, exportGlb } from './index'
import { faceTake } from './faceTake'

const value = (root: Object3D, name: string, key: string) => {
  const mesh = root.getObjectByName(name) as Mesh
  return mesh.morphTargetInfluences![mesh.morphTargetDictionary![key]]
}
it('resets the full measured face and limits incompatible expressions without altering input', () => {
  const scene = createAvatar(people[0].recipe)
  try {
    const input = {
      eyeBlinkLeft: 1,
      eyeWideLeft: 0.87,
      eyeLookOutLeft: 0.91,
      browInnerUp: 0.82,
      jawOpen: 1,
      mouthClose: 1,
      viseme_I: 1,
      viseme_aa: 0.8,
    }
    poseHumanFace(scene, input)
    expect(input.jawOpen).toBe(1)
    expect(value(scene, 'Eyes', 'eyeLookOutLeft')).toBe(0)
    expect(value(scene, 'Lashes', 'eyeBlinkLeft')).toBe(1)
    expect(value(scene, 'Expression', 'eyeWideLeft')).toBe(0)
    expect(value(scene, 'Brows', 'browInnerUp')).toBe(0.82)
    expect(value(scene, 'Mouth', 'jawOpen')).toBe(0)
    expect(
      value(scene, 'Expression', 'viseme_I') + value(scene, 'Expression', 'viseme_aa'),
    ).toBeCloseTo(1)
    poseHumanFace(scene, 'Neutral')
    for (const key of ['Expression', 'Eyes', 'Lashes', 'Brows', 'Mouth'])
      expect(
        (scene.getObjectByName(key) as Mesh).morphTargetInfluences!.every((v) => v === 0),
      ).toBe(true)
    for (const [frames, fps] of [
      [1, 24],
      [2, 0],
      [2, 65],
      [310, 5],
    ])
      expect(() => faceTake(scene, Array(frames).fill({ jawOpen: 0.35 }), fps)).toThrow()
    expect(() => faceTake(scene, [{ yaw: NaN }, {}], 24)).toThrow()
  } finally {
    disposeAvatar(scene)
  }
})

it.each([2, 4.018])('replays %s seconds of head and face capture on a relaxed body in an exported GLB', async (seconds) => {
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
    const frameCount = Math.round(seconds * 24)
    const fps = frameCount / seconds
    const frames = Array.from({ length: frameCount }, (_, i) => ({
      yaw: i === 6 ? 1.3 : i >= 20 ? 0.36 : 0,
      pitch: i >= 20 ? 0.15 : 0,
      roll: 0,
      eyeBlinkLeft: i >= 10 && i <= 13 ? 1 : 0,
      eyeBlinkRight: 0.1,
      jawOpen: i >= 14 && i <= 30 ? 0.58 : 0,
      browInnerUp: i >= 20 ? 0.65 : 0,
      mouthSmileLeft: i >= 22 ? 0.61 : 0,
      eyeLookOutLeft: i >= 20 ? 0.4 : 0,
      eyeLookInRight: i >= 20 ? 0.4 : 0,
      _neutral: 0,
    }))
    const recipe = people[0].recipe
    const bytes = await exportGlb(recipe, 'live', undefined, (root) => {
      // Node has no image encoder. Keep the real geometry, materials and tracks.
      root.traverse((o) => {
        if (o instanceof Mesh)
          for (const m of [o.material].flat()) {
            m.map?.dispose()
            m.map = null
          }
      })
      return faceTake(root, frames, fps)
    })
    const { scene, animations } = await new GLTFLoader().parseAsync(bytes, '')
    expect(scene.userData.companionCloth).toMatchObject({ version: 1, breeze: 20 })
    const solver = scene.userData.companionClothSolver
    expect(solver.panels[0].node).toBe('Wolf3D_Outfit_Top')
    expect(solver.panels[0].inverseMass.some((m: number) => !m)).toBe(true)
    const clip = animations.find((a) => a.name === 'Face capture')!
    expect(clip.duration).toBe(Math.fround(seconds))
    for (const track of clip.tracks) expect(track.times.at(-1)).toBe(Math.fround(seconds))
    expect(clip.validate()).toBe(true)
    expect(clip.tracks.map((t) => t.name)).toContain('Hips.position')
    expect(clip.tracks.filter((t) => t.name === 'Head.quaternion')).toHaveLength(1)
    const mixer = new AnimationMixer(scene)
    mixer.clipAction(clip).play()
    const world = (name: string) => scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    const forward = () =>
      new Vector3(0, 0, 1).applyQuaternion(scene.getObjectByName('Head')!.quaternion)
    mixer.setTime(6 / 24)
    expect(Math.abs(forward().x)).toBeLessThan(0.08)
    expect(world('RightArm').y - world('RightHand').y).toBeGreaterThan(0.28)
    mixer.setTime(11 / 24)
    for (const part of ['Eyes', 'Expression', 'Lashes'])
      expect(value(scene, part, 'eyeBlinkLeft')).toBeGreaterThan(0.95)
    expect(value(scene, 'Lashes', 'eyeBlinkRight')).toBeCloseTo(0.1)
    mixer.setTime(1.125)
    expect(forward().x).toBeGreaterThan(0.28)
    expect(forward().y).toBeLessThan(-0.11)
    expect(value(scene, 'Mouth', 'jawOpen')).toBeCloseTo(0.58)
    expect(value(scene, 'Brows', 'browInnerUp')).toBeCloseTo(0.65)
    expect(value(scene, 'Eyes', 'eyeLookOutLeft')).toBeCloseTo(0.4)
    expect(value(scene, 'Expression', 'mouthSmileLeft')).toBeCloseTo(0.61)
    mixer.stopAllAction()
  } finally {
    vi.unstubAllGlobals()
  }
}, 30000)
