import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { ClampToEdgeWrapping, LinearFilter, RepeatWrapping, SRGBColorSpace, Vector3, type IUniform } from 'three'
import { lightOf } from '../levels'
import { usePictures } from '../pictures'
import type { SceneSpec } from '../scenes/sceneSpec'

/** What `landscape` in `scripts/rooms/build.py` says about the picture it drew. It is kept in the room's own file. */
interface FarPicture {
  /** The lowest and the highest of it, in degrees above the horizon. */
  low: number
  high: number
  /** Where it was drawn from. */
  from: [number, number, number]
  /** What its white stands for, and that of the picture of each light. */
  headroom: number
  layers: Record<string, number>
}

/** The land around a scene, for the shaders that show it: the sky's, and those of water and ice. A room has none. */
export interface Far {
  /** Has `vec4 farAt(vec3 way)`: the land that way, and in `a` how much of it there is. The rest is sky. */
  glsl: string
  uniforms: Record<string, IUniform>
  /** The middle of it all. A way is looked up from here. */
  from: Vector3
}

const none: string[] = []
const degree = Math.PI / 180
/** `far-fire.webp` is the layer `fire`. */
const layerIn = (file: string) => /far-([\w-]+)\.webp$/.exec(file)?.[1] ?? ''

/**
 * The picture of all that stands far off, which goes all the way round, with the light that the scene's things throw on
 * it. It is finer straight ahead than behind the visitor: the two numbers in `farAt` are those in `landscape`.
 */
export function useFar({ baked, effects }: Pick<SceneSpec, 'baked' | 'effects'>): Far {
  const lit = useMemo(
    () => Object.entries(effects ?? {}).flatMap(([id, { farGlow }]) => (farGlow ? [{ id, farGlow }] : [])),
    [effects]
  )
  const files = useMemo(() => (baked?.far ? [baked.far, ...lit.map(({ farGlow }) => farGlow)] : none), [baked, lit])
  usePictures.preload(files)
  const { scene } = useGLTF(baked!.model)
  const pictures = usePictures(files)
  return useMemo(() => {
    const drawn = scene.userData.far as FarPicture | undefined
    if (!drawn || !pictures.length)
      return { glsl: 'vec4 farAt(vec3 way) { return vec4(0.0); }', uniforms: {}, from: new Vector3(0, 1.6, 0) }
    const { low, high, from, headroom, layers } = drawn
    for (const picture of pictures) {
      picture.colorSpace = SRGBColorSpace
      picture.wrapS = RepeatWrapping
      picture.wrapT = ClampToEdgeWrapping
      // Smaller copies of itself would show as a line behind the visitor, where its two ends meet. It hardly needs them:
      // on most screens it is drawn at about its own size.
      picture.minFilter = LinearFilter
      picture.generateMipmaps = false
      picture.needsUpdate = true
    }
    const uniforms: Record<string, IUniform> = {
      farPicture: { value: pictures[0] },
      farShape: { value: new Vector3(low * degree, (high - low) * degree, headroom) }
    }
    lit.forEach(({ id }, i) => {
      uniforms[`farGlow${i}`] = { value: pictures[i + 1] }
      uniforms[`farLevel${i}`] = lightOf(id)
    })
    const glsl = /* glsl */ `
      uniform sampler2D farPicture;
      uniform vec3 farShape;
      ${lit.map((_, i) => `uniform sampler2D farGlow${i}; uniform float farLevel${i};`).join('\n')}
      vec4 farAt(vec3 way) {
        float turn = atan(way.x, -way.z);
        vec2 at = vec2(
          0.5 + 0.375 * sin(turn * 0.5) + 0.0397887 * turn,
          (asin(clamp(way.y, -1.0, 1.0)) - farShape.x) / farShape.y);
        vec4 land = texture2D(farPicture, at);
        vec3 light = land.rgb * farShape.z;
        ${lit
          .map(
            ({ farGlow }, i) =>
              `light += texture2D(farGlow${i}, at).rgb * (farLevel${i} * ${(layers[layerIn(farGlow)] ?? 1).toFixed(4)});`
          )
          .join('\n')}
        return vec4(light, land.a * step(at.y, 1.0));
      }`
    return { glsl, uniforms, from: new Vector3(...from) }
  }, [scene, pictures, lit])
}
