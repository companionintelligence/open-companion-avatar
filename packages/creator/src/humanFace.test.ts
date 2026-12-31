import {
  AnimationClip,
  AnimationMixer,
  Float32BufferAttribute,
  SkinnedMesh,
  Texture,
  Vector3,
  type Object3D
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { afterEach, it, expect, vi } from 'vitest'
import { prepare, project, type Joint2 } from './humanMask'
import { hull } from './humanHull'
import { rigHuman } from './humanRig'
import { addHumanFace, humanFaceTracks, humanExpressions, poseHumanFace } from './humanFace'
import { createVoiceClip } from './humanVoice'
import { faceFit } from './humanFaceFit'

const height = 1.74

function subject(fitted: boolean) {
  const width = 214,
    h = 350,
    span = 326,
    top = 11
  const pixels = { width, height: h, data: new Uint8ClampedArray(width * h * 4) } as ImageData
  const alpha = new Uint8Array(width * h)
  for (let row = top; row < top + span; row++)
    for (let col = 0; col < width; col++) {
      const u = (col - width / 2) / span,
        v = (row - top) / span
      if (Math.abs(u) < (v < 0.14 ? 0.047 : 0.095)) alpha[row * width + col] = 255
    }
  const face: Joint2[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }))
  function landmark(i: number, x: number, y: number, z: number) {
    face[i] = { x: (width / 2 + x * span) / width, y: (top + y * span) / h, z: (-z * span) / width }
  }
  for (const s of [-1, 1]) {
    const x = s * 0.019
    landmark(s < 0 ? 468 : 473, x, 0.067, 0)
    landmark(s < 0 ? 159 : 386, x, 0.063, 0)
    landmark(s < 0 ? 145 : 374, x, 0.071, 0)
    landmark(s < 0 ? 61 : 291, s * 0.016, 0.102, 0.001)
    landmark(s < 0 ? 33 : 263, x + s * 0.008, 0.066, -0.002)
    landmark(s < 0 ? 133 : 362, x - s * 0.008, 0.066, 0)
  }
  landmark(1, 0, 0.085, 0.011)
  landmark(13, 0, 0.102, 0.002)
  landmark(14, 0, 0.104, 0.002)
  const [view] = prepare([{ pixels, alpha, face: fitted ? face : undefined }], false, 0.5)
  const map = new Texture()
  const surface = hull([view], 100)
  const pos = surface.attributes.position
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    uv[2 * i] = 0.5 + project(view, pos.getX(i), pos.getZ(i))
    uv[2 * i + 1] = pos.getY(i)
  }
  surface.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  const scene = rigHuman(surface, map, view, height)
  scene.traverse((n) => {
    if (n instanceof SkinnedMesh) n.material.map = null
  })
  map.dispose()
  const source = addHumanFace(scene, view, height)
  expect(source).toBe(fitted ? 'landmarks' : 'estimated')
  return { view, scene }
}
function dispose(scene: Object3D) {
  scene.traverse((n) => {
    if (n instanceof SkinnedMesh) {
      n.skeleton.dispose()
      n.geometry.dispose()
      n.material.dispose()
    }
  })
}
afterEach(() => vi.unstubAllGlobals())
it('uses asymmetric inner lip landmarks to position the opening and ignores outliers', () => {
  const { scene, view } = subject(true)
  try {
    const original = faceFit(view)
    const left = original.mouth.x - 0.55 * original.lipRadius
    const right = original.mouth.x + 0.55 * original.lipRadius
    const point = (x: number, y: number) => ({
      x: (view.center + x * view.scale) / view.pixels.width,
      y: (view.top + (1 - y) * view.span) / view.pixels.height
    })
    for (const i of [81, 178]) view.face![i] = point(left, original.mouth.y + 0.0018)
    for (const i of [311, 402]) view.face![i] = point(right, original.mouth.y - 0.001)
    const fitted = faceFit(view)
    expect(fitted.lipY(left)).toBeCloseTo(original.mouth.y + 0.0018, 5)
    expect(fitted.lipY(right)).toBeCloseTo(original.mouth.y - 0.001, 5)
    view.face![81] = point(left, original.mouth.y + original.scale)
    expect(faceFit(view).lipY(left)).toBeCloseTo(original.lipY(left), 5)
  } finally {
    dispose(scene)
  }
})
it.each([true, false])('localizes 52 channels and 14 speech shapes to the face patch, landmarks=%s', (fitted) => {
  const { scene, view } = subject(fitted)
  try {
    const body = scene.getObjectByName('CapturedBody') as SkinnedMesh
    const face = scene.getObjectByName('CapturedFace') as SkinnedMesh
    const mouth = scene.getObjectByName('CapturedMouth') as SkinnedMesh
    expect(mouth).toBeDefined()
    expect(body.geometry.morphAttributes.position).toBeUndefined()
    const dict = face.morphTargetDictionary!
    const keys = Object.keys(dict)
    expect(keys.filter((k) => k.startsWith('viseme_'))).toHaveLength(14)
    expect(keys).toHaveLength(66)
    for (const [name, id] of Object.entries(dict)) {
      const delta = face.geometry.morphAttributes.position![id]
      expect(delta.array.every(Number.isFinite), name).toBe(true)
      expect(
        delta.array.some((v: number) => Math.abs(v) > 0.0001),
        name
      ).toBe(true)
    }
    const pos = face.geometry.attributes.position
    const touched = new Set<string>()
    const held = new Set<string>()
    const xyz = new Vector3()
    const torso = body.geometry.attributes.position
    for (let i = 0; i < torso.count; i++) held.add(xyz.fromBufferAttribute(torso, i).toArray().join(','))
    const wink = face.geometry.morphAttributes.position![dict.eyeBlinkLeft]
    let reprojectionError = 0
    for (let i = 0; i < pos.count; i++) {
      xyz.fromBufferAttribute(pos, i)
      expect(xyz.z).toBeGreaterThan(0)
      if (wink.getY(i) !== 0) expect(xyz.x).toBeGreaterThan(0)
      const k = xyz.toArray().join(',')
      if (held.has(k)) {
        touched.add(k)
        for (const m of face.geometry.morphAttributes.position!) {
          if (m.getX(i) || m.getY(i) || m.getZ(i)) throw Error('Expression displaced shared edge')
        }
      }
      const px = project(view, xyz.x / height, xyz.z / height)
      reprojectionError = Math.max(reprojectionError, Math.abs(px + 0.5 - face.geometry.attributes.uv.getX(i)))
    }
    expect(reprojectionError).toBeLessThan(0.0001)
    expect(touched.size).toBeGreaterThan(10)
    poseHumanFace(scene, { eyeBlinkRight: 1.4, eyeBlinkLeft: -2, jawOpen: NaN })
    expect(face.morphTargetInfluences![dict.eyeBlinkRight]).toBe(1)
    expect(face.morphTargetInfluences![dict.eyeBlinkLeft]).toBe(0)
    expect(face.morphTargetInfluences![dict.jawOpen]).toBe(0)
    for (const expression of humanExpressions) {
      poseHumanFace(scene, expression, 0.26)
      expect(face.morphTargetInfluences!.some((x) => x > 0)).toBe(expression !== 'Neutral')
    }
    function gap(weights: Record<string, number>) {
      poseHumanFace(scene, weights)
      let max = 0
      for (let i = 0; i < mouth.geometry.attributes.position.count; i += 10) {
        const a = mouth.getVertexPosition(i, new Vector3())
        const b = mouth.getVertexPosition(i + 9, new Vector3())
        max = Math.max(max, a.y - b.y)
      }
      return max
    }
    expect(gap({})).toBeLessThan(1e-6)
    expect(gap({ jawOpen: 1 })).toBeGreaterThan(0.014)
    expect(gap({ viseme_aa: 1 })).toBeGreaterThan(gap({ viseme_PP: 1 }) + 0.01)
  } finally {
    dispose(scene)
  }
})

it('plays coordinated lip, jaw, brow and blink tracks after binary glTF reload', async () => {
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
  const { scene } = subject(true)
  const times = Float32Array.from({ length: 121 }, (_, i) => i / 30)
  const talk = new AnimationClip('Talk', 4, humanFaceTracks(scene, 'Talk', times))
  const samples = Float32Array.from({ length: 16000 }, (_, i) =>
    i < 4000 || i > 12000 ? 0 : Math.sin((2 * Math.PI * 770 * i) / 16000)
  )
  const voice = createVoiceClip(scene, samples, 16000)
  const exporter = new GLTFExporter()
  const bytes = await exporter.parseAsync(scene, { binary: true, trs: true, animations: [talk, voice] })
  dispose(scene)
  const { scene: imported, animations } = await new GLTFLoader().parseAsync(bytes as ArrayBuffer, '')
  const mixer = new AnimationMixer(imported)
  try {
    mixer.clipAction(animations[0]).play()
    const face = imported.getObjectByName('CapturedFace') as SkinnedMesh
    const mouth = imported.getObjectByName('CapturedMouth') as SkinnedMesh
    const weight = (mesh: SkinnedMesh, name: string) => mesh.morphTargetInfluences![mesh.morphTargetDictionary![name]]
    const spoken = new Set<string>()
    for (let i = 0; i < 16; i++) {
      mixer.setTime(i / 4)
      let total = 0
      for (const k of Object.keys(face.morphTargetDictionary!)) {
        if (!k.startsWith('viseme_')) continue
        const value = weight(face, k)
        expect(weight(mouth, k)).toBeCloseTo(value, 6)
        if (value > 0.8) spoken.add(k)
        total += value
      }
      expect(total).toBeCloseTo(1, 4)
    }
    expect(spoken.size).toBe(14)
    mixer.setTime(0.25)
    for (const mesh of [face, mouth]) expect(weight(mesh, 'viseme_aa')).toBeGreaterThan(0.95)
    expect(weight(face, 'browInnerUp')).toBeGreaterThan(0.2)
    mixer.setTime(1.24)
    expect(weight(face, 'eyeBlinkLeft')).toBeGreaterThan(0.92)
    expect(weight(face, 'eyeBlinkRight')).toBeGreaterThan(0.92)
    expect(weight(face, 'viseme_aa')).toBeLessThan(0.05)
    mixer.stopAllAction()
    expect(animations[1].name).toBe('Voice')
    mixer.clipAction(animations[1]).play()
    for (const t of [0.1, 0.5, 0.9]) {
      mixer.setTime(t)
      let total = 0
      for (const k of Object.keys(face.morphTargetDictionary!)) {
        if (!k.startsWith('viseme_')) continue
        expect(weight(mouth, k)).toBeCloseTo(weight(face, k), 6)
        total += weight(face, k)
      }
      if (t === 0.5) expect(total).toBeGreaterThan(0.75)
      else expect(total).toBe(0)
    }
  } finally {
    mixer.stopAllAction()
    dispose(imported)
  }
})
