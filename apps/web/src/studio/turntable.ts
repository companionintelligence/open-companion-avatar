import { Zip, ZipPassThrough } from 'three/addons/libs/fflate.module.js'
export type Capture = {
  consent: boolean
  heightMeters: number
  face: Blob
  body: Blob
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
    outfitColor: job.outfitColor
  }
  const files: Record<string, Blob> = {
    'job.json': new Blob([JSON.stringify(manifest)]),
    [face]: job.face,
    [body]: job.body
  }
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
