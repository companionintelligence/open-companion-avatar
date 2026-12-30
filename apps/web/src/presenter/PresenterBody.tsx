import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { AnimationMixer, Euler, MathUtils, Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { setConversationStatus } from '@ci-avatar/core'
import {
  NeuralBody,
  bipedBodyTracks,
  createContactRig,
  loadContactGestures,
  headBasis,
  neuralBodyFor,
  turnToFront,
} from '@ci-avatar/core/components/duet'
import { InteractionDirector, gestureAt } from './director'
import { Attention } from './attention'
import type { Presentation } from './presenceFraming'
import type { PresenterSession } from './session'

export type BodyProps = {
  source: string
  session: PresenterSession
  mode?: Presentation
  onReady: (session: PresenterSession) => void
}

export function PresenterBody({ source, session, onReady, mode = 'studio' }: BodyProps) {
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
    const hands = createContactRig(body)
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
      hands,
      director: new InteractionDirector(),
      view: new Vector3(),
      reach: new Vector3(),
      facing: new Quaternion(),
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
  useEffect(() => {
    if (mode !== 'studio') void loadContactGestures()
  }, [mode])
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
    const directed = mode !== 'studio'
    const beat = rig.director.step(session, rig.speech.actions, reduced || !directed)
    const { hands, facing, view, reach } = rig
    hands.restore()
    const energy = directed ? 0.46 + 0.22 * Math.abs(beat.hand) : 0.95
    const weight = MathUtils.damp(talk.weight, speaking ? energy : 0, 6, dt)
    talk.setEffectiveWeight(weight)
    listen.setEffectiveWeight(1 - weight)
    if (!reduced) mixer.update(dt * (speaking ? 0.96 : 0.66))
    body.position.set(offset.x, offset.y + look.rise, offset.z + look.lean + beat.lean)
    body.rotation.y = 0.03 + 0.11 * beat.gaze
    body.updateWorldMatrix(true, true)
    const cue = gestureAt(beat, body, reach, mode)
    if (cue) hands.apply(cue)

    // Work in the anchor's frame, including a rotated and scaled XR placement.
    // Eyes precede the head to a prop. The camera stays the resting gaze target.
    const stage = body.parent!
    stage.getWorldQuaternion(facing)
    view.setFromMatrixPosition(camera.matrixWorld)
    stage.worldToLocal(view)
    const yaw = directed ? MathUtils.clamp(Math.atan2(view.x, view.z) * 0.68, -0.34, 0.34) : 0
    const tilt = directed
      ? MathUtils.clamp(Math.atan2(1.6 - view.y, Math.hypot(view.x, view.z)) * 0.54, -0.15, 0.15)
      : 0
    view.x += look.focusX
    view.y += look.focusY
    const glance = Math.abs(beat.gaze)
    const down = mode === 'flat' ? 0.1 : beat.gaze > 0 ? -0.08 : 0.1
    if (glance) view.lerp(reach.set(Math.sign(beat.gaze) * 1.15, 1.18 - down * 1.7, 1.33), glance)
    attention.focus.copy(stage.localToWorld(view))
    angle.set(
      look.pitch + tilt + beat.pitch + down * glance,
      look.yaw + yaw + beat.yaw,
      look.roll + beat.roll,
      'YXZ',
    )
    head
      .parent!.getWorldQuaternion(target)
      .invert()
      .multiply(facing)
      .multiply(turn.setFromEuler(angle))
      .multiply(pose)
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
