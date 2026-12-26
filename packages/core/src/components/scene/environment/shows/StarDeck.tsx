import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { MirroredRepeatWrapping, RepeatWrapping, SRGBColorSpace, Vector2, Vector3, Vector4 } from 'three'
import { levelOf, sceneTime, still } from '../levels'
import { usePictures } from '../pictures'
import { starDeck } from '../scenes/starDeck'
import { Halos, type Halo } from './Halos'
import { noisePicture, type ShowProps } from './shaderKit'
import { Sky } from './Sky'
import { placeFor, wide } from './starDeck/giant'
import { Hologram } from './starDeck/Hologram'
import { net, type Net } from './starDeck/lattice'
import { lightPaths } from './starDeck/lightPaths'
import { Polish } from './starDeck/Polish'
import { Shield } from './starDeck/Shield'
import { space } from './starDeck/space'
import { Streaks } from './starDeck/Streaks'
import { fastest, steer } from './starDeck/voyage'

const pictures = [
  '/assets/environments/star-deck/show-gas.webp',
  '/assets/environments/star-deck/show-clouds.webp',
  '/assets/environments/star-deck/show-clouds-blue.webp',
  '/assets/environments/star-deck/show-giant.webp'
]

/** The same shield, round the model of the ship over the table. */
const bubble: Net = { at: [-1.62, 1.2, -1.72], radius: 0.34, fine: 4, from: -1, to: 1, bubble: true }

/** The lamps of the room: the opal ball in the window, and those at the helm, over the sofa and over the door. */
const lamps: readonly Halo[] = [
  { at: [-1.189, 0.663, -4.257], color: '#ffcf96', size: 1.1, strength: 0.42 },
  { at: [1.8, 1.27, -1.97], color: '#ffc78a', size: 0.5, strength: 0.4 },
  { at: [-3.46, 2.08, 0.38], color: '#ffcf96', size: 1.5, strength: 0.45 },
  { at: [0, 2.62, 4.2], color: '#ffcf96', size: 1.8, strength: 0.4 }
]

/** What is drawn in this scene besides the room. */
export function StarDeck({ small = false }: ShowProps) {
  const [gas, clouds, clouds2, globe] = usePictures(pictures)
  const uniforms = useMemo(() => {
    gas.wrapS = globe.wrapS = RepeatWrapping
    gas.anisotropy = globe.anisotropy = 8
    for (const picture of [clouds, clouds2, globe]) picture.colorSpace = SRGBColorSpace
    for (const picture of [clouds, clouds2]) picture.wrapS = picture.wrapT = MirroredRepeatWrapping
    for (const picture of [gas, clouds, clouds2, globe]) picture.needsUpdate = true
    return {
      paths: { value: lightPaths() },
      gas: { value: gas },
      clouds: { value: clouds },
      clouds2: { value: clouds2 },
      globe: { value: globe },
      time: sceneTime,
      here: { value: 1 },
      there: { value: 0 },
      rush: { value: 0 },
      gone: { value: 0 },
      noise: noisePicture(),
      turned: { value: new Vector2(1, 0) },
      slide: { value: 0 },
      unrest: { value: 0 },
      bodies: { value: [new Vector4(), new Vector4(), new Vector4()] },
      axis: { value: new Vector3() },
      seam: { value: new Vector3() },
      still
    }
  }, [gas, clouds, clouds2, globe])
  useEffect(() => () => uniforms.paths.value.dispose(), [uniforms])
  // Forward on the way there and backward on the way home, and never from one to the other at once.
  const flight = useMemo(() => ({ level: 0, pace: 0 }), [])
  useFrame(({ gl, size }, dt) => {
    const level = levelOf('helm').value
    // Whoever wears a headset sees far to each side.
    const { bodies, axis, seam } = gl.xr.isPresenting ? wide : placeFor(size.width, size.height)
    uniforms.axis.value = axis
    uniforms.seam.value = seam
    steer(uniforms, bodies, level)
    const { slide, unrest } = uniforms
    // The gas of the hole loses its threads at once, and gathers them again when the ship has come to rest.
    unrest.value += (slide.value - unrest.value) * (1 - Math.exp(-dt * (slide.value > unrest.value ? 25 : 9)))
    const forward = Math.sign(level - flight.level)
    flight.level = level
    flight.pace += (forward * uniforms.rush.value ** 2 - flight.pace) * (1 - Math.exp(-dt * 8))
    uniforms.gone.value += flight.pace * fastest * Math.min(dt, 0.1)
  })
  return (
    <>
      <Sky scene={starDeck} code={space} uniforms={uniforms} />
      <Streaks course={uniforms} small={small} />
      <Shield {...net} course={uniforms} />
      {/* The tree, for the camera: a look how much room there is behind it would go through between the leaves. */}
      <mesh position={[3.1, 1.2, 0.35]} visible={false}>
        <cylinderGeometry args={[0.65, 0.65, 2.2, 8]} />
      </mesh>
      <Polish course={uniforms} />
      <Hologram at={bubble.at} course={uniforms} />
      <Shield {...bubble} course={uniforms} />
      <Halos halos={lamps} />
    </>
  )
}
