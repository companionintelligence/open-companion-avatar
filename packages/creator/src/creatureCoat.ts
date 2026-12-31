import { Color, MathUtils, type SkinnedMesh } from 'three'
import type { Recipe } from './types'
import type { Profile } from './tailor'

// The torso and the skull each begin with one continuous pelt. Sample
// their markings in bind space so they follow the underlying deformation
// without requiring a texture atlas or a second shell.
export function coat(r: Recipe, head: boolean, profile: Profile[]) {
  const tabby = r.family === 'cat',
    spotted = r.family === 'stag'
  const rows: Profile[] = []
  const count = tabby || spotted ? (head ? 128 : 80) : head ? 40 : 32
  for (const [i, row] of profile.entries()) {
    const [at] = row
    if (i && (tabby || spotted)) {
      const [prev] = profile[i - 1]
      const before = profile[Math.max(0, i - 2)]
      const after = profile[Math.min(i + 1, profile.length - 1)]
      const delta = at - prev
      const resolution = head ? 0.009 : at < -0.29 || at > 0.2 ? 0.032 : 0.01
      const n = Math.ceil((at - prev) / resolution)
      for (let j = 1; j < n; j++) {
        const u = j / n
        // Cubic interpolation preserves the outline and a continuous normal
        // through the original cross sections.
        function smooth(axis: 1 | 2 | 3) {
          const a = profile[i - 1][axis] ?? 0,
            b = row[axis] ?? 0
          const da = ((b - (before[axis] ?? 0)) * delta) / (at - before[0])
          const db = (((after[axis] ?? 0) - a) * delta) / (after[0] - prev)
          return a + (b - a) * u * u * (3 - 2 * u) + u * (1 - u) * ((1 - u) * da - u * db)
        }
        rows.push([MathUtils.lerp(prev, at, u), smooth(1), smooth(2), smooth(3)])
      }
    }
    rows.push(row)
  }
  function paint(mesh: SkinnedMesh) {
    if (!tabby && !spotted) return
    const { position, color } = mesh.geometry.attributes
    const skin = new Color(r.skin),
      hue = tabby ? new Color(r.hairColor) : skin.clone().lerp(new Color('#fff4d9'), 0.82)
    const tint = new Color()
    for (let i = 0; i < rows.length * count; i++) {
      const x = Math.abs(position.getX(i)),
        y = position.getY(i),
        z = position.getZ(i)
      let coverage = 0
      const dab = (distance: number, radius: number, edge: number) => {
        const value = 1 - MathUtils.smoothstep(Math.abs(distance) - radius, -edge, edge)
        coverage = Math.max(coverage, value)
      }
      if (head && tabby) {
        if (y > 0.095 && z > 0.008) {
          const u = MathUtils.smoothstep(y, 0.094, 0.245)
          dab(x, 0.026 * Math.sqrt(u), 0.008)
          if (y > 0.13) dab(x - 0.061 - u * 0.019, 0.022 * Math.sqrt(u), 0.008)
        }
        if (x > 0.189 && z > -0.107 && z < 0.15) {
          const f = (z + 0.107) / 0.257
          const width = 0.015 * Math.sin(Math.PI * f) ** 0.65
          for (const row of [0, 1]) dab(y + 0.049 * row - 0.021 + 0.039 * f, width, 0.009)
        }
      } else if (head && spotted) {
        if (z > 0.123 && y < 0.207 && y > -0.1) {
          const radius = 0.04 * (1 - MathUtils.smoothstep(y, -0.01, 0.208))
          dab(x, radius, 0.009)
        }
        if (z > 0.05 && x > 0.119) {
          for (const [across, level] of [
            [0.167, -0.066],
            [0.188, -0.091],
            [0.211, -0.061]
          ]) {
            dab(Math.hypot(x - across, y - level), 0.013, 0.009)
          }
        }
      } else if (!head && tabby) {
        if (y > 0.658)
          for (let j = 0; j < 3; j++) {
            const u = MathUtils.smoothstep(y, 0.65 + 0.024 * j, 0.909)
            if (u > 0) dab(z - (-0.179 + j * 0.113 - 0.027 * Math.sin(4 * u)), 0.032 * Math.sqrt(u), 0.007)
          }
      } else if (!head && spotted) {
        for (const [at, level, radius] of [
          [-0.189, 0.756, 0.028],
          [-0.129, 0.824, 0.024],
          [-0.063, 0.751, 0.027],
          [0.023, 0.812, 0.026],
          [0.014, 0.689, 0.019]
        ]) {
          dab(Math.hypot(z - at, y - level), radius, 0.009)
        }
      }
      if (coverage > 0) {
        tint.copy(skin).lerp(hue, coverage)
        color.setXYZ(i, tint.r, tint.g, tint.b)
      }
    }
  }
  return { rows, count, paint }
}
