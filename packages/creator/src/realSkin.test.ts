import { describe, expect, it, vi } from 'vitest'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { sparseExpressions } from './realSparse'
import { AnimationMixer, Mesh, Vector3 } from 'three'
import { createAvatar, disposeAvatar, people, poseAvatar, animationClips } from './index'
import { analyzeVoice, bindVoiceClip, applyVoiceFrame } from './humanVoice'
import { skinField } from './realSkin'

describe('portrait surface and acting', () => {
  it('uses smoother lips and nose, matte eyesockets and continuous atlas boundaries', () => {
    const { pigment, warm, roughness, relief } = skinField()
    const sample = (u: number, v: number) => {
      let value = 0
      for (let x = -3; x <= 3; x++)
        for (let y = -3; y <= 3; y++) value += roughness[(v + 218 + y) * 524 + (u + 30 + x)]
      return value / (49 * 255)
    }
    expect(sample(370, 6)).toBeLessThan(0.43)
    expect(sample(245, 4)).toBeLessThan(sample(207, 71) - 0.09)
    expect(sample(370, 6)).toBeLessThan(sample(351, 12) - 0.14)
    for (const data of [pigment, warm, relief]) {
      expect(data.every(Number.isFinite)).toBe(true)
      expect(data.some((v) => v > 0.01)).toBe(true)
      for (const index of [0, data.length - 1, 218 * 524, 219 * 524 - 1])
        expect(Math.abs(data[index])).toBe(0)
    }
    expect(skinField().relief).toBe(relief)
  })

  it('preserves unit-length normals on the posed eyelids, jaw and brows', () => {
    const scene = createAvatar(people[0].recipe)
    try {
      const mesh = scene.getObjectByName('Expression') as Mesh
      const { morphAttributes, attributes } = mesh.geometry
      const { normal: base } = attributes
      expect(morphAttributes.normal).toHaveLength(66)
      const d = new Vector3(),
        n = new Vector3()
      for (const key of ['eyeBlinkLeft', 'browInnerUp', 'jawOpen', 'mouthSmileLeft', 'viseme_aa']) {
        const delta = morphAttributes.normal![mesh.morphTargetDictionary![key]]
        expect(delta.count).toBe(base.count)
        expect(delta.name).toBe(key)
        let max = 0,
          affected = 0
        for (let i = 0; i < base.count; i++) {
          d.fromBufferAttribute(delta, i)
          if (d.lengthSq() === 0) continue
          affected++
          n.fromBufferAttribute(base, i).add(d)
          max = Math.max(max, Math.abs(n.length() - 1))
        }
        expect(max, key).toBeLessThan(0.00001)
        expect(affected, key).toBeGreaterThan(30)
        expect(affected, key).toBeLessThan(0.8 * base.count)
      }
    } finally {
      disposeAvatar(scene)
    }
  })

  it('packs and restores every expression’s animated surface normals in the GLB', async () => {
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
    const scene = createAvatar(people[0].recipe)
    const face = scene.getObjectByName('Expression') as Mesh
    const probe = new Mesh(face.geometry)
    try {
      const writer = new GLTFExporter()
      sparseExpressions(writer)
      const bytes = (await writer.parseAsync(probe, { binary: true })) as ArrayBuffer
      const loaded = await new GLTFLoader().parseAsync(bytes, '')
      const { meshes, accessors } = loaded.parser.json
      const [{ targets }] = meshes[0].primitives
      const restored = loaded.scene.children[0] as Mesh
      expect(targets).toHaveLength(66)
      for (const [i, t] of targets.entries()) {
        expect(accessors[t.NORMAL].sparse).toBeDefined()
        const original = face.geometry.morphAttributes.normal![i].array
        const copy = restored.geometry.morphAttributes.normal![i].array
        expect(copy.length).toBe(original.length)
        expect(copy.every((v, k) => v === original[k])).toBe(true)
      }
      restored.geometry.dispose()
      for (const material of [restored.material].flat()) material.dispose()
    } finally {
      for (const material of [probe.material].flat()) material.dispose()
      disposeAvatar(scene)
      vi.unstubAllGlobals()
    }
  })
  it('leads with the eyebrows, shifts gaze vertically and reproduces facial motion in the clip', () => {
    const scene = createAvatar(people[0].recipe)
    try {
      const face = scene.getObjectByName('Expression') as Mesh
      const level = (name: string) => face.morphTargetInfluences![face.morphTargetDictionary![name]]
      const samples = Float32Array.from({ length: 16000 * 4 }, (_, i) => {
        const t = i / 16000
        return t < 0.6 || t > 1.9
          ? 0
          : 0.25 * (Math.sin(t * Math.PI * 4000) + Math.sin(t * Math.PI * 1120))
      })
      const timing = analyzeVoice(samples, 16000)
      const peak = (a: number, b: number, key: string) =>
        Math.max(...timing.frames.slice(a, b).map((v) => v[key] ?? 0))
      expect(peak(20, 30, 'browOuterUpLeft')).toBeGreaterThan(0.12)
      expect(peak(60, 87, 'browOuterUpLeft')).toBeLessThan(0.04)
      expect(peak(40, 55, 'mouthDimpleLeft')).toBeGreaterThan(0.08)
      expect(peak(104, 131, 'mouthDimpleRight')).toBe(0)
      const idle = animationClips(scene)[0]
      const clip = bindVoiceClip(scene, timing, idle)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(clip).play()
      for (const t of [0.52, 0.79, 1.38, 1.6, 2.23]) {
        mixer.setTime(t)
        const values = face.morphTargetInfluences!.slice()
        applyVoiceFrame(scene, timing, t)
        face.morphTargetInfluences!.forEach((v, i) => expect(v).toBeCloseTo(values[i], 5))
      }
      mixer.stopAllAction()
      poseAvatar(scene, 0.85, 'idle', 'smile')
      expect(level('eyeLookUpLeft')).toBeGreaterThan(0.05)
      expect(level('mouthSmileLeft')).toBeGreaterThan(level('mouthSmileRight'))
      expect(level('eyeSquintRight')).toBeGreaterThan(0.1)
      poseAvatar(scene, 2.55, 'idle', 'blink')
      expect(level('eyeBlinkLeft')).toBe(1)
      expect(level('eyeLookDownLeft')).toBe(0)
    } finally {
      disposeAvatar(scene)
    }
  })
})
