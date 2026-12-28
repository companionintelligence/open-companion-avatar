import { Color, MathUtils, Vector3, type MeshStandardMaterial, type SkinnedMesh } from 'three'
import { bodyViews, fabricHeight, fabricWidth, type BodyFit } from './design'
import { armWidth, decodeMap, legStart, shoeStart } from './fabricCapture'

type Part = 'top' | 'bottom' | 'shoes'
const { clamp, lerp, smoothstep } = MathUtils

// Parameterize the fitted bind pose along each limb. Normalize horizontal
// distances on the *actual* surface of each panel so a narrow or asymmetric
// garment uses the same region of the capture as a wide one.
function coordinates(mesh: SkinnedMesh, part: Part, width: number, height: number) {
  const { position, skinIndex, skinWeight, uv } = mesh.geometry.attributes
  const { bones, boneInverses } = mesh.skeleton
  function joint(name: string) {
    const id = bones.findIndex((b) => b.name === name)
    return new Vector3()
      .setFromMatrixPosition(boneInverses[id].clone().invert())
      .applyMatrix4(mesh.bindMatrix.clone().invert())
  }
  const arm = bones.map((b) => /Arm|Hand/.test(b.name))
  const limbs = ['Left', 'Right'].map((side) => ({
    arm: [joint(side + 'Arm'), joint(side + 'ForeArm'), joint(side + 'Hand')],
    leg: [joint(side + 'UpLeg'), joint(side + 'Leg'), joint(side + 'Foot')]
  }))
  const shoulder = limbs[0].arm[0].y,
    hip = limbs[0].leg[0].y
  const bins = 20
  const sections = Array.from({ length: 3 }, () =>
    Array.from({ length: bins + 1 }, () => ({ left: Infinity, right: -Infinity, back: Infinity, front: -Infinity }))
  )
  const vertices = Array.from({ length: position.count }, (_, i) => {
    const p = new Vector3().fromBufferAttribute(position, i)
    const side = p.x >= 0 ? 0 : 1
    let sleeve = 0
    if (part === 'top')
      for (let j = 0; j < 4; j++) {
        if (arm[skinIndex.getComponent(i, j)]) sleeve += skinWeight.getComponent(i, j)
      }
    const panel = part === 'top' && sleeve < 0.48 ? 2 : side
    let x = p.x,
      z = p.z,
      t = (shoulder - p.y) / (shoulder - hip)
    if (panel !== 2) {
      const path = part === 'top' ? limbs[side].arm : limbs[side].leg
      if (part === 'shoes') t = 1 - p.y / path[2].y
      else {
        const j = p.y > path[1].y ? 0 : 1
        const axis = path[j + 1].clone().sub(path[j])
        const offset = p.clone().sub(path[j])
        const fraction = offset.dot(axis) / axis.lengthSq()
        offset.addScaledVector(axis, -fraction)
        t = (j + fraction) / 2
        x = offset.x
        z = offset.z
      }
    }
    const row = clamp(t, 0, 1) * bins
    for (let k = Math.max(0, Math.floor(row) - 1); k <= Math.min(bins, Math.ceil(row) + 1); k++) {
      const s = sections[panel][k]
      s.left = Math.min(s.left, x)
      s.right = Math.max(s.right, x)
      s.front = Math.max(s.front, z)
      s.back = Math.min(s.back, z)
    }
    return { u: uv.getX(i) * width - 0.5, v: uv.getY(i) * height - 0.5, x, z, t, row, panel }
  })
  for (const p of vertices) {
    const a = sections[p.panel][Math.floor(p.row)],
      b = sections[p.panel][Math.ceil(p.row)]
    const q = p.row % 1
    const center = (v: number, min: number, max: number) => (v - (min + max) / 2) / Math.max(0.035, max - min)
    p.x = center(p.x, lerp(a.left, b.left, q), lerp(a.right, b.right, q))
    p.z = center(p.z, lerp(a.back, b.back, q), lerp(a.front, b.front, q))
  }
  return vertices
}

export function fabricPainter(maps: NonNullable<BodyFit['fabricMaps']>) {
  const cameras = bodyViews.flatMap((view) =>
    maps[view]
      ? [
          {
            data: decodeMap(maps[view]),
            x: view === 'left' ? 1 : view === 'right' ? -1 : 0,
            z: view === 'front' ? 1 : view === 'back' ? -1 : 0
          }
        ]
      : []
  )
  return function paint(mesh: SkinnedMesh, part: Part) {
    const material = mesh.material as MeshStandardMaterial
    const canvas = material.map?.image as HTMLCanvasElement | undefined
    const ids = mesh.geometry.index?.array
    if (!canvas?.getContext || !ids) return
    const ctx = canvas.getContext('2d')!
    const w = canvas.width,
      h = canvas.height
    const texture = ctx.getImageData(0, 0, w, h)
    const start = part === 'top' ? 0 : part === 'bottom' ? legStart : shoeStart
    const end = part === 'top' ? legStart : part === 'bottom' ? shoeStart : fabricHeight
    const means = [0, 0, 0]
    let count = 0
    for (const { data } of cameras) {
      for (let i = start * fabricWidth * 3; i < end * fabricWidth * 3; i += 3) {
        if (!(data[i] || data[i + 1] || data[i + 2])) continue
        for (let c = 0; c < 3; c++) means[c] += data[i + c]
        count++
      }
    }
    if (!count) return
    // Use headroom for light markings on dark materials. Compensate in
    // the editable material and flatten the gain on export.
    const gain = new Color().setScalar(1.52).convertSRGBToLinear()
    for (let k = 0; k < 3; k++) means[k] = Math.max(20, means[k] / count)
    const pixels = texture.data
    for (let i = 0; i < pixels.length; i += 4) for (let k = 0; k < 3; k++) pixels[i + k] /= 1.52
    const points = coordinates(mesh, part, w, h)
    const rgb = [0, 0, 0]
    const painted = new Uint8Array(w * h)
    for (let i = 0; i < ids.length; i += 3) {
      const a = points[ids[i]],
        b = points[ids[i + 1]],
        c = points[ids[i + 2]]
      const det = (b.v - c.v) * (a.u - c.u) + (c.u - b.u) * (a.v - c.v)
      if (Math.abs(det) < 1e-7) continue
      const right = Math.min(w - 1, Math.max(a.u, b.u, c.u)),
        bottom = Math.min(h - 1, Math.max(a.v, b.v, c.v))
      const panel = a.panel === b.panel ? a.panel : c.panel
      const span = part !== 'top' ? fabricWidth / 2 : panel === 2 ? fabricWidth - 2 * armWidth : armWidth
      const offset = panel === 2 ? armWidth : panel === 0 ? 0 : fabricWidth - span
      for (let v = Math.max(0, Math.ceil(Math.min(a.v, b.v, c.v))); v <= bottom; v++)
        for (let u = Math.max(0, Math.ceil(Math.min(a.u, b.u, c.u))); u <= right; u++) {
          const index = v * w + u
          if (painted[index]) continue
          const l = ((b.v - c.v) * (u - c.u) + (c.u - b.u) * (v - c.v)) / det
          const m = ((c.v - a.v) * (u - c.u) + (a.u - c.u) * (v - c.v)) / det
          const n = 1 - l - m
          if (l < 0 || m < 0 || n < 0) continue
          const x = a.x * l + b.x * m + c.x * n,
            z = a.z * l + b.z * m + c.z * n,
            t = a.t * l + b.t * m + c.t * n
          if (t < -0.04 || t > 1.05) continue
          const row = start + clamp(t, 0, 1) * (end - start - 1)
          const y = Math.floor(row)
          rgb.fill(0)
          let total = 0
          // Orthographic camera right is +X at front, -X at back, -Z
          // at anatomical left and +Z at anatomical right. Feather seams
          // by incidence and renormalize only over observed texels.
          for (const camera of cameras) {
            const facing = x * camera.x + z * camera.z
            if (facing <= 0) continue
            const weight = facing ** 3
            const col = offset + clamp(0.5 + x * camera.z - z * camera.x, 0, 1) * (span - 1)
            const left = Math.floor(col)
            for (let j = 0; j < 4; j++) {
              const dx = j % 2,
                dy = j >> 1
              const fraction = weight * (dx ? col - left : 1 - col + left) * (dy ? row - y : 1 - row + y)
              if (!fraction) continue
              const id = ((y + dy) * fabricWidth + left + dx) * 3
              const data = camera.data
              if (!(data[id] || data[id + 1] || data[id + 2])) continue
              for (let k = 0; k < 3; k++) rgb[k] += data[id + k] * fraction
              total += fraction
            }
          }
          if (total < 1e-6) continue
          const fade = smoothstep(total, 0.0001, 0.03) * smoothstep(t, -0.04, 0.055) * (1 - smoothstep(t, 0.95, 1.05))
          for (let k = 0; k < 3; k++)
            pixels[index * 4 + k] *= lerp(1, (rgb[k] / total + 6) / (means[k] + 6), fade * 0.94)
          painted[index] = 1
        }
    }
    ctx.putImageData(texture, 0, 0)
    material.map!.needsUpdate = true
    return gain
  }
}
