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
import { animalId } from './animalCatalog'
import { animalViews } from './animalView'
import { createAnimalRig, type AnimalAction } from './animalRig'
import { standInScene } from './avatarInScene'
import { AvatarState } from './avatarState'
import type { AvatarModelProps } from './AvatarModel'
import { forgetFile, showModel } from './modelMemory'

const setup = (loader: GLTFLoader) => loader.setMeshoptDecoder(MeshoptDecoder)
const joints = ['head', 'jaw', 'tail1', 'frontFootL', 'frontFootR', 'rearFootL', 'rearFootR', 'frontToeL', 'frontToeR', 'rearToeL', 'rearToeR']

export function AnimalAvatar({
  source, ttsService, onHeadLocated, onRevealed, staged, selfShadows = true, spatialAudio
}: AvatarModelProps & { source: string }) {
  const animal = animalId(source)!
  const profile = animalViews[animal]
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
    return createAnimalRig(model, file.animations, animal)
  }, [animal, file, selfShadows])
  const action = useRef<AnimalAction>('idle')
  const time = useRef(0)
  const until = useRef(Infinity)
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
    StudioRig.set({ source, slots, tier: slots.includes('jaw') ? 'jaw' : 'none', channels: slots.includes('jaw') ? 1 : 0, shapes: 0 })
    const unsubscribe = onStageEvent(event => {
      if (event.type === 'perform') action.current = animalPose(animal, event.move)
      else if (event.type === 'still') action.current = 'idle'
      else return
      time.current = 0
      const duration = file.animations.find(clip => clip.name === action.current)?.duration ?? 0
      // Only the cat's nap stays active until the next command.
      until.current = action.current === 'sleep' || action.current === 'idle' ? Infinity : duration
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
  }, [animal, file, rig, source])

  useEffect(() => {
    const root = rig.object
    root.updateWorldMatrix(true, false)
    const at = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(root.matrixWorld).toArray()
    const [x, y, z] = profile.target
    const treeOffset = portrait && animal === 'maine-coon' ? -0.065 : 0
    onHeadLocated?.(at(x + treeOffset, y, z), at(...(portrait ? profile.phone : profile.camera)))
    setVoicePosition(spatialAudio ? at(...profile.face) : null)
    return standInScene()
  }, [animal, onHeadLocated, portrait, profile, rig, spatialAudio])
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
    time.current += Math.min(dt, 0.1)
    if (Math.abs(speed) > 0.04 || time.current >= until.current) {
      until.current = Infinity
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
