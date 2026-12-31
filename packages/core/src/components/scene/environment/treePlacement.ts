import { free, radius as walkerRadius, type Stage } from '@ci-avatar/engine/walk'

/** Keep the entire 63 × 46 cm base clear of scenery, with room around the cat.
 * Floor coordinates are metres. Never mutate the stage shared by other guides. */
export function placeCatTree(stage: Stage) {
  const { start, floor } = stage
  const scale = 1.18
  const radius = Math.hypot(0.315, 0.23) * scale
  const sin = Math.sin(start.yaw)
  const cos = Math.cos(start.yaw)
  for (const side of [-1, 1]) {
    for (const behind of [0.28, 0.02, 0.6]) {
      const x = start.x + side * 0.82 * cos - behind * sin
      const z = start.z - side * 0.82 * sin - behind * cos
      const tree = { x, z, radius }
      if (!free(tree, floor, radius - walkerRadius)) continue
      return {
        x, z, scale, yaw: start.yaw - side * 0.21,
        stage: { ...stage, floor: { ...floor, circles: [...floor.circles, tree] } }
      }
    }
  }
}
