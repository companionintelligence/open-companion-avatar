import { useFrame, useLoader } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { FileLoader, Group, MathUtils, Vector2, Vector3 } from 'three'
import { trimShoulders } from '../../../splats/portraitData'
import { GaussianCloud } from '../../../splats/GaussianCloud'
import { localHeads, readExpressions } from '../../../splats/localHeads'
import { decodeSplats, type Splats } from '../../../splats/gaussian'
import { headRequests } from './headFiles'
import type { OrbBodyProps } from '../orbUniforms'
import { useNeuralFace } from './useNeuralFace'
import { MarkMotion } from './markShape'

/** The converter exports metres, +Z towards the visitor, with eyes at 1.67 m. */
export default function NeuralHead({ uniforms, source, mounted, detail }: OrbBodyProps) {
  const files = source && headRequests.get(source)
  if (files) return <BundledHead files={files} uniforms={uniforms} mounted={mounted} detail={detail} />
  const head = localHeads.get().find((item) => item.source === source)
  if (!head) throw new Error('Choose the local portrait again.')
  return <Portrait head={head} uniforms={uniforms} />
}

interface PortraitData {
  data: Splats
  deltas: Float32Array
}

function BundledHead({
  files,
  detail,
  uniforms,
  mounted
}: Pick<OrbBodyProps, 'uniforms' | 'mounted' | 'detail'> & { files: string[] }) {
  const [cloud, motion] = useLoader(FileLoader, files, (loader) =>
    loader.setResponseType('arraybuffer')
  ) as ArrayBuffer[]
  const head = useMemo(() => {
    const data = decodeSplats(cloud, 'splat')
    return { data, deltas: readExpressions(motion, data.count) }
  }, [cloud, motion])
  return <Portrait head={head} uniforms={uniforms} mounted={mounted} compact={mounted && detail < 1} />
}

function Portrait({
  head,
  compact,
  uniforms,
  mounted
}: Pick<OrbBodyProps, 'uniforms' | 'mounted'> & { head: PortraitData; compact?: boolean }) {
  const group = useRef<Group>(null)
  const viewer = useMemo(() => new Vector3(), [])
  const accent = useMemo(() => new Vector2(), [])
  const motion = useMemo(() => new MarkMotion(), [])
  const { face, updateFace } = useNeuralFace(head.deltas)
  const data = useMemo(() => (mounted ? trimShoulders(head.data) : head.data), [head, mounted])
  useFrame(({ camera }, elapsed) => {
    const node = group.current
    if (!node?.parent) return
    const dt = Math.min(0.1, elapsed)
    // Take a copy. worldToLocal mutates its argument and the body reuses this vector.
    const focus = mounted && uniforms.portrait.value?.focus
    if (focus) viewer.copy(focus)
    else viewer.setFromMatrixPosition(camera.matrixWorld)
    node.parent.worldToLocal(viewer)
    motion.step(uniforms, viewer, dt)
    if (mounted) {
      // The biped owns all rigid movement, including nods, gait and the gaze target when reaching.
      const yaw = Math.atan2(viewer.x, viewer.z)
      // The cloud's eyes are at 1.67 m, with a -1.59 m local origin offset.
      const pitch = Math.atan2(viewer.y - 0.08, Math.hypot(viewer.x, viewer.z))
      const attention = MathUtils.smoothstep(viewer.z, 0, 0.25)
      updateFace(uniforms, motion, dt, yaw * attention, pitch * attention)
      return
    }
    // Single-view reconstructions have no reliable back. Follow the walk in position, but keep
    // the portrait inside its frontal cone as the walker turns. Use parent coordinates even in XR.
    const yaw = Math.atan2(viewer.x, viewer.z)
    const pitch = -Math.atan2(viewer.y, Math.hypot(viewer.x, viewer.z))
    const turn = MathUtils.clamp(motion.yaw * 0.45, -0.24, 0.24)
    // Ease back on interruption. Compensate the nod with the eyes to
    // maintain eye contact, just as for the underlying head movement.
    const signal = uniforms.portrait.value
    if (signal?.reducedMotion) accent.set(0, 0)
    else {
      accent.x = MathUtils.damp(accent.x, signal?.expression?.pitch ?? 0, 20, dt)
      accent.y = MathUtils.damp(accent.y, signal?.expression?.roll ?? 0, 14, dt)
    }
    const nod = MathUtils.clamp(motion.pitch * 0.35 + accent.x, -0.12, 0.12)
    updateFace(uniforms, motion, dt, -turn, nod)
    node.rotation.set(pitch + nod, yaw + turn, 0.02 * Math.sin(uniforms.uFlow.value * 0.7) + accent.y, 'YXZ')
    node.position.set(motion.lean * Math.sin(yaw), 0, motion.lean * Math.cos(yaw))
    node.scale.setScalar(MathUtils.smoothstep(uniforms.uOpacity.value, 0, 1))
  })
  return (
    <group ref={group}>
      <group position-y={mounted ? -1.59 : -1.66}>
        <GaussianCloud data={data} face={face} compact={compact} />
      </group>
    </group>
  )
}
