import { BufferGeometry, ShapeGeometry, Vector3 } from 'three'
import type { Stage } from '@ci-avatar/engine/walk'
import { outline } from './touchable'

/** Ray target for the walkable surface. Start with the triangulated outlines so
 * concave paths keep their edges, even where the scenery continues beyond them. */
export function walkFloor(stage: Stage, floorHeight?: (x: number, z: number) => number): BufferGeometry {
  const flat = new ShapeGeometry(stage.floor.bounds.map(outline)).rotateX(-Math.PI / 2)
  if (!floorHeight) return flat

  const point = (x: number, z: number) => new Vector3(x, floorHeight(x, z), z)
  const vertices: Vector3[] = []
  // Split the longest edge that needs it. Testing an edge independently of its
  // triangle makes both neighbours split it alike, avoiding gaps at grazing angles.
  const split = (a: Vector3, b: Vector3) => {
    const span = a.distanceToSquared(b)
    if (span > 2 * 2) return span
    if (span < 0.25 * 0.25) return 0
    const height = floorHeight((a.x + b.x) / 2, (a.z + b.z) / 2)
    return Math.abs(height - (a.y + b.y) / 2) > 0.01 ? span : 0
  }
  const refine = (a: Vector3, b: Vector3, c: Vector3, depth = 0) => {
    const ab = split(a, b)
    const bc = split(b, c)
    const ca = split(c, a)
    const longest = Math.max(ab, bc, ca)
    if (!longest || depth >= 16) {
      vertices.push(a, b, c)
      return
    }
    if (longest === bc) [a, b, c] = [b, c, a]
    else if (longest === ca) [a, b, c] = [c, a, b]
    const middle = point((a.x + b.x) / 2, (a.z + b.z) / 2)
    refine(a, middle, c, depth + 1)
    refine(middle, b, c, depth + 1)
  }

  const { position } = flat.attributes
  const corners = Array.from({ length: position.count }, (_, i) => point(position.getX(i), position.getZ(i)))
  const indices = flat.index!.array
  for (let i = 0; i < indices.length; i += 3) {
    refine(corners[indices[i]], corners[indices[i + 1]], corners[indices[i + 2]])
  }
  // Tidewatch and Star Ferry share the terrain API but have level decks.
  return vertices.every((v) => v.y === 0) ? flat : new BufferGeometry().setFromPoints(vertices)
}
