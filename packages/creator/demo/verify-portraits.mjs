// Run after exporting Animated GLB for the nine people under their picker names.
// Measure the file's real animation tracks and skinned shoe vertices. No WebGL
// context or editor is involved. Textures are irrelevant to these measurements.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { argv } from 'node:process'
import { LoadingManager, AnimationMixer, LoopOnce, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { people, disposeAvatar } from '../dist/creator.mjs'

const dir = argv[2]
if (!dir) throw Error('Supply the folder containing the exported animated GLBs.')
const rate = 60
const results = []
for (const { name, recipe } of people) {
  const file = await readFile(join(dir, name + '.glb'))
  const loader = new GLTFLoader(new LoadingManager())
  loader.manager.setURLModifier(() => {
    throw Error('Expected embedded resources.')
  })
  loader.register(() => ({ name: 'SKIP_TEXTURES', loadTexture: async () => new Texture() }))
  const { scene, animations } = await loader.parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
    '',
  )
  try {
    assert.deepEqual(scene.userData.avatarWorkshop, recipe)
    const node = (name) => {
      const n = scene.getObjectByName(name)
      assert.ok(n, name)
      return n
    }
    const shoes = node('Footwear')
    const p = shoes.geometry.attributes.position
    const sole = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) < 0.075)
    assert.ok(sole.length)
    const face = node('Expression')
    const hand = node('RightHand')
    const shoulder = node('RightArm')
    const v = new Vector3(),
      wrist = new Vector3()
    const speech = new Set()
    let samples = 0,
      floorError = 0,
      waveHeight = 0
    const lift = [0, 0]
    const mixer = new AnimationMixer(scene)
    assert.deepEqual(
      animations.map((c) => c.name),
      ['Idle', 'Wave', 'Walk', 'Talk'],
    )
    for (const clip of animations) {
      const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play()
      action.clampWhenFinished = true
      for (let i = 0; i <= Math.round(clip.duration * rate); i++) {
        mixer.setTime(Math.min(clip.duration, i / rate))
        scene.updateMatrixWorld(true)
        if (clip.name === 'Talk') {
          for (const [key, j] of Object.entries(face.morphTargetDictionary))
            if (key.startsWith('viseme_') && face.morphTargetInfluences[j] > 0.3) speech.add(key)
          continue
        }
        const min = [Infinity, Infinity]
        for (const j of sole) {
          const k = p.getX(j) > 0 ? 0 : 1
          shoes.applyBoneTransform(j, v.fromBufferAttribute(p, j)).applyMatrix4(shoes.matrixWorld)
          min[k] = Math.min(min[k], v.y)
        }
        if (clip.name === 'Walk') for (const k of [0, 1]) lift[k] = Math.max(lift[k], min[k])
        if (clip.name === 'Wave')
          waveHeight = Math.max(
            waveHeight,
            hand.getWorldPosition(wrist).y - shoulder.getWorldPosition(v).y,
          )
        floorError = Math.max(floorError, Math.abs(Math.min(...min)))
        samples++
      }
      mixer.stopAllAction()
    }
    assert.ok(
      floorError < 0.001 && Math.min(...lift) > 0.035 && waveHeight > 0.085 && speech.size >= 8,
      name,
    )
    results.push({
      name,
      samples,
      maxSupportErrorMm: 1000 * floorError,
      walkLiftMm: lift.map((v) => v * 1000),
      waveWristAboveShoulderMm: waveHeight * 1000,
      talkShapesOverThirtyPercent: speech.size,
    })
  } finally {
    disposeAvatar(scene)
  }
}
console.log(JSON.stringify({ rate, results }, null, 2))
