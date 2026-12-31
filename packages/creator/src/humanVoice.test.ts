import { AnimationClip, AnimationMixer, Bone, QuaternionKeyframeTrack, Scene, SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { it, expect, vi } from 'vitest'
import { analyzeVoice, applyVoiceFrame, bindVoiceClip, createVoiceClip } from './humanVoice'
import { families } from './types'
import { animationClips, createAvatar, disposeAvatar, exportGlb, poseAvatar, starter } from './index'
import { exportVrm } from './vrm'

const channels = [
  'viseme_aa',
  'viseme_U',
  'viseme_O',
  'viseme_I',
  'viseme_E',
  'viseme_FF',
  'viseme_SS',
  'viseme_CH',
  'eyeBlinkLeft',
  'browInnerUp'
]
function subject() {
  const scene = new Scene()
  const face = new SkinnedMesh()
  face.name = 'CapturedFace'
  face.morphTargetDictionary = Object.fromEntries(channels.map((x, i) => [x, i]))
  face.morphTargetInfluences = channels.map(() => 0)
  const bone = new Bone()
  bone.name = 'Head'
  scene.add(face, bone)
  scene.animations.push(
    new AnimationClip('Idle', 1, [
      new QuaternionKeyframeTrack('Head.quaternion', [0, 0.5, 1], [0, 0, 0, 1, 0, 0, 0.6, 0.8, 0, 0, 0, 1])
    ])
  )
  return scene
}
function pose(clip: AnimationClip, t: number) {
  const track = clip.tracks.find((x) => x.name === 'CapturedFace.morphTargetInfluences')!
  const weights = track.InterpolantFactoryMethodLinear().evaluate(t)
  return Object.fromEntries(channels.map((name, i) => [name, Number(weights[i])]))
}
function tone(...frequencies: number[]) {
  return (t: number) => frequencies.reduce((s, f) => s + Math.sin(2 * Math.PI * f * t), 0) / frequencies.length
}

it.each([8000, 16000, 44100, 48000])('distinguishes open, rounded, spread and hiss cues at %d Hz', (rate) => {
  const scene = subject()
  const signals = [tone(800, 1320), tone(340, 900), tone(310, 2340), tone(3300)]
  const data = Float32Array.from({ length: 2 * rate }, (_, i) => signals[Math.floor((i * 2) / rate)](i / rate))
  const clip = createVoiceClip(scene, data, rate)
  const open = pose(clip, 0.25),
    round = pose(clip, 0.75),
    spread = pose(clip, 1.25),
    hiss = pose(clip, 1.75)
  expect(open.viseme_aa).toBeGreaterThan(0.5)
  expect(round.viseme_U + round.viseme_O).toBeGreaterThan(0.5)
  expect(spread.viseme_I + spread.viseme_E).toBeGreaterThan(0.5)
  expect(hiss.viseme_FF + hiss.viseme_SS + hiss.viseme_CH).toBeGreaterThan(0.5)
  expect(clip.duration).toBe(2)
  expect(scene.animations).toHaveLength(1)
  const rotations = clip.tracks.find((x) => x.name === 'Head.quaternion')!
  expect(rotations.InterpolantFactoryMethodLinear().evaluate(1.5)[2]).toBeCloseTo(0.6)
  expect(rotations.times.at(-1)).toBe(2)
  expect(clip.validate()).toBe(true)
})
it('keeps silent lips still, including a DC offset and the boundaries of long recordings', () => {
  const scene = subject()
  const clip = createVoiceClip(scene, new Float32Array(60 * 8000).fill(0.1), 8000)
  expect(clip.duration).toBe(60)
  const face = clip.tracks.find((x) => x.name.startsWith('CapturedFace.'))!
  for (const key of channels.filter((x) => x.startsWith('viseme_'))) {
    const i = channels.indexOf(key)
    expect(face.values.every((v, k) => k % channels.length !== i || v === 0)).toBe(true)
  }
  expect(face.values.some((v, k) => k % channels.length === channels.indexOf('eyeBlinkLeft') && v > 0.8)).toBe(true)
  expect(clip.validate()).toBe(true)
})
it('tracks short quiet utterances and suppresses room noise without changing input', () => {
  const scene = subject()
  const rate = 24000
  const vowel = tone(720, 1250)
  const input = Float32Array.from({ length: rate + 123 }, (_, i) => {
    const t = i / rate
    return 0.00035 * Math.sin(2 * Math.PI * 150 * t) + (t > 0.35 && t < 0.58 ? 0.028 * vowel(t) : 0)
  })
  const copy = input.slice()
  const clip = createVoiceClip(scene, input, rate)
  expect(clip.duration).toBeCloseTo(input.length / rate, 6)
  expect(clip.tracks.every((track) => track.times.at(-1) === Math.fround(clip.duration))).toBe(true)
  expect(pose(clip, 0.48).viseme_aa).toBeGreaterThan(0.5)
  for (const time of [0.21, 0.72]) {
    const frame = pose(clip, time)
    expect(channels.filter((k) => k.startsWith('viseme_')).every((k) => frame[k] === 0)).toBe(true)
  }
  expect(input).toEqual(copy)
})
it('rejects missing face bindings, malformed PCM and out-of-range recordings', () => {
  const scene = subject()
  expect(() => createVoiceClip(new Scene(), new Float32Array(100), 8000)).toThrow(/face/i)
  for (const rate of [0, 5000, NaN, Infinity, 192001])
    expect(() => createVoiceClip(scene, new Float32Array(1), rate)).toThrow()
  for (const data of [new Float32Array(), new Float32Array([0, NaN]), new Float32Array(480001)])
    expect(() => createVoiceClip(scene, data, 8000)).toThrow()
  expect(createVoiceClip(scene, new Float32Array(1), 8000).validate()).toBe(true)
})

const vowel = tone(800, 1320)
const recording = analyzeVoice(
  Float32Array.from({ length: 24000 }, (_, i) => (i < 13000 ? vowel(i / 16000) : 0)),
  16000
)
it.each(families)('binds the same voice to a %s and follows the preview at arbitrary times', (family) => {
  const scene = createAvatar(starter(family))
  try {
    const clip = bindVoiceClip(scene, recording)
    const expression = scene.getObjectByName('Expression') as SkinnedMesh
    const aa = expression.morphTargetDictionary!.viseme_aa
    expect(clip.tracks.some((track) => track.name === 'Eyes.morphTargetInfluences')).toBe(true)
    for (const t of [0.35, 0.792, 0.943, 1.24]) {
      poseAvatar(scene, t, 'idle', 'smile')
      const rotation = scene.getObjectByName('Head')!.quaternion.clone()
      applyVoiceFrame(scene, recording, t)
      expect(scene.getObjectByName('Head')!.quaternion.equals(rotation)).toBe(true)
      const active = expression.morphTargetInfluences![aa]
      if (t === 0.35) expect(active).toBeGreaterThan(0.5)
      if (t === 1.24) expect(active).toBe(0)
      for (const track of clip.tracks) {
        const mesh = scene.getObjectByName(track.name.split('.')[0]) as SkinnedMesh
        const values = track.InterpolantFactoryMethodLinear().evaluate(t)
        expect(values.length).toBe(mesh.morphTargetInfluences!.length)
        mesh.morphTargetInfluences!.forEach((v, i) => expect(v).toBeCloseTo(values[i], 5))
      }
    }
  } finally {
    disposeAvatar(scene)
  }
})
it('retimes idle bones and facial hair without overwriting live spring guides', () => {
  const scene = createAvatar({
    ...starter('person'),
    facialHair: 'beard',
    hair: 'braids',
    hairMotion: 100,
    clothMotion: 100
  })
  try {
    const idle = animationClips(scene)[0]
    expect(idle.tracks.some((t) => t.name.startsWith('Hair'))).toBe(true)
    expect(idle.tracks.some((t) => t.name.startsWith('Hem_'))).toBe(true)
    const clip = bindVoiceClip(scene, recording, idle)
    expect(clip.validate()).toBe(true)
    expect(clip.tracks.some((t) => /^(Hair|Hem_)/.test(t.name))).toBe(false)
    expect(clip.tracks.some((t) => t.name === 'Head.quaternion')).toBe(true)
    expect(clip.tracks.some((t) => t.name === 'FacialHair.morphTargetInfluences')).toBe(true)
    applyVoiceFrame(scene, recording, 0.35)
    const beard = scene.getObjectByName('FacialHair') as SkinnedMesh
    expect(beard.morphTargetInfluences![beard.morphTargetDictionary!.viseme_aa]).toBeGreaterThan(0.5)
  } finally {
    disposeAvatar(scene)
  }
})

it('keeps speech on animated and live GLBs, leaving still GLBs and VRM untouched', async () => {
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
  const person = { ...starter('person'), hair: 'braids' as const, hairMotion: 80, clothMotion: 80 }
  const loader = new GLTFLoader()
  try {
    for (const bytes of [
      await exportGlb(person, 'live', recording),
      await exportGlb(starter('dragon'), true, recording)
    ]) {
      const { scene, animations } = await loader.parseAsync(bytes, '')
      const spoken = animations.find((a) => a.name === 'Voice')!
      expect(spoken.duration).toBeCloseTo(recording.duration)
      expect(spoken.tracks.some((t) => /^(Hair|Hem_)/.test(t.name))).toBe(false)
      const mixer = new AnimationMixer(scene)
      mixer.clipAction(spoken).play()
      const mouth = scene.getObjectByName('Expression') as SkinnedMesh
      const index = mouth.morphTargetDictionary!.viseme_aa
      mixer.setTime(0.35)
      expect(mouth.morphTargetInfluences![index]).toBeGreaterThan(0.5)
      mixer.setTime(1.2)
      expect(mouth.morphTargetInfluences![index]).toBe(0)
      mixer.stopAllAction()
    }
    for (const bytes of [await exportGlb(person, false, recording), await exportVrm(person, 'Workshop test')]) {
      const { animations } = await loader.parseAsync(bytes, '')
      expect(animations).toHaveLength(0)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
