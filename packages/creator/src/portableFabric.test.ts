import { expect, it } from 'vitest'
import { type SkinnedMesh } from 'three'
import { createAvatar, disposeAvatar, people } from './index'
import { prepareFittedExport } from './portableFabric'

it.each(people)('binds $name’s fitted outfit to a bounded welded solver panel', ({ recipe }) => {
  const scene = createAvatar(recipe)
  try {
    prepareFittedExport(scene, 13)
    const mesh = scene.getObjectByName('Wolf3D_Outfit_Top') as SkinnedMesh
    const { vertices, particleByVertex, stretchPairs, bendPairs, inverseMass } =
      scene.userData.companionClothSolver.panels[0]
    expect(scene.userData.companionCloth.breeze).toBe(65)
    expect(vertices.length).toBeLessThanOrEqual(8192)
    expect(particleByVertex).toHaveLength(mesh.geometry.attributes.position.count)
    expect(vertices.every((v: number, i: number) => particleByVertex[v] === i)).toBe(true)
    expect(inverseMass.some((m: number) => m > 0)).toBe(true)
    for (const pin of mesh.userData.workshopFabric.pins)
      expect(inverseMass[particleByVertex[pin]]).toBe(0)
    for (const springs of [stretchPairs, bendPairs]) {
      expect(springs.length).toBeGreaterThan(0)
      expect(springs.length % 2).toBe(0)
      expect(springs.length).toBeLessThanOrEqual(vertices.length * 32)
      expect(
        springs.every(
          (id: number, i: number) =>
            id >= 0 && id < vertices.length && (i % 2 || id < springs[i + 1]),
        ),
      ).toBe(true)
    }
  } finally {
    disposeAvatar(scene)
  }
})
