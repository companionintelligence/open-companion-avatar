import { act, advance, createRoot, extend, type RootState } from '@react-three/fiber'
import { Mesh, type ShaderMaterial, type Vector3, type Vector4 } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { director } from '../../../services/stage'
import { lightOf } from './levels'
import { Shade } from './Shade'
import type { Effect } from './scenes/sceneSpec'

const effects: Record<string, Effect> = {
  torch: { shade: { bright: [0.8, 0.4, 0.2], wide: 0.2, at: [[1, 1.5, -2]] } },
  sunrise: { shade: { bright: [0.5, 0.5, 0.4], wide: 0.1, from: [3, 2, -4] } },
  bell: {}
}

extend({ Mesh })
let root: ReturnType<typeof createRoot>
let floor: Mesh
let time = 0

beforeEach(async () => {
  const canvas = document.createElement('canvas')
  // A finished renderer in place of the options for one needs no WebGL.
  const gl = { render: () => {}, setSize: () => {}, setPixelRatio: () => {}, domElement: canvas }
  root = createRoot(canvas)
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 4, height: 3, top: 0, left: 0 } })
  let state: RootState
  await act(async () => void (state = root.render(<Shade effects={effects} />).getState()))
  floor = state!.scene.children[0] as Mesh
  Object.keys(effects).forEach((id) => (lightOf(id).value = 0))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await act(async () => root.unmount())
})

const frame = () => advance((time += 1 / 60))
const standAt = (x: number, z: number) => vi.spyOn(director, 'position', 'get').mockReturnValue({ x, z })
/** What the shader is told of each lamp: where it is from the host, or which way a sun is, and how bright. */
const told = () => {
  const { from, bright } = (floor.material as ShaderMaterial).uniforms
  return {
    from: (from.value as Vector4[]).map((v) => v.toArray()),
    bright: (bright.value as Vector3[]).map((v) => v.toArray())
  }
}

it('lies under the host, and falls away from where each lamp is', () => {
  lightOf('torch').value = 1
  standAt(0.5, -1)
  frame()
  expect(floor.visible).toBe(true)
  expect(floor.position.toArray()).toEqual([0.5, 0.01, -1])
  // The torch is a place, half a metre to the right and one behind. The sun is as far from everybody: a way, whose
  // height is that over one metre of floor.
  expect(told().from).toEqual([
    [0.5, 1.5, -1, 1],
    [0.6, 0.4, -0.8, 0]
  ])
})

it('is as dark as the lamp is bright', () => {
  standAt(0, 0)
  frame()
  expect(floor.visible).toBe(false)
  lightOf('torch').value = 0.5
  frame()
  expect(floor.visible).toBe(true)
  expect(told().bright).toEqual([
    [0.4, 0.2, 0.1],
    [0, 0, 0]
  ])
})

it('takes no more light from the floor than its lamps give', () => {
  // Read from the shader, which has no other way to be asked here.
  const { fragmentShader } = floor.material as ShaderMaterial
  const [, taken] = fragmentShader.match(/left -= bright\[i\] \* (.+);/)!
  const share = new Function('body', 'past', 'min', 'exp', 'smoothstep', `return ${taken}`)
  const smoothstep = (from: number, to: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - from) / (to - from)))
    return t * t * (3 - 2 * t)
  }
  // Two arms before a body, or a body right behind the feet: never more than the whole lamp, and nearly that at most.
  const shares = [0, 0.5, 1, 2.4].flatMap((body) =>
    [0.01, 0.12, 1, 3].map((past) => share(body, past, Math.min, Math.exp, smoothstep))
  )
  expect(Math.min(...shares)).toBeGreaterThanOrEqual(0)
  expect(Math.max(...shares)).toBeLessThanOrEqual(1)
  expect(Math.max(...shares)).toBeGreaterThan(0.9)
  // What is left is a part of all the light there is: the room's own, which counts as one, and that of each lamp.
  expect(fragmentShader).toContain('vec3 all = vec3(1.0), left = vec3(1.0);')
  expect(fragmentShader).toMatch(/all \+= bright\[i\];\s+left \+= bright\[i\];/)
  expect(fragmentShader).toContain('left = mix(left / all, vec3(1.0), ')
})

it('is not the shadow of a standing body while the host sits', () => {
  lightOf('sunrise').value = 1
  standAt(0, 0)
  vi.spyOn(director, 'seating', 'get').mockReturnValue(1)
  frame()
  expect(floor.visible).toBe(false)
})
