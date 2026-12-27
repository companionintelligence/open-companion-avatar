import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { AnimationMixer, Euler, MathUtils, Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { setConversationStatus } from '@ci-avatar/core'
import {
  NeuralBody,
  bipedBodyTracks,
  headBasis,
  neuralBodyFor,
  turnToFront,
} from '@ci-avatar/core/components/duet'
import { Attention } from './attention'
import type { PresenterSession } from './session'

export type BodyProps = {
  source: string
  session: PresenterSession
  onReady: (session: PresenterSession) => void
}

export function PresenterBody({ source, session, onReady }: BodyProps) {
  const url = neuralBodyFor(source)!
  const female = url.includes('Female_')
  const { scene } = useGLTF(url, false)
  const { animations } = useGLTF(
    '/assets/animations/rocketbox/rocketbox-anims-' + (female ? 'female' : 'male') + '.glb',
    false,
  )
  const rig = useMemo(() => {
    const body = clone(scene)
    turnToFront(body)
    body.traverse((part) => {
      if (part instanceof SkinnedMesh) part.frustumCulled = false
    })
    const mixer = new AnimationMixer(body)
    const playClip = (name: string) => {
      const clip = animations.find((a) => a.name === name)!.clone()
      clip.tracks = bipedBodyTracks(clip.tracks)
      return mixer.clipAction(clip).play()
    }
    const talk = playClip('talk').setEffectiveWeight(0)
    const listen = playClip('listen')
    mixer.setTime(1.7)
    return {
      body,
      mixer,
      talk,
      listen,
      head: body.getObjectByName('Bip01_Head')!,
      pose: headBasis(female),
      attention: { attending: false, focus: new Vector3() },
      motion: new Attention(session.character),
      speech: session.speech(),
      target: new Quaternion(),
      turn: new Quaternion(),
      angle: new Euler(),
      reduced: matchMedia('(prefers-reduced-motion: reduce)'),
      visible: false,
      offset: body.position.clone(),
    }
  }, [scene, animations, female, session])
  useFrame(({ camera }, delta) => {
    const { motion, head, talk, listen, mixer, body, target, turn, angle, pose, attention, offset } = rig
    const dt = Math.min(0.08, delta)
    const phase = session.phase
    const speaking = session.active === 0
    const reduced = rig.reduced.matches
    attention.attending = phase === 'Listening'
    setConversationStatus(
      speaking ? 'speaking' : attention.attending ? 'listening' : phase === 'Thinking' ? 'thinking' : 'idle',
    )
    const look = motion.step(phase, dt, session.visitorLevel(), reduced)
    attention.focus.setFromMatrixPosition(camera.matrixWorld)
    attention.focus.x += look.focusX
    attention.focus.y += look.focusY
    const weight = MathUtils.damp(talk.weight, speaking ? 0.95 : 0, 6, dt)
    talk.setEffectiveWeight(weight)
    listen.setEffectiveWeight(1 - weight)
    if (!reduced) mixer.update(dt * (speaking ? 0.96 : 0.66))
    body.position.set(offset.x, offset.y + look.rise, offset.z + look.lean)
    body.rotation.y = 0.03
    body.updateWorldMatrix(true, true)
    angle.set(look.pitch, look.yaw, look.roll, 'YXZ')
    head.parent!.getWorldQuaternion(target).invert().multiply(turn.setFromEuler(angle)).multiply(pose)
    head.quaternion.slerp(target, 1 - Math.exp(-10 * dt))
    if (!rig.visible) {
      head.traverse((part) => {
        if (!rig.visible && part instanceof Mesh && part.geometry.hasAttribute('splatId')) {
          rig.visible = true
          onReady(session)
        }
      })
    }
  })
  useEffect(
    () => () => {
      rig.mixer.stopAllAction()
      rig.mixer.uncacheRoot(rig.body)
      setConversationStatus('idle')
    },
    [rig],
  )
  return (
    <>
      <primitive object={rig.body} />
      <NeuralBody
        scene={rig.body}
        attention={rig.attention}
        source={source}
        female={female}
        ttsService={rig.speech}
      />
    </>
  )
}
