import { Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createHarbourCast, HANDOFF_SECONDS } from './index.js'

describe('Harbour scene adapter', () => {
  it.each(['reel', 'tin'] as const)('rotates both sets of marks and gaze with the %s bench', (prop) => {
    const scene = new Group()
    const cast = createHarbourCast(scene, '/local/')
    const origin = cast.bench(prop, { x: 0, y: 0, z: 0, yaw: 0 })
    const site = { x: -4, y: 1.3, z: 2, yaw: 0.7 }
    const rotated = cast.bench(prop, site)
    const check = (a: { x: number; y: number; z: number }, b: typeof a) => {
      const world = rotated.root.localToWorld(new Vector3().copy(a))
      expect(world.distanceTo(b)).toBeLessThan(1e-6)
    }
    for (const t of [0, HANDOFF_SECONDS * 0.5, HANDOFF_SECONDS]) {
      const first = origin.marks(t)
      const second = rotated.marks(t)
      for (const index of [0, 1] as const) {
        check(first[index], second[index])
        check(first[index].attention!, second[index].attention!)
        expect(second[index].yaw).toBeCloseTo(first[index].yaw + site.yaw)
      }
    }
    cast.dispose()
  })

  it('waits for both participants and leaves the host scene intact on teardown', async () => {
    const room = new Group()
    const wall = new Group()
    room.add(wall)
    const cast = createHarbourCast(room, '/local')
    const bench = cast.bench('reel', { x: 0, y: 0, z: 0, yaw: 0 })
    expect(bench.pose('rose', 'liv', 8)).toMatchObject({ ready: false, holder: 'shelf', door: 0 })
    expect(cast.pose('liv', bench.marks(0)[1], 0)).toBe(false)
    cast.dispose()
    cast.dispose()
    expect(room.children).toEqual([wall])
    expect(bench.root.parent).toBeNull()
    expect(() => bench.pose('rose', 'liv', 1)).toThrow(/disposed/)
    await expect(cast.load('rose')).rejects.toThrow(/disposed/)
  })
})
