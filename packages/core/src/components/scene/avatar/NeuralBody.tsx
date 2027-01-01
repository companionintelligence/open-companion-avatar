import { useThree } from '@react-three/fiber'
import type { Object3D } from 'three'
import { getPortraitDetail } from '../rendering/RendererConfig'
import { OrbAvatar, type OrbAvatarProps } from './orb/OrbAvatar'
import { NeuralMount } from './NeuralMount'

/** Let the normal body rig animate the eyes' anchor. This also works when a reach bends the spine
 * and when the stage is being scaled or placed in XR. */
export function NeuralBody({
  scene,
  detail,
  attention,
  emotionTargets,
  source,
  ttsService,
  female
}: Pick<OrbAvatarProps, 'source' | 'ttsService' | 'attention' | 'detail' | 'emotionTargets'> & {
  scene: Object3D
  female: boolean
}) {
  const immersive = useThree(({ camera, gl }) => camera === gl.xr?.getCamera())
  return (
    <NeuralMount scene={scene} source={source} female={female}>
      <OrbAvatar
        detail={getPortraitDetail(detail, immersive)}
        attention={attention}
        emotionTargets={emotionTargets}
        source={source}
        ttsService={ttsService}
        mounted
      />
    </NeuralMount>
  )
}
