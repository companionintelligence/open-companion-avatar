import { readFileSync } from 'node:fs'
import { Box3, type Group, Vector3 } from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { describe, expect, it } from 'vitest'
import { createAnimalRig, type AnimalFrame } from './animalRig'

// Exercise the shipped skeleton, tracks and skinned mesh. Image decoding needs
// a browser and has no bearing on the posed bounds.
const file = new URL('../../../../../../assets/avatars/maine-coon-cat-rigged.glb', import.meta.url)
const cat = await new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .register(parser => {
    parser.json.materials = [{}]
    return { name: 'skip-images' }
  })
  .parseAsync(new Uint8Array(readFileSync(file)).buffer, '')
const rest: AnimalFrame = { speed: 0, speaking: 0, action: 'idle' }

function mount() {
  const scene = clone(cat.scene) as Group
  const rig = createAnimalRig(scene, cat.animations)
  const pose = (frame: Partial<AnimalFrame>, seconds: number) => {
    rig.update(seconds, { ...rest, ...frame })
    rig.object.updateMatrixWorld(true)
  }
  const joint = (name: string) => scene.getObjectByName(name)!
  const point = (name: string) => joint(name).getWorldPosition(new Vector3())
  const bounds = () => new Box3().setFromObject(rig.object, true)
  return { ...rig, pose, joint, point, bounds }
}

describe('Maine Coon native motion', () => {
  it('places the skinned paws at ground level with the head forward, including sleep and the upright trick', () => {
    const cat = mount()
    for (const [action, t, low, high] of [
      ['idle', 0, 0.56, 0.60],
      ['sleep', 0.75, 0.20, 0.24],
      ['idle', 0.72, 0.56, 0.60],
      ['act-cute', 4.28, 0.66, 0.89]
    ] as const) {
      cat.pose({ action }, t)
      const box = cat.bounds()
      expect(Math.abs(box.min.y)).toBeLessThan(0.012)
      expect(box.max.y).toBeGreaterThan(low)
      expect(box.max.y).toBeLessThan(high)
      if (action === 'idle') {
        expect(cat.point('head').z).toBeGreaterThan(0.14)
        const torso = cat.point('hips').lerp(cat.point('chest'), 0.5)
        expect(Math.abs(torso.x) + Math.abs(torso.z)).toBeLessThan(0.02)
      }
    }
    cat.dispose()
  })

  it('curls into a sideways nap, with the muzzle toward the viewer and forepaws tucked by the chin', () => {
    const cat = mount()
    cat.pose({ action: 'sleep' }, 0.29)
    expect(cat.bounds().min.y).toBeGreaterThan(-0.012)
    const turning = cat.point('head')
    cat.pose({ action: 'sleep' }, 0.44)
    const head = cat.point('head')
    const jaw = cat.point('jaw')
    expect(turning.z).toBeGreaterThan(head.z)
    expect(head.x - cat.point('hips').x).toBeGreaterThan(0.35)
    expect(jaw.z).toBeGreaterThan(head.z)
    for (const paw of ['frontToeL', 'frontToeR']) expect(cat.point(paw).distanceTo(jaw)).toBeLessThan(0.12)
    cat.pose({}, 0.7)
    expect(cat.point('head').z).toBeGreaterThan(0.14)
    cat.dispose()
  })

  it('matches authored walk, reverse and gallop to travel while leaving translation to the room', () => {
    const cat = mount()
    const preview = mount()
    for (const [speed, action, pace] of [[0.72, 'walk', 0.72], [1.4, 'run', 2.4]] as const) {
      cat.pose({ speed, action: 'sleep' }, 0.6)
      preview.pose({ action }, 0.6 * speed / pace)
      expect(cat.point('frontToeL').distanceTo(preview.point('frontToeL'))).toBeLessThan(0.001)
      expect(cat.object.position.length()).toBe(0)
    }
    cat.pose({ speed: 0.72 }, 0.6)
    const contact = cat.point('rearToeR')
    cat.pose({ speed: 0.72 }, 0.1)
    expect(cat.point('rearToeR').distanceTo(contact)).toBeGreaterThan(0.03)
    cat.pose({ speed: -0.72 }, 0.1)
    expect(cat.point('rearToeR').distanceTo(contact)).toBeLessThan(0.001)
    cat.dispose()
    preview.dispose()
  })

  it('adds a bounded jaw rotation to voice and settles back exactly without altering the other clone', () => {
    const speaking = mount()
    const quiet = mount()
    const jaw = (cat: ReturnType<typeof mount>) => cat.joint('jaw_01').quaternion.clone().normalize()
    const difference = () => jaw(speaking).angleTo(jaw(quiet))
    for (let i = 0; i < 72; i++) {
      speaking.pose({ speaking: 1 }, 1 / 60)
      quiet.pose({}, 1 / 60)
    }
    expect(difference()).toBeCloseTo(0.14, 3)
    speaking.pose({}, 0.6)
    quiet.pose({}, 0.6)
    expect(difference()).toBeLessThan(0.001)
    speaking.pose({ speaking: 1, action: 'sleep' }, 0.7)
    quiet.pose({ action: 'sleep' }, 0.7)
    expect(difference()).toBeLessThan(0.001)
    speaking.dispose()
    quiet.dispose()
  })

  it('returns to a quiet stance when reduced motion stops a trick', () => {
    const cat = mount()
    const idle = mount()
    cat.pose({ action: 'act-cute', speaking: 1 }, 3.3)
    expect(cat.point('head').y).toBeGreaterThan(0.58)
    cat.pose({}, 0)
    expect(cat.point('jaw').distanceTo(idle.point('jaw'))).toBeLessThan(0.001)
    cat.pose({}, 0.01)
    idle.pose({}, 0.01)
    expect(cat.point('jaw').distanceTo(idle.point('jaw'))).toBeLessThan(0.001)
    cat.dispose()
    idle.dispose()
  })

  it('never rewrites cached run or trick tracks when two mounted instances share clips', () => {
    const keys = cat.animations.map(clip => clip.tracks.map(track => track.values.slice()))
    const first = mount()
    const second = mount()
    first.pose({ action: 'act-cute' }, 1.2)
    second.pose({ action: 'run' }, 0.7)
    first.dispose()
    second.dispose()
    for (const [i, clip] of cat.animations.entries()) {
      expect(clip.tracks.every((track, j) => track.values.every((x, k) => x === keys[i][j][k]))).toBe(true)
    }
  })

  it('handles a wake-up interrupted by walking and a StrictMode cleanup cycle', () => {
    const cat = mount()
    cat.pose({ action: 'sleep' }, 0.65)
    cat.pose({}, 0.11)
    const head = cat.point('head')
    cat.pose({ speed: 1.05 }, 0)
    cat.pose({ speed: 1.05 }, 0.001)
    expect(cat.point('head').distanceTo(head)).toBeLessThan(0.01)
    cat.dispose()
    cat.dispose()
    cat.pose({ speed: 1.05 }, 0.75)
    const fresh = mount()
    fresh.pose({ speed: 1.05 }, 0.75)
    expect(cat.point('head').distanceTo(fresh.point('head'))).toBeLessThan(0.001)
    cat.dispose()
    fresh.dispose()
  })
})

it('turns gently towards the viewer without moving the feet or accumulating head rotation', () => {
  const neutral = mount()
  const attention = mount()
  const compare = (look: number) => {
    for (let i = 0; i < 100; i++) {
      neutral.pose({}, 1 / 60)
      attention.pose({ look }, 1 / 60)
    }
    expect(neutral.point('frontToeL').distanceTo(attention.point('frontToeL'))).toBeLessThan(0.0001)
    return neutral.joint('head').quaternion.angleTo(attention.joint('head').quaternion)
  }
  expect(compare(0.5)).toBeCloseTo(0.34, 2)
  expect(compare(-1.1)).toBeCloseTo(0.36, 2)
  expect(compare(Math.PI)).toBeLessThan(0.001)
  neutral.dispose()
  attention.dispose()
})
