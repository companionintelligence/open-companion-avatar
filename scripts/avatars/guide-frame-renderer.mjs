import { WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

import {
  guideModels,
  guideMotions,
  guideRig,
  GuideSpeech
} from '../../packages/core/src/components/memory/GuideSceneRig'
import { columns, guideFrames, tile } from '../../packages/core/src/components/memory/guideFrames'
import { packFaceShapes } from '../../packages/core/src/components/scene/avatar/faceShapes'
import { guideMouth } from '../../packages/core/src/services/face/guideSpeech'

// This module runs in a local browser. Pose the actual skeleton and mouth
// shapes in application lighting, with one stable camera across all tiles.
export async function renderGuide(guide) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const body = await loader.loadAsync(guideModels[guide])
  const clips = await loader.loadAsync(guideMotions(guide))
  const actor = guideRig(guide, body.scene, clips)
  const voice = new GuideSpeech()
  const gl = new WebGLRenderer({ alpha: true, antialias: true })
  const { width, height } = tile
  gl.setSize(width * 2, height * 2)
  packFaceShapes(gl, body.scene)
  actor.resize(width / height)
  const sheet = document.createElement('canvas')
  sheet.width = width * columns
  sheet.height = height * Math.ceil(guideFrames.length / columns)
  const ctx = sheet.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  for (const [i, pose] of guideFrames.entries()) {
    voice.speaking = i > 0 && i < 15
    voice.mouth = () => (voice.speaking ? guideMouth(guide, { ['viseme:' + pose]: 1 }) : {})
    voice.listening = pose === 'listen' || pose === 'listenBlink'
    voice.thinking = pose === 'think'
    const gesture = voice.listening || voice.thinking
    actor.pose(0, 0, voice, true)
    if (gesture) actor.pose(0, 0.4, voice, false)
    const blink = pose === 'blink' || pose === 'listenBlink' ? 1 : pose === 'half' ? 0.45 : 0
    for (const side of ['Left', 'Right']) actor.face.write('eyeBlink' + side, blink)
    gl.render(actor.scene, actor.camera)
    ctx.drawImage(gl.domElement, (i % columns) * width, Math.floor(i / columns) * height, width, height)
  }
  return sheet.toDataURL('image/webp', 0.9).split(',')[1]
}
