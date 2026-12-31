import { Mesh, Scene, SkinnedMesh, Triangle, Vector3, type Object3D } from 'three'
import { anchors, deformFace } from './faceShape'
import { humanForm } from './realBody'
import { realExpressions } from './realExpressions'
import { describe, expect, it } from 'vitest'
import { createAvatar, disposeAvatar, people, poseHumanFace } from './index'
import { brows } from './portraits'

// Find individual connected fibers. Rim strips also live on the lash mesh.
function roots(mesh: Mesh, width: number) {
  const links = mesh.geometry.index!.array
  const list: number[] = []
  let start = 0,
    end = 0
  for (let i = 0; i < links.length; i += 3) {
    const a = links[i],
      b = links[i + 1],
      c = links[i + 2]
    if (Math.min(a, b, c) > end) {
      if (end - start + 1 === width) list.push(start)
      start = end + 1
    }
    end = Math.max(end, a, b, c)
  }
  if (end - start + 1 === width) list.push(start)
  return list
}

function probes(scene: Object3D) {
  const mesh = (name: string) => scene.getObjectByName(name) as Mesh
  const face = mesh('Expression')
  const {
    index,
    attributes: { uv },
  } = face.geometry
  const scratch = new Vector3()
  const candidates: number[] = []
  for (let i = 0; i < index!.count; i += 3) {
    const k = index!.getX(i)
    const v = uv.getX(k) * 2048 - 1510
    if (v >= 130 && v <= 244 && Math.abs(uv.getY(k) * 2048 - 990) < 175) candidates.push(i)
  }
  const surface = () => {
    const vertices = new Map<number, Vector3>()
    const vertex = (i: number) => {
      const j = index!.getX(i)
      if (!vertices.has(j)) vertices.set(j, face.getVertexPosition(j, new Vector3()))
      return vertices.get(j)!
    }
    return candidates.map((i) => new Triangle(vertex(i), vertex(i + 1), vertex(i + 2)))
  }
  const skin = surface()
  const pins = ['Brows', 'Lashes'].flatMap((name) => {
    const hair = mesh(name)
    const ids = roots(hair, name === 'Brows' ? 15 : 18)
    if (name === 'Lashes') expect(ids.length).toBe(366)
    else expect(ids.length).toBeGreaterThan(700)
    return ids
      .filter((_, i) => i % 29 === 0)
      .map((id) => {
        const center = () =>
          hair
            .getVertexPosition(id, new Vector3())
            .add(hair.getVertexPosition(id + 1, scratch))
            .add(hair.getVertexPosition(id + 2, scratch))
            .divideScalar(3)
        const pt = center()
        let nearest = -1,
          error = Infinity
        for (const [i, tri] of skin.entries()) {
          const d = tri.closestPointToPoint(pt, scratch).distanceTo(pt)
          if (d < error) {
            nearest = i
            error = d
          }
        }
        expect(error, name).toBeLessThan(0.000002)
        const bary = skin[nearest].getBarycoord(pt, new Vector3())!
        return { nearest, bary, center, name }
      })
  })
  return () => {
    scene.updateMatrixWorld(true)
    const now = surface()
    for (const { nearest, bary, center, name } of pins) {
      const { a, b, c } = now[nearest]
      const carried = a
        .clone()
        .multiplyScalar(bary.x)
        .addScaledVector(b, bary.y)
        .addScaledVector(c, bary.z)
      expect(carried.distanceTo(center()), name).toBeLessThan(0.000002)
    }
  }
}

describe('surface-bound brows and lashes', () => {
  it('fits all roots after asymmetric landmark displacement before subdivision', () => {
    const scene = new Scene()
    const r = people[0].recipe
    const { body, points, skeleton } = humanForm(scene, r)
    const eye = points[6785 * 3 + 1]
    const offsets = anchors(points).flatMap(({ x, y }) => [
      Math.round(x * 8500),
      Math.round(x * 9500 * Math.exp(-(((y - eye) / 0.026) ** 2))),
      Math.round(520 * Math.sin(x * 104)),
    ])
    const before = points[6785 * 3 + 1]
    deformFace(points, offsets)
    expect(Math.abs(points[6785 * 3 + 1] - before)).toBeGreaterThan(0.001)
    const { geometry, ids } = body()
    const details = realExpressions(
      geometry,
      ids,
      points,
      skeleton,
      r.iris,
      r.hairColor,
      false,
      'natural',
      true,
    )
    const face = new SkinnedMesh(geometry)
    face.bind(skeleton)
    face.name = 'Expression'
    scene.add(face, ...details)
    try {
      scene.updateMatrixWorld(true)
      const verify = probes(scene)
      poseHumanFace(scene, {
        eyeBlinkLeft: 1,
        eyeBlinkRight: 0.35,
        browInnerUp: 0.42,
        mouthSmileLeft: 0.3,
      })
      verify()
      poseHumanFace(scene, {
        eyeLookUpLeft: 0.54,
        eyeLookUpRight: 0.54,
        browOuterUpRight: 0.9,
        viseme_E: 0.82,
      })
      verify()
    } finally {
      disposeAvatar(scene)
    }
  })
  it.each(brows)(
    'retains the same skinned triangles through %s brow, blink and gaze motion',
    (brow) => {
      const r = people[brows.indexOf(brow)].recipe
      const root = createAvatar({ ...r, portrait: { ...r.portrait!, brow } })
      try {
        root.updateMatrixWorld(true)
        const verify = probes(root)
        const poses: Record<string, number>[] = [
          { browInnerUp: 1, browOuterUpLeft: 0.73, browOuterUpRight: 0.94 },
          { eyeBlinkLeft: 1, browDownRight: 0.72 },
          { eyeLookDownLeft: 0.79, eyeLookDownRight: 0.83, cheekSquintRight: 0.35 },
          { eyeWideLeft: 1, eyeWideRight: 0.93, eyeLookInRight: 0.82 },
          { eyeBlinkLeft: 0.6, eyeBlinkRight: 0.7, mouthSmileLeft: 0.86, mouthSmileRight: 0.74 },
        ]
        for (const pose of poses) {
          poseHumanFace(root, pose)
          verify()
        }
      } finally {
        disposeAvatar(root)
      }
    },
  )
})
