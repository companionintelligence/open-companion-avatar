import { photos, installed } from './photographs'
import { type Character } from './labData'
type Point = { x: number; y: number }
const between = (a: Point, b: Point, k = 0.5) => ({
  x: a.x * (1 - k) + b.x * k,
  y: a.y * (1 - k) + b.y * k,
})

export async function reference(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 24 * 1024 * 1024)
    throw Error('Use a JPEG, PNG or WebP up to 24 MB.')
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas'),
    s = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.round(bitmap.width * s)
  canvas.height = Math.round(bitmap.height * s)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.9)
}
// MediaPipe's +X points right in the photo, +Y down and +Z away from the lens.
// A front-facing actor's anatomical left arm points along the rig's +X.
type Landmark = { x: number; y: number; z: number; visibility?: number }
export function armVectors(m: Landmark[]) {
  const out: number[] = []
  for (const i of [11, 12, 13, 14]) {
    const a = m[i],
      b = m[i + 2]
    if (!a || !b || Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.45) return []
    const x = b.x - a.x,
      y = a.y - b.y,
      z = a.z - b.z,
      d = Math.hypot(x, y, z)
    if (!Number.isFinite(d) || d < 0.025) return []
    out.push(x / d, y / d, z / d)
  }
  return out
}
export async function analyse(c: Character, status: (s: string) => void) {
  if (!c.refs.length) throw Error('Add a reference image first.')
  const design = structuredClone(c)
  const p = design.recipe.portrait!
  let detected = 0,
    pose = false
  const swatches: number[][][] = [[], [], []]
  const looks: string[] = [],
    cuts: string[] = []
  for (const [index, src] of c.refs.entries()) {
    status('Reading reference ' + (index + 1) + ' / ' + c.refs.length)
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (x) => x.charCodeAt(0))
    const file = new File([bytes], 'reference.jpg', { type: src.slice(5, src.indexOf(';')) })
    let arms: number[] = []
    const [photo] = await photos(
      [file],
      installed() ? 'auto' : 'plain',
      () => {},
      (world) => (arms = armVectors(world)),
    ).catch(() => photos([file], 'plain', () => {}))
    const {
      pixels: { width: w, height: h, data },
      points: m,
    } = photo
    function color(i: number, a: Point, r = 0.034) {
      const channels: number[][] = [[], [], []]
      for (let y = Math.floor((a.y - (r * w) / h) * h); y <= Math.ceil(a.y * h + r * w); y += 2)
        for (let x = Math.floor((a.x - r) * w); x <= Math.ceil((a.x + r) * w); x += 2) {
          if (x < 0 || x >= w || y < 0 || y >= h) continue
          const k = w * y + x
          if (m && photo.alpha[k] < 80) continue
          for (let j = 0; j < 3; j++) channels[j].push(data[4 * k + j])
        }
      if (channels[0].length) swatches[i].push(channels.map(median))
    }
    if (!m) {
      if (!index) {
        color(0, { x: 0.5, y: 0.078 })
        color(1, { x: 0.5, y: 0.36 })
        color(2, { x: 0.44, y: 0.925 })
      }
      continue
    }
    detected++
    const neck = between(m[11], m[12]),
      hip = between(m[23], m[24])
    const hHead = neck.y - m[0].y
    const span = Math.abs(m[11].x - m[12].x)
    if (hHead > 0) {
      color(0, { x: m[0].x, y: m[0].y - hHead * 0.72 }, Math.max(0.01, 0.16 * span))
      let length = 0
      for (let i = 0; i < 20; i++) {
        const y = Math.round((m[0].y - i * 0.08 * hHead) * h)
        if (photo.alpha[y * w + Math.floor(m[0].x * w)] > 128) length = i
      }
      cuts.push(length >= 15 ? 'coils' : length >= 12 ? 'sweep' : 'crop')
    }
    color(1, between(neck, hip, 0.42), span * 0.23)
    if (m[31].y < 1 && m[31].y > 0) color(2, between(m[27], m[31]), span * 0.1)
    const thigh = between(hip, between(m[25], m[26]), 0.53)
    const filled = photo.alpha[Math.floor(thigh.y * h) * w + Math.floor(thigh.x * w)] > 140
    const hem = Math.abs(m[13].x - m[14].x) * w
    if ([m[23], m[24], m[25], m[26]].every((v) => v.y >= 0 && v.y < 1))
      looks.push(
        filled && Math.abs(m[25].x - m[26].x) > span * 0.42
          ? 'skirt'
          : hem > 1.7 * span * w
            ? 'tee'
            : 'denim',
      )
    if (index === 0) {
      if (arms.length === 12) {
        design.shot.arms = arms
        design.shot.pose = 'reference'
        pose = true
      }
    }
  }
  const colors = swatches.map((list) =>
    list.length
      ? '#' +
        [0, 1, 2]
          .map((i) =>
            Math.round(median(list.map((v) => v[i])))
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
      : null,
  )
  if (colors[0]) design.recipe.hairColor = colors[0]
  if (colors[1]) design.recipe.top = colors[1]
  if (colors[2]) design.recipe.shoes = colors[2]
  const mode = (xs: string[]) =>
    xs.sort((a, b) => xs.filter((x) => x === b).length - xs.filter((x) => x === a).length)[0]
  if (cuts.length) p.cut = mode(cuts) as typeof p.cut
  if (looks.length) p.look = mode(looks) as typeof p.look
  return { design, detected, pose }
}
function median(a: number[]) {
  return a.sort((a, b) => a - b)[Math.floor(a.length / 2)]
}
