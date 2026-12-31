import { MathUtils, Vector3 } from 'three'
import type { paint } from './scanTexture'
import type { Camera } from './scanSurface'
import type { HandSample } from './scanHands'
import {
  centerDigits,
  handViews,
  type HandView,
  median,
  error,
  nailColor,
  nailProfile,
  pixel,
  projectHand
} from './scanHandProfile'

type Texel = { c: Camera; x: number; y: number; weight: number; rgb: number[] }

// Texture a facet from a common, well-exposed view. Preserve only the
// local variation relative to its three registered corners. Absolute
// colour still comes from the multi-view estimate on the welded hand.
function detail(a: Texel[], b: Texel[], c: Texel[]) {
  let best = 0
  let transfer: ((wa: number, wb: number, wc: number) => number) | undefined
  for (const p of a) {
    const q = b.find((v) => v.c === p.c),
      r = c.find((v) => v.c === p.c)
    if (!q || !r) continue
    const weight = Math.min(p.weight, q.weight, r.weight)
    if (weight <= best) continue
    const area = Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x))
    if (area < 2) continue
    best = weight
    transfer = (wa, wb, wc) => {
      const rgb = pixel(p.c, p.x * wa + q.x * wb + r.x * wc, p.y * wa + q.y * wb + r.y * wc)
      if (!rgb) return 0
      const base = p.rgb.map((v, k) => v * wa + q.rgb[k] * wb + r.rgb[k] * wc)
      const contrast = rgb.reduce((sum, v, k) => sum + v - base[k], 0) / 3
      return 0.6 * MathUtils.clamp(contrast, -11, 11) * (1 - MathUtils.smoothstep(error(rgb, base), 11, 25))
    }
  }
  return transfer
}

// Register the observed pixels to the nearest section of each finger.
// Using one transform for the entire hand would project the gap between
// fingers onto the skin when the subject flexes between photos.
function observedColor(p: Vector3, normal: Vector3, hand: Vector3[], views: HandView[], tag: number, visible: Texel[]) {
  let best = 0.019 ** 2,
    segment = -1,
    t = 0
  const axis = new Vector3(),
    delta = new Vector3()
  // Between touching fingers a vertex can be closer to the neighbouring
  // bone. Reuse the actual cross-section on the measured curve, including
  // its longitudinal coordinate, on both sides of every atlas seam.
  if (tag) {
    const along = (tag % 1) * 6
    const joint = Math.min(2, Math.floor(along))
    segment = 1 + 4 * ((Math.floor(tag) - 1) % 5) + joint
    t = along - joint
  }
  for (let j = 1; !tag && j < 20; j++) {
    if (j % 4 === 0) continue
    axis.subVectors(hand[j + 1], hand[j])
    const u = MathUtils.clamp(delta.subVectors(p, hand[j]).dot(axis) / axis.lengthSq(), 0, 1)
    const d = delta.addScaledVector(axis, -u).lengthSq()
    if (d < best) {
      best = d
      segment = j
      t = u
    }
  }
  let j = segment,
    end = j + 1
  if (segment < 0) {
    // The palm's four metacarpals meet at the wrist. Use these rays
    // to recover inner surfaces that were hidden against the torso.
    best = 0.037 ** 2
    for (const k of [5, 9, 13, 17]) {
      axis.subVectors(hand[k], hand[0])
      const u = MathUtils.clamp(delta.subVectors(p, hand[0]).dot(axis) / axis.lengthSq(), 0, 1)
      const d = delta.addScaledVector(axis, -u).lengthSq()
      if (d < best) {
        best = d
        j = 0
        end = k
        t = u
      }
    }
    if (j < 0) return
  }
  const candidates: { rgb: number[]; weight: number }[] = []
  for (const { c, points, quality, disparity, color, limit } of views) {
    const facing =
      normal.x * (c.sin - p.x / c.distance) +
      normal.y * (c.verticalScale ? 0 : (0.89 - p.y) / c.distance) +
      normal.z * (c.cos - p.z / c.distance)
    if (facing < 0.04) continue
    const [u, v] = projectHand(p, c)
    const projected = (k: number) => MathUtils.lerp(points[j][k], points[end][k], t)
    const correction = (k: number) => MathUtils.lerp(disparity[j][k], disparity[end][k], t)
    // Keep a small inset to avoid sampling the background at grazing
    // angles. If the edge is unreliable, try the observed centreline.
    for (const inset of [0.18, 0.72]) {
      const x = MathUtils.lerp(u + correction(0), projected(0), inset)
      const y = MathUtils.lerp(v + correction(1), projected(1), inset)
      const rgb = pixel(c, x, y)
      if (!rgb || error(rgb, color) > limit * 1.32) continue
      const weight = quality * facing ** 2 * (1 - inset)
      candidates.push({ rgb, weight })
      if (inset < 0.3 && weight > 0.08) visible.push({ c, x, y, rgb, weight })
      break
    }
  }
  if (!candidates.length || (candidates.length < 2 && !tag)) return
  const center = [0, 1, 2].map((k) => median(candidates.map(({ rgb }) => rgb[k])))
  const value = [0, 0, 0]
  let sum = 0
  for (const { rgb, weight } of candidates) {
    const w = weight / (1 + (error(rgb, center) / 18) ** 2)
    sum += w
    for (let k = 0; k < 3; k++) value[k] += rgb[k] * w
  }
  if (sum < (candidates.length === 1 ? 0.16 : 0.035)) return
  return value.map((v) => v / sum)
}

// Apply the nail's translucent plate after resolving unsupported colours
// so a grazing view cannot leave only half a nail. Match the finger's
// transported pad direction, including opposition at the thumb.
function plate(rgb: number[], tag: number, normal: Vector3, nails: { dorsal: Vector3; rgb?: number[] }[]) {
  const t = 6 * (tag % 1) - 2
  if (t <= 0) return rgb
  const digit = (Math.floor(tag) - 1) % 5
  const nail = nails[digit]
  const { bed, rim, cuticle } = nailProfile(t, normal.dot(nail.dorsal), digit === 0)
  if (nail.rgb) return rgb.map((v, k) => MathUtils.lerp(v * (1 - 0.05 * cuticle), nail.rgb![k], bed))
  return rgb.map((v) => v * (1 - 0.05 * cuticle) + (255 - v) * bed * (0.115 + 0.135 * rim))
}

// A view selected for the full-body mesh can land on a trouser leg or
// outside the original segmentation between digits. Accumulate colours
// across UV seams, preferring the closest matching triangles over padding.
export function fillFingerGaps(
  texture: ReturnType<typeof paint>,
  hands: number[][][],
  cameras: Camera[] = [],
  samples: HandSample[] = []
) {
  const { positions, normals, indices, uv, pixels, size, fingerTags } = texture
  const finish = new Float32Array(positions.length / 3)
  const moving = cameras[0]?.moving
  for (const [side, hand] of hands.entries()) {
    if (hand.length !== 21) continue
    const points = hand.map((p) => new Vector3().fromArray(p))
    const observations = samples.filter((s) => s.side === side)
    // Follow small finger movements in each exposure without moving
    // the rig or changing the scan silhouette to suit one projection.
    const views = centerDigits(points, handViews(points, cameras, observations))
    // A side-on view may contain only clothing at the far hand.
    // Derive a colour prior from the views with a clear gap to the torso.
    const clear = views.filter(({ c, points }) => Math.abs(points[9][0] - c.cx) > 0.235 * c.scale)
    const prior = clear.length < 2 ? undefined : [0, 1, 2].map((k) => median(clear.map((v) => v.color[k])))
    const sources = prior ? views.filter((v) => error(prior, v.color) < 32) : views
    // Fade the registered hand into the forearm in physical space.
    // Extend only while the views show continuous skin. A sleeve or
    // wristband stops the extension, even on a moving subject.
    let cuff = 0
    if (prior) {
      for (let step = 1; step <= (moving ? 9 : 3); step++) {
        let accepted = 0,
          total = 0
        for (const { c, points } of clear) {
          const elbow = c.pose[13 + side]
          if (!elbow || elbow.visibility < 0.55) continue
          const t = step * 0.052
          const rgb = pixel(c, MathUtils.lerp(points[0][0], elbow.x, t), MathUtils.lerp(points[0][1], elbow.y, t))
          if (!rgb) continue
          total++
          if (error(rgb, prior) < 30) accepted++
        }
        if (accepted < 2 || accepted * 2 < total) break
        cuff = step * 0.013
      }
    }
    const axis = points[9].clone().sub(points[0])
    const length = axis.length()
    axis.normalize()
    const palm = points[17]
      .clone()
      .sub(points[5])
      .cross(axis)
      .normalize()
      .multiplyScalar(side ? -1 : 1)
    const nails = [3, 7, 11, 15, 19].map((j) => {
      const inward = j === 3 ? points[8].clone().sub(points[4]).normalize().lerp(palm, 0.42) : palm.clone()
      const dorsal = inward
        .projectOnPlane(points[j + 1].clone().sub(points[j]).normalize())
        .normalize()
        .negate()
      return { dorsal, rgb: nailColor(points, j, dorsal, sources) }
    })
    const region = new Uint8Array(positions.length / 3)
    const coverage = new Float32Array(region.length)
    const colors = new Map<number, number[]>()
    const details = new Map<number, Texel[]>()
    const p = new Vector3(),
      normal = new Vector3(),
      delta = new Vector3()
    for (let i = 0; i < region.length; i++) {
      p.fromArray(positions, i * 3)
      delta.subVectors(p, points[0])
      const along = delta.dot(axis)
      const tag = fingerTags[i]
      if (
        tag ? Math.floor((tag - 1) / 5) !== side : along < -cuff - (prior ? 0.012 : 0) || delta.lengthSq() > 0.235 ** 2
      )
        continue
      const overPalm = along < length && delta.lengthSq() - along * along < (along < 0 ? 0.078 : 0.055) ** 2
      if (!tag && !overPalm && !points.some((q) => q.distanceToSquared(p) < 0.038 ** 2)) continue
      region[i] = 1
      coverage[i] = tag || !prior ? 1 : MathUtils.smoothstep(along, -cuff, moving ? 0.012 - cuff : 0.029)
      // The plate has a narrower highlight than the finger pad. Use
      // the observed distal axis and handedness even with no reliable
      // nail colour. Blend exposed wrist skin out before a sleeve.
      const digit = (Math.floor(tag) - 1) % 5
      const t = 6 * (tag % 1) - 2
      const bed = t > 0 ? nailProfile(t, normal.fromArray(normals, 3 * i).dot(nails[digit].dorsal), digit === 0).bed : 0
      finish[i] = MathUtils.lerp(0.88, 0.69 - 0.31 * bed, coverage[i])
      if (sources.length >= 2) {
        const visible: Texel[] = []
        const color = observedColor(p, normal.fromArray(normals, i * 3), points, sources, tag, visible)
        if (color && visible.length) details.set(i, visible)
        if ((moving || tag || (cuff && along < 0.008)) && prior) {
          // An inward-facing palm can be hidden throughout a video.
          // Fade unsupported or conflicting texels into this hand's
          // measured colour instead of keeping a patch of the torso.
          const confidence = color
            ? 1 - MathUtils.smoothstep(error(color, prior), moving ? 10 : 22, moving ? 32 : 45)
            : 0
          const rgb = color ? color.map((v, k) => MathUtils.lerp(prior[k], v, confidence)) : prior
          colors.set(i, plate(rgb, tag, normal, nails))
        } else if (color && (!prior || error(color, prior) < 36)) colors.set(i, plate(color, tag, normal, nails))
      }
    }
    const sample: number[] = []
    const targets = new Map<number, { distance: number; rgb?: number[]; distal: boolean; fade: number }>()
    const x = (i: number) => uv[i * 2] * size,
      y = (i: number) => uv[i * 2 + 1] * size
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2]
      if (!region[a] || !region[b] || !region[c]) continue
      const u = (x(a) + x(b) + x(c)) / 3,
        v = (y(a) + y(b) + y(c)) / 3
      sample.push(4 * (Math.floor(v) * size + Math.floor(u)))
      const A = colors.get(a),
        B = colors.get(b),
        C = colors.get(c)
      const hasColor = !!(A || B || C)
      const relief =
        details.has(a) && details.has(b) && details.has(c)
          ? detail(details.get(a)!, details.get(b)!, details.get(c)!)
          : undefined
      const distal = fingerTags[a] % 1 > 0.32 && fingerTags[b] % 1 > 0.32 && fingerTags[c] % 1 > 0.32
      const bx = x(b) - x(a),
        by = y(b) - y(a),
        cx = x(c) - x(a),
        cy = y(c) - y(a)
      const det = bx * cy - cx * by
      const left = Math.max(0, Math.floor(Math.min(x(a), x(b), x(c))) - 1)
      const right = Math.min(size - 1, Math.ceil(Math.max(x(a), x(b), x(c))) + 1)
      const top = Math.max(0, Math.floor(Math.min(y(a), y(b), y(c))) - 1)
      const bottom = Math.min(size - 1, Math.ceil(Math.max(y(a), y(b), y(c))) + 1)
      for (let row = top; row <= bottom; row++)
        for (let col = left; col <= right; col++) {
          const key = 4 * (row * size + col)
          // Interpolate on the projected triangle. A centroid lookup can
          // switch abruptly to the next phalanx on long, narrow UV facets.
          // Only dilate far enough for the texture's bilinear footprint.
          const dx = col + 0.5 - x(a),
            dy = row + 0.5 - y(a)
          const s = Math.abs(det) < 1e-6 ? 1 / 3 : (dx * cy - dy * cx) / det
          const t = Math.abs(det) < 1e-6 ? 1 / 3 : (dy * bx - dx * by) / det
          const wa = Math.max(0, 1 - s - t),
            wb = Math.max(0, s),
            wc = Math.max(0, t)
          const total = wa + wb + wc
          const d2 = (dx - (bx * wb + cx * wc) / total) ** 2 + (dy - (by * wb + cy * wc) / total) ** 2
          if (d2 > 2.1) continue
          const distance = d2 + (hasColor ? 0 : 0.3)
          if (distance >= (targets.get(key)?.distance ?? Infinity)) continue
          const sum = (A ? wa : 0) + (B ? wb : 0) + (C ? wc : 0)
          const rgb =
            sum > 1e-6
              ? [0, 1, 2].map((k) => ((A ? wa * A[k] : 0) + (B ? wb * B[k] : 0) + (C ? wc * C[k] : 0)) / sum)
              : (A ?? B ?? C)
          if (relief && rgb && sum > 1e-6) {
            const residual = relief(wa / total, wb / total, wc / total)
            for (let k = 0; k < 3; k++) rgb[k] += residual
          }
          const fade = (coverage[a] * wa + coverage[b] * wb + coverage[c] * wc) / total
          targets.set(key, { distance, rgb, distal, fade })
        }
    }
    if (sample.length < 30) continue
    const color = prior ?? [0, 1, 2].map((k) => median(sample.map((i) => pixels[i + k])))
    // A high-quality but shadowed view can dominate the sampling of a
    // whole hand. Match the low frequency luminance to the registered
    // independent observations. Keep the colour ratios and finger relief.
    let gain = 1
    if (prior && clear.length >= 3 && !moving) {
      const intensity = (rgb: number[]) => (rgb[0] + 2 * rgb[1] + rgb[2]) / 4
      const values = [...colors]
        .filter(([i, rgb]) => !fingerTags[i] && coverage[i] > 0.5 && error(rgb, prior) < 25)
        .map(([, rgb]) => intensity(rgb))
      if (values.length > 20) {
        const center = median(values)
        if (center > 12) gain = MathUtils.clamp(MathUtils.lerp(1, intensity(prior) / center, 0.55), 0.96, 1.04)
      }
    }
    const difference = (i: number) => error([pixels[i], pixels[i + 1], pixels[i + 2]], color)
    const limit = MathUtils.clamp(median(sample.map(difference)) * 3.5, 17, prior ? 24 : 35)
    for (const [i, { rgb, distal, fade }] of targets) {
      if (rgb) {
        const mismatch = error([pixels[i], pixels[i + 1], pixels[i + 2]], rgb)
        // Small tip facets are especially likely to borrow pixels
        // from neighbouring fingers or the background between them.
        // In the middle of the transition the two original camera
        // tiles may also have a seam. Prefer the registered colour
        // there, returning to the detailed atlas on either side.
        const base = distal ? 0.81 : moving ? 0.68 : 0.32 + 1.75 * fade * (1 - fade)
        const blend = MathUtils.lerp(base, 1, MathUtils.smoothstep(mismatch, 5, moving ? 13 : 21))
        for (let k = 0; k < 3; k++) {
          const original = pixels[i + k]
          pixels[i + k] = MathUtils.lerp(original, MathUtils.lerp(original, rgb[k], blend) * gain, fade)
        }
        continue
      }
      if (difference(i) < limit) continue
      let replacement = -1
      for (let r = 1; r <= 5 && replacement < 0; r++)
        for (const j of [i - 4 * r, i + 4 * r, i - 4 * r * size, i + 4 * r * size]) {
          if (targets.has(j) && difference(j) < limit) {
            replacement = j
            break
          }
        }
      for (let k = 0; k < 3; k++) {
        const patch = replacement < 0 ? color[k] : pixels[replacement + k]
        pixels[i + k] = MathUtils.lerp(pixels[i + k], patch, fade)
      }
    }
  }
  return finish
}
