import { describe, expect, it } from 'vitest'
import { guestMesh } from './guestMesh'

const quiet = { open: 0, round: 0, wide: 0 }
const say = { ...quiet, open: 1 }
const distance = (xy: Float32Array, i: number, j: number) =>
  Math.hypot(xy[2 * i] - xy[2 * j], xy[2 * i + 1] - xy[2 * j + 1])

// A sparse synthetic head with MediaPipe indices. Only the rim and one
// cheek are triangulated here so the test needs neither a GPU nor a model.
function fixture(angle = 0) {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
  const put = (i: number, x: number, y: number, z = 0) => {
    points[i] = {
      x: 0.44 + x * Math.cos(angle) - y * Math.sin(angle),
      y: 0.51 + x * Math.sin(angle) + y * Math.cos(angle),
      z,
    }
  }
  const rim = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
    149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ]
  rim.forEach((index, i) => {
    const phase = (i * Math.PI * 2) / rim.length
    put(index, 0.24 * Math.sin(phase), -0.32 * Math.cos(phase), 0.08)
  })
  put(1, 0, 0.01, -0.13)
  put(6, 0, -0.05, -0.07)
  put(33, -0.16, -0.09)
  put(133, -0.065, -0.09)
  put(362, 0.065, -0.09)
  put(263, 0.16, -0.09)
  put(159, -0.11, -0.11)
  put(145, -0.11, -0.07)
  put(386, 0.11, -0.11)
  put(374, 0.11, -0.07)
  put(78, -0.07, 0.13)
  put(308, 0.07, 0.13)
  put(61, -0.08, 0.13)
  put(291, 0.08, 0.13)
  put(13, 0, 0.13)
  put(14, 0, 0.13)
  const edges = [
    { start: 1, end: 33 },
    { start: 33, end: 234 },
    { start: 234, end: 1 },
  ]
  return { points, edges, rig: guestMesh(points, edges) }
}

describe('local guest portrait while the detailed model fits', () => {
  it('keeps the eye surface, mouth opening and anchored background connected to the face', () => {
    const { rig } = fixture()
    expect(rig.triangles).toBeInstanceOf(Uint16Array)
    expect(rig.triangles.length % 3).toBe(0)
    const triangles = Array.from(rig.triangles)
    const bridged = (a: number, b: number) =>
      triangles.some((i, k) => i === a && triangles.slice(k - (k % 3), k - (k % 3) + 3).includes(b))
    expect(bridged(1, 234)).toBe(true)
    expect(bridged(159, 145)).toBe(true)
    expect(bridged(386, 374)).toBe(true)
    expect(bridged(13, 14)).toBe(false)
    const moving = rig.pose(135, say, false)
    expect(moving).toHaveLength(rig.uv.length)
    expect(Math.max(...triangles)).toBeLessThan(moving.length / 2)
    for (const [x, y] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]) {
      const corner = triangles.find((i) => rig.uv[i * 2] === x && rig.uv[i * 2 + 1] === y)
      expect(corner).toBeDefined()
      expect(Array.from(moving.slice(corner! * 2, corner! * 2 + 2))).toEqual([x, y])
    }
  })

  it('moves the nose with depth immediately and closes both lids naturally in one blink', () => {
    const { rig, points, edges } = fixture()
    const rest = rig.uv.slice()
    points[1].z += 0.12
    const shallower = guestMesh(points, edges)
    const start = rig.pose(0, quiet, false)
    const responding = rig.pose(140, quiet, false)
    expect(Math.hypot(responding[2] - start[2], responding[3] - start[3])).toBeGreaterThan(0.003)
    expect(Math.abs(responding[2] - shallower.pose(140, quiet, false)[2])).toBeGreaterThan(0.001)
    const gaps = Array.from({ length: 51 }, (_, i) => {
      const xy = rig.pose(i * 40, quiet, false)
      return Math.max(distance(xy, 159, 145), distance(xy, 386, 374))
    })
    expect(Math.min(...gaps)).toBeLessThan(0.008)
    expect(gaps.filter((x) => x < 0.03).length).toBeLessThan(8)
    expect(rig.uv).toEqual(rest)
  })

  it.each([0, 0.45, -0.61])(
    'opens along the jaw, shapes corners and respects reduced motion at %f radians',
    (angle) => {
      const { rig } = fixture(angle)
      const { uv } = rig
      expect(rig.pose(800, quiet, true)).toEqual(uv)
      const spoken = rig.pose(180, say, true)
      expect(distance(spoken, 13, 14)).toBeGreaterThan(0.02)
      expect(distance(spoken, 13, 14)).toBeLessThan(0.06)
      const down = (i: number) =>
        (spoken[2 * i + 1] - uv[2 * i + 1]) * Math.cos(angle) - (spoken[2 * i] - uv[2 * i]) * Math.sin(angle)
      expect(down(14)).toBeGreaterThan(down(152))
      expect(down(152)).toBeGreaterThan(0.005)
      expect(Math.abs(down(1))).toBeLessThan(0.002)
      expect(distance(rig.pose(0, { ...quiet, round: 1 }, true), 78, 308)).toBeLessThan(distance(uv, 78, 308))
      expect(distance(rig.pose(0, { ...quiet, wide: 1 }, true), 78, 308)).toBeGreaterThan(
        distance(uv, 78, 308)
      )
    }
  )

  it('closes a photographed smile on bilabials without adding its aperture to vowels', () => {
    const { points, edges, rig: closed } = fixture()
    points[13].y -= 0.005
    points[14].y += 0.018
    const smiling = guestMesh(points, edges)
    const pressed = { ...quiet, speaking: true }
    const vowel = { ...say, speaking: true }
    expect(distance(smiling.pose(0, quiet, true), 13, 14)).toBeCloseTo(0.023)
    expect(distance(smiling.pose(0, pressed, true), 13, 14)).toBeLessThan(0.001)
    expect(distance(smiling.pose(0, vowel, true), 13, 14)).toBeCloseTo(
      distance(closed.pose(0, vowel, true), 13, 14),
      4
    )
    expect(smiling.pose(0, quiet, true)).toEqual(smiling.uv)
  })

  it('rejects incomplete face data and invalid triangles before uploading anything', () => {
    const { points, edges } = fixture()
    expect(() => guestMesh(points.slice(0, 300), edges)).toThrow()
    expect(() => guestMesh(points, [...edges, { start: 0, end: 500 }])).toThrow()
    points[1].z = NaN
    expect(() => guestMesh(points, edges)).toThrow()
  })
})
