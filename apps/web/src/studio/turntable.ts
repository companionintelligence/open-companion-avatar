import { Zip, ZipPassThrough } from 'three/addons/libs/fflate.module.js'
export type Mark = [number, number]
export type Registration = {
  frame: Blob
  seconds: number
  width: number
  height: number
  points: Mark[]
}

export type Capture = {
  consent: boolean
  heightMeters: number
  face: Blob
  body: Blob
  registration?: Registration
  hairColor?: string
  outfitColor?: string
}

export async function extension(clip: Blob) {
  if (clip.size > 96 * 1024 * 1024 || !clip.size) throw Error('Use a video of up to 96 MiB per turn.')
  const bytes = new Uint8Array(await clip.slice(0, 12).arrayBuffer())
  const tag = (i: number) => String.fromCharCode(...bytes.slice(i, i + 4))
  if (tag(4) === 'ftyp') return tag(8) === 'qt  ' ? 'mov' : 'mp4'
  if (tag(0) === '\x1a\x45\xdf\xa3') return 'webm'
  throw Error('Choose an MP4, MOV or WebM video.')
}

// Use the same image-space rotation and limits as scripts/turntable/prepare.py.
// Normalized coordinates must be converted to pixels *before* measuring roll.
export function alignment({ points, width, height }: Pick<Registration, 'points' | 'width' | 'height'>) {
  if (
    points.length !== 5 ||
    !points.every((p) => p.length === 2 && p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
  )
    throw Error('Mark both pupils, both mouth corners and the chin.')
  const [left, right, lipA, lipB, chin] = points.map(([x, y]) => [x * width, y * height])
  const dx = right[0] - left[0],
    dy = right[1] - left[1]
  const distance = Math.hypot(dx, dy),
    roll = Math.atan2(dy, dx)
  const cx = (left[0] + right[0]) / 2,
    cy = (left[1] + right[1]) / 2
  if (dx <= 0 || Math.abs(roll) > Math.PI / 6 || distance / width <= 0.1 || distance / width >= 0.58)
    throw Error('Mark pupils from left to right on screen. Choose a face tilted 30° or less.')
  const [a, b, jaw] = [lipA, lipB, chin].map(([x, y]) => [
    cx + ((x - cx) * dx + (y - cy) * dy) / distance,
    cy + ((y - cy) * dx - (x - cx) * dy) / distance
  ])
  const span = b[0] - a[0]
  if (
    span <= 0.2 * distance ||
    span >= 1.35 * distance ||
    Math.abs(a[1] - b[1]) > 0.35 * distance ||
    Math.min(a[1], b[1]) <= cy ||
    Math.max(a[1], b[1]) >= jaw[1] ||
    jaw[1] > height
  )
    throw Error('Check both mouth corners from left to right and the bottom of the chin.')
  return { roll, cx: cx / width, cy: cy / height }
}

async function describeRegistration(reg: Registration) {
  const { frame, points, width, height, seconds } = reg
  if (
    Math.max(width, height) !== 1440 ||
    ![width, height].every((n) => Number.isInteger(n) && n >= 128 && n <= 1440) ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    seconds > 60 ||
    frame.size > 4 * 1024 * 1024
  )
    throw Error('Choose another front frame.')
  alignment(reg)
  const bytes = await frame.arrayBuffer()
  const header = new Uint8Array(bytes)
  if (header[0] !== 255 || header[1] !== 216) throw Error('Choose a JPEG front frame.')
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to save manual corrections.')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return { points, width, height, seconds, sha256 }
}

export async function turntableArchive(job: Capture) {
  if (!job.consent) throw Error('Confirm permission first.')
  if (!(job.heightMeters >= 1.2 && job.heightMeters <= 2.3)) throw Error('Enter a height from 120 to 230 cm.')
  for (const c of [job.hairColor, job.outfitColor])
    if (c !== undefined && !/^#[a-f0-9]{6}$/i.test(c)) throw Error('Choose a valid color.')
  const face = 'face.' + (await extension(job.face)),
    body = 'body.' + (await extension(job.body))
  const manifest = {
    format: 'companion.turntable',
    version: 1,
    consent: true,
    heightMeters: job.heightMeters,
    face,
    body,
    hairColor: job.hairColor,
    outfitColor: job.outfitColor,
    registration: job.registration && (await describeRegistration(job.registration))
  }
  const files: Record<string, Blob> = {
    'job.json': new Blob([JSON.stringify(manifest)]),
    [face]: job.face,
    [body]: job.body
  }
  if (job.registration) files['front.jpg'] = job.registration.frame
  // Stream stored entries in bounded slices. No duplicate full-video buffers
  // and no original file names in the archive.
  const chunks: Blob[] = []
  const archive = new Zip((error, data) => {
    if (error) throw error
    chunks.push(new Blob([data as Uint8Array<ArrayBuffer>]))
  })
  for (const [name, file] of Object.entries(files)) {
    const entry = new ZipPassThrough(name)
    archive.add(entry)
    const step = 1024 * 1024
    for (let at = 0; at < file.size; at += step) {
      const bytes = new Uint8Array(await file.slice(at, at + step).arrayBuffer())
      entry.push(bytes, at + step >= file.size)
    }
  }
  archive.end()
  return new Blob(chunks, { type: 'application/zip' })
}
