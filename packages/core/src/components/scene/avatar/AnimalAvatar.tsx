import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { Group, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { begin, direct, director, onStageEvent, sight, StageState } from '../../../services/stage'
import { animalPose } from '../../../services/stage/animalMoves'
import { StudioRig } from '../../../services/studio/session'
import { talkAnalyser } from '../../../services/talk/talkService'
import { setVoicePosition } from '../../../services/tts/audioGraph'
import { AudioLipSync } from '../../../services/visemes/audioLipSync'
import { wasDrag } from '../stage/onlooker'
import { createAnimalRig, type AnimalAction } from './animalRig'
import { standInScene } from './avatarInScene'
import { AvatarState } from './avatarState'
import type { AvatarModelProps } from './AvatarModel'
import { forgetFile, showModel } from './modelMemory'

const setup = (loader: GLTFLoader) => loader.setMeshoptDecoder(MeshoptDecoder)
const joints = ['head', 'jaw', 'tail1', 'frontFootL', 'frontFootR', 'rearFootL', 'rearFootR']

export function AnimalAvatar({
  source, ttsService, onHeadLocated, onRevealed, staged, selfShadows = true, spatialAudio
}: AvatarModelProps & { source: string }) {
  const file = useLoader(GLTFLoader, source, setup)
  const rig = useMemo(() => {
    const model = clone(file.scene) as Group
    model.traverse(node => {
      if (node instanceof SkinnedMesh) {
        // Metallic glints in the supplied texture look like holes in the pale ruff.
        if (node.material instanceof MeshStandardMaterial) node.material.metalness = 0
        node.castShadow = true
        node.receiveShadow = selfShadows
        // The curled and upright poses both extend beyond the bind pose.
        node.frustumCulled = false
      }
    })
    return createAnimalRig(model, file.animations)
  }, [file, selfShadows])
  const action = useRef<AnimalAction>('idle')
  const time = useRef(0)
  const trick = file.animations.find(clip => clip.name === 'act-cute')?.duration ?? 0
  const reader = useRef<AudioLipSync | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const previous = useRef<number | undefined>(undefined)
  const entered = useRef(false)
  const visitor = useMemo(() => new Vector3(), [])
  const portrait = useThree(({ size }) => size.height > size.width)
  const reduced = useMemo(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'), [])

  useEffect(() => {
    showModel(source, file.scene)
    forgetFile(file)
    const slots = joints.filter(name => rig.object.getObjectByName(name))
    StudioRig.set({ source, slots, tier: 'jaw', channels: slots.includes('jaw') ? 1 : 0, shapes: 0 })
    const unsubscribe = onStageEvent(event => {
      if (event.type === 'perform') action.current = animalPose(event.move)
      else if (event.type === 'still') action.current = 'idle'
      else return
      time.current = 0
      sight.gesturing = action.current !== 'idle'
    })
    return () => {
      unsubscribe()
      sight.gesturing = false
      rig.dispose()
      rig.object.traverse(node => {
        if (node instanceof SkinnedMesh) node.skeleton.dispose()
      })
    }
  }, [file, rig, source])

  useEffect(() => {
    const root = rig.object
    root.updateWorldMatrix(true, false)
    const at = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(root.matrixWorld).toArray()
    // The trick reaches 86 cm. Leave headroom and a little space on the
    // tree side of the picture, with the viewer just above the cat's eyes.
    onHeadLocated?.(at(portrait ? -0.065 : 0, 0.36, 0.09), at(0.69, 0.64, portrait ? 1.84 : 1.72))
    setVoicePosition(spatialAudio ? at(0, 0.48, 0.17) : null)
    return standInScene()
  }, [onHeadLocated, portrait, rig, spatialAudio])
  useEffect(() => { onRevealed?.() }, [onRevealed])

  useFrame(({ camera }, dt) => {
    if (staged && !entered.current && StageState.get().ready) {
      entered.current = true
      begin(false)
    }
    const walker = director.walker
    const last = previous.current
    previous.current = walker.travelled
    const speed = staged && last !== undefined && dt > 0
      ? Math.sign(walker.travelled - last) * walker.speed / sight.size : 0
    time.current += dt
    if (Math.abs(speed) > 0.04 || (action.current === 'act-cute' && time.current >= trick)) {
      action.current = 'idle'
      sight.gesturing = false
    }

    const { animationsEnabled, visemesEnabled } = AvatarState.get()
    const tts = ttsService?.actions
    const output = visemesEnabled ? tts?.getAnalyser() ?? talkAnalyser() : null
    if (output !== analyser.current) {
      analyser.current = output ?? null
      reader.current = output ? new AudioLipSync(output) : null
    }
    const audio = reader.current?.update()
    let speaking = audio?.isSpeaking ? audio.energy : 0
    // Browser speechSynthesis has timing but no accessible audio graph.
    const speech = visemesEnabled && !output && tts?.getCurrentSpeechInfo()
    if (speech && speech.text && speech.startTime > 0) {
      const elapsed = (speech.audioContext?.currentTime ?? performance.now() / 1000) - speech.startTime
      if (elapsed >= 0 && elapsed < speech.duration) speaking = 0.3 + 0.38 * Math.abs(Math.sin(elapsed * 8))
    }
    const animate = animationsEnabled && (!reduced?.matches || action.current !== 'idle' || !!speed)
    const attend = animate && !reduced?.matches && AvatarState.get().dynamicsEnabled
    if (attend) rig.object.worldToLocal(camera.getWorldPosition(visitor))
    rig.update(animate ? Math.min(dt, 0.1) : 0, {
      speed, action: action.current, speaking, look: attend ? Math.atan2(visitor.x, visitor.z) : 0
    })
  })
  return (
    <primitive
      object={rig.object}
      onClick={(event: import('@react-three/fiber').ThreeEvent<MouseEvent>) => {
        event.stopPropagation()
        if (!wasDrag(event)) direct({ do: 'perform', move: 'pose' })
      }}
    />
  )
}
