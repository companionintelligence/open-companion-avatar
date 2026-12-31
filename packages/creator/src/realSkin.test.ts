import { describe, expect, it, vi } from 'vitest'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { sparseExpressions } from './realSparse'
import {
  AnimationMixer,
  Float32BufferAttribute,
  Mesh,
  MeshPhysicalMaterial,
  Scene,
  Vector3,
} from 'three'
import { createAvatar, disposeAvatar, people, poseAvatar, animationClips } from './index'
import { analyzeVoice, bindVoiceClip, applyVoiceFrame } from './humanVoice'
import { expressionRelief, skinField } from './realSkin'
import { humanForm } from './realBody'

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

  it('restores animated normals, skin visibility and the moving corneal finish in GLB', async () => {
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
    const eye = scene.getObjectByName('Eyes') as Mesh
    const cornea = (eye.material as MeshPhysicalMaterial).clone()
    cornea.map = null // No image encoder is needed to exercise the material extensions.
    const probe = new Mesh(face.geometry)
    const eyeProbe = new Mesh(eye.geometry, cornea)
    try {
      const writer = new GLTFExporter()
      sparseExpressions(writer)
      const bytes = (await writer.parseAsync([probe, eyeProbe], { binary: true })) as ArrayBuffer
      const loaded = await new GLTFLoader().parseAsync(bytes, '')
      const { meshes, accessors } = loaded.parser.json
      const [{ targets }] = meshes[0].primitives
      const restored = loaded.scene.children[0] as Mesh
      const restoredEye = loaded.scene.children[1] as Mesh
      expect(restoredEye.material).toMatchObject({
        clearcoat: cornea.clearcoat,
        clearcoatRoughness: cornea.clearcoatRoughness,
        ior: cornea.ior,
        vertexColors: true,
      })
      expect(restoredEye.geometry.morphAttributes.normal).toHaveLength(10)
      for (const [from, to] of [
        [eye, restoredEye],
        [face, restored],
      ]) {
        const color = from.geometry.attributes.color.array
        const copy = to.geometry.attributes.color.array
        expect(color.length).toBe(copy.length)
        expect(copy.every((v, i) => v === color[i])).toBe(true)
      }
      expect(targets).toHaveLength(66)
      for (const [i, t] of targets.entries()) {
        expect(accessors[t.NORMAL].sparse).toBeDefined()
        const original = face.geometry.morphAttributes.normal![i].array
        const copy = restored.geometry.morphAttributes.normal![i].array
        expect(copy.length).toBe(original.length)
        expect(copy.every((v, k) => v === original[k])).toBe(true)
      }
      restoredEye.geometry.dispose()
      for (const material of [restoredEye.material].flat()) material.dispose()
      restored.geometry.dispose()
      for (const material of [restored.material].flat()) material.dispose()
    } finally {
      cornea.dispose()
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

it('keeps expression creases on the active side, independent of neutral skin and speech', () => {
  const { body, points } = humanForm(new Scene(), people[2].recipe)
  const g = body().geometry
  const position = g.attributes.position
  const base = position.array.slice()
  const measure = (age: number) => {
    const names = [
      'browDownLeft',
      'browInnerUp',
      'browOuterUpRight',
      'eyeSquintRight',
      'mouthSmileLeft',
      'viseme_aa',
    ]
    const layers = names.map((name) => {
      const target = new Float32BufferAttribute(position.count * 3, 3)
      target.name = name
      return target
    })
    g.morphAttributes.position = layers
    expressionRelief(g, points, age)
    return layers.map((layer) => {
      const v = new Vector3()
      let peak = 0
      for (let i = 0; i < layer.count; i++) {
        const movement = v.fromBufferAttribute(layer, i).length()
        if (!movement) continue
        if (layer.name.endsWith('Left') && position.getX(i) <= 0)
          throw Error('Moved the opposite side')
        if (layer.name.endsWith('Right') && position.getX(i) >= 0)
          throw Error('Moved the opposite side')
        if (position.getY(i) < points[13606 * 3 + 1] - 0.1) throw Error('Moved the neck')
        peak = Math.max(peak, movement)
      }
      return peak
    })
  }
  const young = measure(8),
    older = measure(90)
  expect(older.pop()).toBe(0)
  for (const [i, peak] of older.entries()) {
    expect(young[i]).toBeGreaterThan(0.000025)
    expect(peak).toBeGreaterThan(1.5 * young[i])
    expect(peak).toBeLessThan(0.001)
  }
  expect(position.array.every((v, i) => v === base[i])).toBe(true)
  g.dispose()
})
