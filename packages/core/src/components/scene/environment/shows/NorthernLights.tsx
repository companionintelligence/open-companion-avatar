import { useMemo } from 'react'
import { northernLights } from '../scenes/northernLights'
import { Air } from './northernLights/Air'
import { useAurora } from './northernLights/aurora'
import { Crystals } from './northernLights/Crystals'
import { Ice } from './northernLights/Ice'
import { useLake } from './northernLights/lake'
import { skyCode, skyUniforms } from './northernLights/sky'
import { Stars } from './northernLights/Stars'
import { noisePicture, type ShowProps } from './shaderKit'
import { Sky } from './Sky'

/** The night over the frozen lake: its sky and northern lights, the ice, and the crystals that grow on it. */
export function NorthernLights({ small }: ShowProps) {
  const aurora = useAurora(small)
  const lake = useLake(aurora, small)
  const [code, uniforms] = useMemo(() => [skyCode(aurora), skyUniforms(aurora, noisePicture())] as const, [aurora])
  return (
    <>
      <Sky scene={northernLights} code={code} uniforms={uniforms} />
      <Ice lake={lake} small={small} />
      <Stars lake={lake} small={small} />
      <Crystals lake={lake} small={small} />
      <Air lake={lake} small={small} />
    </>
  )
}
