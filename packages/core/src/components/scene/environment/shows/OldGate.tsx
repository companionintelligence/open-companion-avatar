import type { ShowProps } from './shaderKit'
import { oldGate } from '../scenes/oldGate'
import { Beam, Mist } from './oldGate/Air'
import { Flames } from './oldGate/Fires'
import { Opening, Signs } from './oldGate/Gate'
import { Motes } from './oldGate/Motes'
import { NIGHT, nightUniforms } from './oldGate/night'
import { Sky } from './Sky'

/** What is drawn in this scene besides the room: the sky, the fires, and what happens in the arch. */
export function OldGate({ small }: ShowProps) {
  return (
    <>
      <Sky scene={oldGate} code={NIGHT} uniforms={nightUniforms} />
      <Opening />
      <Signs />
      <Mist small={small} />
      <Flames small={small} />
      <Beam />
      <Motes small={small} />
    </>
  )
}
