import {
  AvatarBoundary,
  CallBody,
  COMPANION_PALETTE,
  createOrbUniforms,
  NeuralHead
} from '@ci-avatar/core/components/neural'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { MathUtils } from 'three'
import type { measureLips } from '../presenter/measureLips'
import type { phraseExpression } from '../presenter/phraseExpression'
import type { Speech } from './voice'

export type GaussianSpeech = Speech & {
  gesture?: 'wave'
  lips?: ReturnType<typeof measureLips>
  expression?: ReturnType<typeof phraseExpression>
}

interface GaussianProps {
  name: 'jane' | 'jack' | 'john' | 'sasha'
  /** Start on the performance clock in ms, duration in seconds. */
  speech: GaussianSpeech | null
  thinking: boolean
  paused?: boolean
  body?: boolean
  reducedMotion?: boolean
  onError: () => void
  onReady?: () => void
}

function Bust({ name, speech, thinking, onReady, body, reducedMotion }: GaussianProps) {
  const uniforms = useMemo(() => createOrbUniforms(COMPANION_PALETTE), [])
  const motion = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)'), [])
  const { camera, size } = useThree()
  // Suspense commits the bust only after the head and expression data load.
  useEffect(() => {
    if (!onReady) return
    const frame = requestAnimationFrame(onReady)
    return () => cancelAnimationFrame(frame)
  }, [onReady])
  // At a metre from the lens the capture fills 41 cm vertically. Pull back on
  // narrow screens and keep the eyes (1 cm above the pivot) at 42% from the top.
  const height = Math.max(0.41, (0.28 * size.height) / size.width)
  useLayoutEffect(() => {
    // A raised hand in the male wave reaches above two metres.
    camera.position.set(0, body ? 1.015 : 0, (body ? 2.24 : height) / 0.41)
    camera.updateMatrixWorld()
  }, [camera, height, body])
  useEffect(
    () => () => {
      uniforms.uSpectrum.value.dispose()
      uniforms.uWave.value.dispose()
    },
    [uniforms]
  )

  // Run before NeuralHead samples the utterance. A slow load or a backgrounded
  // tab must seek to the current word instead of starting from the first one.
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1)
    // Lead the jaw by one render step to compensate for the rig's damping.
    const elapsed = speech ? (performance.now() - speech.start) / 1000 + (speech.lips ? 1 / 60 : 0) : 0
    const active = speech && elapsed >= 0 && elapsed < speech.duration
    uniforms.uOpacity.value = 1
    uniforms.uSpeak.value = MathUtils.damp(uniforms.uSpeak.value, active ? 1 : 0, 14, dt)
    uniforms.uThink.value = MathUtils.damp(uniforms.uThink.value, thinking ? 1 : 0, 8, dt)
    const quiet = reducedMotion || motion.matches
    if (!quiet) uniforms.uFlow.value += dt * (thinking ? 1.6 : active ? 1.1 : 0.65)
    uniforms.portrait.value = {
      audio: speech?.lips?.sample(elapsed) ?? null,
      expression: quiet ? undefined : speech?.expression?.(elapsed),
      timings: speech?.lips?.timings ?? null,
      text: speech?.text ?? '',
      startTime: speech?.start ?? -1,
      duration: speech?.duration ?? 0,
      elapsed,
      reducedMotion: quiet
    }
  }, -2)

  if (body) return <CallBody source={`orb:${name}`} uniforms={uniforms} gesture={speech?.gesture} />
  return (
    <group position-y={height * 0.08 - 0.01}>
      <NeuralHead key={name} source={`orb:${name}`} uniforms={uniforms} detail={1} />
    </group>
  )
}

export function Gaussian(props: GaussianProps) {
  const { onError } = props
  const mount = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) return
      // The renderer starts asynchronously after layout, beyond React's error
      // boundary. Check its actual canvas first and let Three reuse that context.
      if (!canvas.getContext('webgl2', { alpha: true, antialias: false })) {
        onError()
        return
      }
      canvas.addEventListener('webglcontextlost', onError)
      return () => canvas.removeEventListener('webglcontextlost', onError)
    },
    [onError]
  )
  return (
    <AvatarBoundary source={props.name} onFail={props.onError}>
      <Canvas
        ref={mount}
        frameloop={props.paused ? 'never' : 'always'}
        flat
        // Supersample the smaller face before the host captures a JPEG.
        dpr={props.body ? 2 : [1, 1.5]}
        gl={{ alpha: true, antialias: false }}
        camera={{ position: [0, 0, 1], fov: MathUtils.radToDeg(2 * Math.atan(0.41 / 2)), near: 0.05, far: 10 }}
        style={{ pointerEvents: 'none' }}
      >
        <Suspense fallback={null}>
          <Bust {...props} />
        </Suspense>
      </Canvas>
    </AvatarBoundary>
  )
}
