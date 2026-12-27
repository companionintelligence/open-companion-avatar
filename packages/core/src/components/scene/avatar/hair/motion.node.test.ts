import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Matrix4, Vector3 } from 'three'
import { decodeLocks, makeMotion, outside } from './motion'
import { frontIndices } from './fit'

describe('June museum hair', () => {
  it('removes whole connected sections, leaving even overlapping eyelash vertices intact', () => {
    const depth = new Float32Array([0.09, 0.05, -0.089, -0.089, -0.097, -0.14, -0.09, -0.092])
    expect(frontIndices([0, 1, 2, 3, 4, 5, 3, 6, 7], depth, -0.12)).toEqual([0, 1, 2])
  })

  it('rejects truncated strips before creating a mesh', () => {
    expect(() => decodeLocks(new ArrayBuffer(33 * 18))).toThrow()
    expect(() => decodeLocks(new ArrayBuffer(0))).toThrow()
  })

  it('pushes hair outside even when it is at the exact shoulder centre', () => {
    const p = new Vector3(0.1, -0.1, 0)
    const centre = p.clone()
    outside(p, centre, 0.12, 0.09, 0.1)
    expect(p.distanceTo(centre)).toBeCloseTo(0.09)
    p.x += 1
    outside(p, centre, 0.12, 0.09, 0.1)
    expect(p.x).toBeCloseTo(1.1)
  })

  it('settles long ends against the jacket before the second frame', () => {
    const bytes = readFileSync(new URL('./waves.bin', import.meta.url))
    const shoulders = [new Vector3(0.135, -0.132, 0.01), new Vector3(-0.135, -0.132, 0.01)]
    const frame = new Matrix4()
    for (const hz of [24, 30, 60, 90, 120]) {
      const locks = decodeLocks(new Uint8Array(bytes).buffer)
      const step = makeMotion(locks)
      const positions = locks.geometry.attributes.position.array
      step(frame, 1 / hz, false, shoulders)
      const first = positions.slice()
      step(frame, 1 / hz, false, shoulders)
      let peak = 0
      for (let j = 0; j < first.length; j += 3) {
        const delta = Math.hypot(
          positions[j] - first[j],
          positions[j + 1] - first[j + 1],
          positions[j + 2] - first[j + 2]
        )
        peak = Math.max(peak, delta)
      }
      expect(peak).toBeLessThan(0.005)
      locks.geometry.dispose()
    }
  })

  it('keeps long waves clear of a turning jacket at 24, 60 and 90 Hz', () => {
    const bytes = readFileSync(new URL('./waves.bin', import.meta.url))
    function exercise(hz: number) {
      const locks = decodeLocks(new Uint8Array(bytes).buffer)
      const step = makeMotion(locks)
      const positions = locks.geometry.attributes.position.array
      const normals = locks.geometry.attributes.normal.array
      const matrix = new Matrix4()
      const axis = new Vector3(0, 1, 0)
      const shoulders = [new Vector3(), new Vector3()]
      const tips: number[] = []
      let clearance = 1
      let normalError = 0
      for (let i = 0; i <= 2 * hz; i++) {
        const t = i / hz
        const yaw = 0.82 * Math.sin(Math.PI * Math.min(1, t)) ** 2
        const u = Math.min(1, t / 1.7)
        matrix.makeRotationY(yaw).setPosition(0.65 * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI)), 0, 0)
        shoulders[0].set(0.135, -0.132, 0.01).applyAxisAngle(axis, -yaw * 0.75)
        shoulders[1].set(-0.135, -0.132, 0.01).applyAxisAngle(axis, -yaw * 0.75)
        step(matrix, 1 / hz, false, shoulders)
        for (let j = 0; j < positions.length; j += 6) {
          // Sample the centre between the two edges of each card.
          const x = (positions[j] + positions[j + 3]) / 2
          const y = (positions[j + 1] + positions[j + 4]) / 2
          const z = (positions[j + 2] + positions[j + 5]) / 2
          if (y < 0.02 && locks.weights[j / 6] > 0.18) {
            for (const c of shoulders) {
              const d = Math.hypot((x - c.x) / 0.108, (y - c.y) / 0.083, (z - c.z) / 0.112)
              clearance = Math.min(clearance, d)
            }
          }
          if (i % (hz / 6) === 0 && j % 96 === 90) {
            tips.push(x, y, z)
            const length = Math.hypot(normals[j], normals[j + 1], normals[j + 2])
            normalError = Math.max(normalError, Math.abs(1 - length))
          }
        }
      }
      locks.geometry.dispose()
      expect(clearance).toBeGreaterThanOrEqual(0.995)
      expect(normalError).toBeLessThan(0.001)
      return tips
    }

    const low = exercise(24)
    exercise(60)
    const high = exercise(90)
    // Compare the same instants over two seconds, including the reversal.
    const delta = low.map((v, i) => Math.abs(v - high[i]))
    expect(Math.max(...delta)).toBeLessThan(0.02)
    expect(Math.sqrt(delta.reduce((sum, d) => sum + d * d, 0) / delta.length)).toBeLessThan(0.003)
  })

  for (const name of ['bob', 'pony', 'waves']) {
    it(name + ' has pinned roots, mobile tips, bounded lag, wind response and reset', () => {
      const data = readFileSync(new URL('./' + name + '.bin', import.meta.url))
      const locks = decodeLocks(new Uint8Array(data).buffer)
      const { geometry, vertices, weights } = locks
      expect(geometry.index!.count / 3).toBeLessThan(8000)
      const step = makeMotion(locks)
      const frame = new Matrix4()
      const out = geometry.attributes.position.array
      step(frame, 1 / 60, false, [])
      const neutral = out.slice()
      const peak = () => {
        let greatest = 0
        for (let k = 0; k < out.length; k++) greatest = Math.max(greatest, Math.abs(out[k] - neutral[k]))
        return greatest
      }
      step(frame.makeRotationY(0.27), 1 / 60, false, [])
      expect(peak()).toBeGreaterThan(0.002)
      expect(peak()).toBeLessThan(0.09)
      step(frame.identity(), 3, false, [])
      expect(peak()).toBeLessThan(0.00001)
      for (let f = 0; f < 12; f++) step(frame, 1 / 24, true, [])
      expect(peak()).toBeGreaterThan(0.002)
      // Reduced motion ignores gusts and clears the previous impulse.
      step(frame, 1 / 60, true, [], true)
      expect(peak()).toBeLessThan(0.00001)
      let pinned = true
      for (let i = 0; i < weights.length; i += 16) {
        for (let k = i * 6; k < i * 6 + 6; k++) pinned &&= out[k] === vertices[k]
      }
      expect(pinned).toBe(true)
      geometry.dispose()
    })
  }
})
