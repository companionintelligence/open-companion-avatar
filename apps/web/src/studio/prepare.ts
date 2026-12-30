import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js'

export type Job = {
  version: 1
  source: 'photo' | 'scan' | 'lam'
  name: string
  consent: boolean
  lighting: number
  neck?: string
}

// Keep original media and metadata inside a local archive. The worker checks
// the actual contents again before decoding them. File names never leave here.
export async function prepare(file: Blob, job: Job) {
  if (!job.consent) throw Error('Confirm permission first.')
  const max = { photo: 16, scan: 96, lam: 32 }[job.source]
  if (!file.size || file.size > max * 1024 * 1024) throw Error('Choose a source up to ' + max + ' MiB.')
  const h = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const starts = (...values: number[]) => values.every((v, i) => h[i] === v)
  const name =
    job.source === 'photo'
      ? starts(255, 216, 255)
        ? 'portrait.jpg'
        : starts(137, 80, 78, 71, 13, 10, 26, 10)
          ? 'portrait.png'
          : null
      : job.source === 'scan' && starts(112, 108, 121)
        ? 'scan.ply'
        : job.source === 'lam' && starts(80, 75, 3, 4)
          ? 'head.zip'
          : null
  if (!name) throw Error('Choose a file that matches the selected source type.')
  const archive = zipSync(
    { 'job.json': strToU8(JSON.stringify(job)), [name]: new Uint8Array(await file.arrayBuffer()) },
    { level: 0 }
  )
  return new Blob([archive.buffer as ArrayBuffer], { type: 'application/zip' })
}
