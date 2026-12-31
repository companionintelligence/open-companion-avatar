// Texture charts share a geometric edge but sample different photographs.
// Estimate a common colour on each such edge, then feather only the residual
// into a narrow band. Interior detail (eyes, printed patterns) stays sharp.
export function blendCharts(
  data: Uint8Array,
  width: number,
  side: number,
  cells: Int32Array,
  views: number,
  uv: number[],
  detail: boolean,
  faces: ArrayLike<number>,
  firstPortrait = detail ? views - 1 : views
) {
  const patches: number[][] = Array.from({ length: views }, () => [])
  const samples: number[] = []
  const seam = new Uint8Array(cells.length / views)
  const h = data.length / (4 * width)
  let error = 0,
    corrected = 0,
    channels = 0
  for (let i = 0; i < cells.length; i += views) {
    let count = 0
    for (let j = 0; j < views; j++) if (cells[i + j] >= 0) count++
    if (count < 2) continue
    seam[i / views] = 1
    const average = [0, 0, 0]
    for (let j = 0; j < views; j++) {
      const id = cells[i + j]
      if (id < 0) continue
      const x = Math.floor(uv[2 * id] * width)
      const y = Math.floor((uv[2 * id + 1] * data.length) / (4 * width))
      const index = (x + y * width) * 4
      samples.push(index)
      for (let k = 0; k < 3; k++) average[k] += data[index + k] / count
    }
    let start = samples.length - count
    for (let j = 0; j < views; j++) {
      if (cells[i + j] < 0) continue
      const p = samples[start++]
      const list = patches[j]
      list.push(p)
      for (let k = 0; k < 3; k++) {
        const d = average[k] - data[p + k]
        error += Math.abs(d)
        list.push(d)
      }
    }
    channels += 3 * count
    samples.push(-1)
  }
  if (!channels) return { samples: 0, before: 0, after: 0 }
  // At a close viewing distance a single mesh edge spans many texels.
  // Reconcile both sides along the edge as well as at its endpoints.
  for (let f = 0; f < faces.length; f++) {
    const a = faces[f],
      b = faces[f % 3 === 2 ? f - 2 : f + 1]
    if (a >= b || !seam[a] || !seam[b]) continue
    const path: number[] = []
    let steps = 1
    for (let j = 0; j < views; j++) {
      const i = cells[a * views + j],
        k = cells[b * views + j]
      if (i < 0 || k < 0) continue
      const x = uv[i * 2] * width,
        y = uv[i * 2 + 1] * h,
        dx = uv[k * 2] * width - x,
        dy = uv[k * 2 + 1] * h - y
      path.push(j, x, y, dx, dy)
      steps = Math.max(steps, Math.min(14, Math.ceil(Math.hypot(dx, dy) / 3)))
    }
    if (path.length < 10) continue
    for (let t = 1; t < steps; t++) {
      let r = 0,
        g = 0,
        b = 0
      const ids: number[] = []
      for (let j = 0; j < path.length; j += 5) {
        const p =
          (Math.floor(path[j + 1] + (path[j + 3] * t) / steps) +
            Math.floor(path[j + 2] + (path[j + 4] * t) / steps) * width) *
          4
        ids.push(p)
        r += data[p]
        g += data[p + 1]
        b += data[p + 2]
      }
      for (let j = 0; j < ids.length; j++) {
        const p = ids[j]
        patches[path[5 * j]].push(
          p,
          r / ids.length - data[p],
          g / ids.length - data[p + 1],
          b / ids.length - data[p + 2]
        )
      }
    }
  }
  const sums = new Float32Array(side * side * 4)
  const touched = new Int32Array(side * side)
  // A second, narrow pass resolves high-frequency differences left by
  // the broad exposure correction. Area weights stay local to each chart.
  for (let pass = 0; pass < 2; pass++) {
    if (pass) {
      for (const p of patches) p.length = 0
      for (let start = 0; start < samples.length; ) {
        let end = start
        while (samples[end] >= 0) end++
        const mean = [0, 0, 0]
        for (let i = start; i < end; i++) for (let k = 0; k < 3; k++) mean[k] += data[samples[i] + k] / (end - start)
        for (let i = start; i < end; i++) {
          const p = samples[i],
            tile = Math.floor(p / 4 / width / side) * (width / side) + Math.floor(((p / 4) % width) / side)
          patches[tile].push(p, mean[0] - data[p], mean[1] - data[p + 1], mean[2] - data[p + 2])
        }
        start = end + 1
      }
    }
    for (const [tile, list] of patches.entries()) {
      if (!list.length) continue
      const factor = tile >= firstPortrait ? 4.5 : 1.25
      const radius = pass ? Math.ceil(factor * 3) : Math.min(42, Math.max(6, Math.round(0.009 * side * factor)))
      const ox = (tile % (width / side)) * side,
        oy = Math.floor(tile / (width / side)) * side
      const kernel = new Float32Array(radius * radius + 1)
      for (let j = 0; j < kernel.length; j++) kernel[j] = (1 - j / (radius * radius)) ** 2
      let count = 0
      for (let i = 0; i < list.length; i += 4) {
        const cx = ((list[i] / 4) % width) - ox,
          cy = Math.floor(list[i] / 4 / width) - oy
        for (let y = Math.max(0, cy - radius); y <= Math.min(side - 1, cy + radius); y++) {
          for (let x = Math.max(0, cx - radius); x <= Math.min(side - 1, cx + radius); x++) {
            const d = (x - cx) ** 2 + (y - cy) ** 2
            if (d >= kernel.length - 1) continue
            const p = (x + y * side) * 4
            if (!sums[p + 3]) touched[count++] = p
            const w = kernel[d] ** 2
            sums[p + 3] += w
            for (let k = 0; k < 3; k++) sums[p + k] += list[i + 1 + k] * w
          }
        }
      }
      for (let i = 0; i < count; i++) {
        const p = touched[i]
        const dest = 4 * (ox + ((p / 4) % side) + width * (oy + Math.floor(p / 4 / side)))
        const weight = 1 / (0.055 + sums[p + 3])
        for (let k = 0; k < 3; k++) {
          const v = data[dest + k] + sums[p + k] * weight
          data[dest + k] = Math.max(0, Math.min(255, Math.round(v)))
        }
        sums.fill(0, p, p + 4)
      }
    }
  }
  for (let start = 0; start < samples.length; ) {
    let end = start
    while (samples[end] >= 0) end++
    for (let k = 0; k < 3; k++) {
      let average = 0
      for (let j = start; j < end; j++) average += data[samples[j] + k] / (end - start)
      for (let j = start; j < end; j++) corrected += Math.abs(data[samples[j] + k] - average)
    }
    start = end + 1
  }
  return {
    samples: channels / 3,
    before: error / channels,
    after: corrected / channels
  }
}
