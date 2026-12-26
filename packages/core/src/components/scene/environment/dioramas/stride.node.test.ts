import { expect, test } from 'vitest'
import { loadClips } from '../../../../../../engine/src/motion/testing'
import { strideInPlace } from './stride'

test.each(['male', 'female'])(
  '%s footsteps stay over their navigation point throughout a cycle',
  async (file) => {
    const { animations } = await loadClips('animations/rocketbox/rocketbox-anims-' + file + '.glb')
    const source = animations.find((clip) => clip.name === 'walk')!
    const clip = source.clone()
    const stride = strideInPlace(clip)
    const hips = clip.tracks.find((t) => t.name === 'Bip01_Pelvis.position')!
    const original = source.tracks.find((t) => t.name === hips.name)!
    expect(stride).toBeGreaterThan(1)
    expect(stride).toBeCloseTo(original.values.at(-1)!, 3)
    for (let i = 0; i < hips.values.length; i += 3) {
      expect(hips.values[i + 1]).toBe(original.values[i + 1])
      expect(Math.abs(hips.values[i + 2])).toBeLessThan(0.11)
    }
    expect(hips.values.at(-1)).toBeCloseTo(hips.values[2], 4)
  }
)
