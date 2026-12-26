import { Bvh, useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useMemo } from 'react'
import {
  Euler,
  Quaternion,
  RepeatWrapping,
  ShaderChunk,
  SRGBColorSpace,
  type IUniform,
  type Mesh,
  type MeshBasicMaterial,
  type Object3D,
  type Texture
} from 'three'
import { director, StageState } from '../../../services/stage'
import { GRAIN } from './grain'
import { lightOf } from './levels'
import { usePictures } from './pictures'
import { Ready } from './Ready'
import { RoomLamp } from './RoomLamp'
import { EnvironmentBoundary } from './StudioEnvironment'
import type { BakedRoomSpec, Effect } from './scenes/sceneSpec'

/** A piece of the room that moves, or comes and goes, as `moving` in `scripts/rooms/kit.py` set it up. */
interface Piece {
  node: Object3D
  /** Radians a second about its own x, y and z. */
  spin?: readonly [number, number, number]
  /** Radians about the same: how far it swings out whenever its thing is switched, as a bell does that is rung. */
  swing?: readonly [number, number, number]
  /** How it hangs when it is still. */
  rest: Quaternion
  /** Seconds since it was last set swinging. Undefined while it hangs still. */
  since?: number
  /** Whether its thing was on a moment ago, and in which visit that was. */
  was?: boolean
  visit?: number
  /** The thing it belongs to: it then turns only while that is on. */
  thing?: string
  when?: 'on' | 'off'
  /** How much of its speed it has, from 0 to 1. A wheel takes a moment to start and to stop. */
  pace: number
}

/** How far a hand's breadth of bell is out after so many seconds, as a share of where a pull at its cord sends it. */
const swung = (t: number) => Math.sin(t * 7.8) * Math.exp(-t / 1.3)
const [turn, away] = [new Quaternion(), new Euler()]

/** Light that comes and goes: the picture of where it falls, and how much of it there is at this moment. */
interface Glow {
  picture: Texture
  level: IUniform<number>
  /** The brightest light the picture can hold, as a multiple of white. */
  headroom: number
}

/**
 * Reads the texture where the face is. At an edge the middle of a pixel can lie just beside it, and a dark face would
 * shine there in the colour of whatever is next to it on the texture. Then it adds the light of what is on. A night has
 * few steps between one dark and the next, which would show as rings on a plain wall, so one that is `dark` gets grain.
 */
const insideFace =
  (glows: readonly Glow[], dark: boolean): MeshBasicMaterial['onBeforeCompile'] =>
  (shader) => {
    const from = (chunk: string) => chunk.replace('varying vec2 vMapUv', 'centroid varying vec2 vMapUv')
    const { uv_pars_vertex, uv_pars_fragment } = ShaderChunk
    shader.vertexShader = shader.vertexShader.replace('#include <uv_pars_vertex>', from(uv_pars_vertex))
    glows.forEach(({ picture, level }, i) => {
      shader.uniforms[`glowPicture${i}`] = { value: picture }
      shader.uniforms[`glowLevel${i}`] = level
    })
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <uv_pars_fragment>',
        from(uv_pars_fragment) +
          glows.map((_, i) => `\nuniform sampler2D glowPicture${i};\nuniform float glowLevel${i};`).join('')
      )
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>' +
          glows
            .map(
              ({ headroom }, i) =>
                `\ndiffuseColor.rgb += texture2D(glowPicture${i}, vMapUv).rgb * (glowLevel${i} * ${headroom.toFixed(4)});`
            )
            .join('')
      )
    if (dark) shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', GRAIN)
  }

/** The effects of a scene that light its walls, by the name of the picture. */
const glowsOf = (effects: Readonly<Record<string, Effect>> = {}) =>
  Object.entries(effects).flatMap(([id, { glow }]) => (glow ? [{ id, glow }] : []))

/** `light-fire.webp` is the layer `fire`. */
const layerIn = (file: string) => /light-([\w-]+)\.webp$/.exec(file)?.[1] ?? ''

interface WallsProps extends Pick<BakedRoomSpec, 'model'> {
  effects?: Readonly<Record<string, Effect>>
  onReady?: () => void
}

function Walls({ model, effects, onReady }: WallsProps) {
  const [lit, files] = useMemo(() => {
    const lit = glowsOf(effects)
    return [lit, lit.map(({ glow }) => glow)]
  }, [effects])
  usePictures.preload(files, 'as in models')
  const { scene } = useGLTF(model)
  const pictures = usePictures(files, 'as in models')
  const [room, pieces, maps] = useMemo(() => {
    const copy = scene.clone(true)
    const pieces: Piece[] = []
    const maps = new Set<Texture>()
    for (const picture of pictures) {
      picture.colorSpace = SRGBColorSpace
      picture.wrapS = picture.wrapT = RepeatWrapping
      picture.anisotropy = 8
      picture.needsUpdate = true
    }
    copy.traverse((node) => {
      const { spin, swing, thing, when } = node.userData
      if (spin || swing || when)
        pieces.push({ node, spin, swing, rest: node.quaternion.clone(), thing, when, pace: thing ? 0 : 1 })
      const material = (node as Mesh).material as MeshBasicMaterial | undefined
      if (!material?.map) return
      // The texture holds light brighter than white by keeping all of it that many times darker.
      const { headroom = 1, layers = {} } = material.userData
      material.color.setScalar(headroom)
      material.map.anisotropy = 8
      maps.add(material.map)
      const dark = headroom < 1
      material.onBeforeCompile = insideFace(
        lit.map(({ id, glow }, i) => ({
          picture: pictures[i],
          level: lightOf(id),
          headroom: layers[layerIn(glow)] ?? headroom
        })),
        dark
      )
      material.customProgramCacheKey = () => `baked ${dark} ${lit.map(({ glow }) => glow).join()}`
      material.needsUpdate = true
    })
    return [copy, pieces, maps]
  }, [scene, lit, pictures])
  // On a page that goes on to another place, that one needs the room on the graphics card.
  useEffect(() => () => maps.forEach((map) => map.dispose()), [maps])
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useFrame((_, dt) => {
    const t = Math.min(dt, 0.1)
    const { visit } = StageState.get()
    for (const piece of pieces) {
      const on = !piece.thing || director.using.includes(piece.thing)
      if (piece.when) piece.node.visible = on === (piece.when === 'on')
      if (piece.swing) {
        // What is on, or off again, as a visit begins was not switched just now.
        if (piece.visit === visit && on !== piece.was && !still.matches) piece.since = 0
        piece.was = on
        piece.visit = visit
        if (piece.since !== undefined) {
          piece.since += t
          const [x, y, z] = piece.swing
          const out = piece.since < 8 ? swung(piece.since) : 0
          if (!out) piece.since = undefined
          piece.node.quaternion.copy(piece.rest).multiply(turn.setFromEuler(away.set(x * out, y * out, z * out)))
        }
      }
      if (!piece.spin || still.matches) continue
      piece.pace += Math.max(-t, Math.min(t * 1.5, (on ? 1 : 0) - piece.pace))
      const [x, y, z] = piece.spin
      const by = piece.pace * t
      piece.node
        .rotateX(x * by)
        .rotateY(y * by)
        .rotateZ(z * by)
    }
  })
  // With each order the camera looks how much room there is behind it. Without a search tree that look tries every
  // triangle of the walls, and holds a phone up for several frames.
  return (
    <Ready model={scene} pictures={pictures} onReady={onReady}>
      <Bvh firstHitOnly strategy={0} maxLeafTris={150}>
        <primitive object={room} dispose={null} />
      </Bvh>
    </Ready>
  )
}

/**
 * A room from `scripts/rooms`: one mesh with its light baked into one texture, and the pieces in it that move. `onReady`
 * is told when its walls are there to be seen, and they are seen from then on unless `shown` holds them back. Its lamps
 * are there from the start, because a lamp more has every shader built anew.
 */
export function BakedRoom({ model, lights, effects, shown = true, onReady }: BakedRoomSpec & WallsProps & { shown?: boolean }) {
  return (
    <>
      {lights.map((light, i) => (
        <RoomLamp key={i} {...light} />
      ))}
      <EnvironmentBoundary fallback={null}>
        <Suspense fallback={null}>
          <group visible={shown}>
            <Walls model={model} effects={effects} onReady={onReady} />
          </group>
        </Suspense>
      </EnvironmentBoundary>
    </>
  )
}
