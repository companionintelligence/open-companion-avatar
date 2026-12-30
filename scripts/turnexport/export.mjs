#!/usr/bin/env node
// Usage: node scripts/turnexport/export.mjs /private/JOB_DIR [--fbx] [--usdz]
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readGlb } from '../avatar-mesh.mjs'
import { readProfile, fitField } from './profile.mjs'
import { fitSkeleton, fitPrimitive, reduceMesh } from './geometry.mjs'
import { faceDetail, paintAtlas, atlasBytes } from './textures.mjs'
import { writeProfile } from './write.mjs'

const template = new URL('../../assets/avatars/rocketbox/Female_Adult_07.hd.glb', import.meta.url)
const profiles = [
  { filename: 'avatar.glb', target: 'WebXR close' },
  { filename: 'avatar-low.glb', target: 'WebXR distance and mobile', low: true },
  { filename: 'avatar-portable.glb', target: 'Native and glTF importers', portable: true }
]
function artifact(folder, filename, target, info) {
  const path = join(folder, filename)
  return {
    filename,
    target,
    ...info,
    bytes: statSync(path).size,
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex')
  }
}
export async function exportAvatar(directory, { fbx = false, usdz = false } = {}) {
  const profile = readProfile(directory),
    warp = fitField(profile)
  const destination = join(directory, 'export')
  if (existsSync(destination)) throw Error('An export already exists. Use a fresh job directory.')
  const folder = mkdtempSync(join(directory, '.export-'))
  try {
    const source = readGlb(template)
    const meshes = source.json.meshes.map((mesh, i) =>
      mesh.primitives.map((p) => fitPrimitive(source.readMesh(p, i), warp))
    )
    const low = meshes.map((mm, i) =>
      mm.map((m, j) => reduceMesh(m, source.json.materials[source.json.meshes[i].primitives[j].material].name))
    )
    const binds = fitSkeleton(source.json, warp)
    const detail = await faceDetail(directory, profile.fit)
    const tiles = await paintAtlas(source, profile, detail)
    const files = []
    for (const variant of profiles) {
      const images = await atlasBytes(tiles, source.json.images, variant)
      const info = writeProfile(folder, source, variant.low ? low : meshes, binds, images, variant)
      files.push(artifact(folder, variant.filename, variant.target, info))
    }
    if (fbx || usdz) {
      const mac = '/Applications/Blender 5.app/Contents/MacOS/Blender'
      const blender = process.env.BLENDER || (existsSync(mac) ? mac : 'blender')
      const script = fileURLToPath(new URL('./native.py', import.meta.url))
      execFileSync(
        blender,
        [
          '--background',
          '--factory-startup',
          '--disable-autoexec',
          '--python-exit-code',
          '1',
          '--python',
          script,
          '--',
          folder,
          ...[fbx && 'fbx', usdz && 'usdz'].filter(Boolean)
        ],
        { stdio: 'inherit', timeout: 240000 }
      )
      if (fbx) files.push(artifact(folder, 'avatar.fbx', 'Unity and Unreal', { clips: ['Listen', 'Nod'] }))
      if (usdz) files.push(artifact(folder, 'avatar.usdz', 'Apple Quick Look', { clips: ['Listen'] }))
    }
    const manifest = {
      format: 'companion.turntable.export',
      version: 1,
      template: 'Microsoft Rocketbox Female Adult 07',
      projection: Boolean(detail),
      gnmOffsets: Boolean(profile.fit.faceOffsets),
      files
    }
    writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    writeFileSync(join(folder, 'NOTICE.txt'), readFileSync(new URL('./NOTICE.txt', import.meta.url)))
    if (profile.fit.faceOffsets) {
      writeFileSync(
        join(folder, 'GNM-NOTICE.txt'),
        readFileSync(new URL('../turntable/GNM-NOTICE.txt', import.meta.url))
      )
      writeFileSync(
        join(folder, 'Apache-2.0.txt'),
        readFileSync(new URL('../third-party/licenses/Apache-2.0.txt', import.meta.url))
      )
    }
    renameSync(folder, destination)
    return manifest
  } catch (error) {
    rmSync(folder, { recursive: true, force: true })
    throw error
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  if (
    !process.argv[2] ||
    process.argv[2].startsWith('--') ||
    process.argv.slice(3).some((a) => !['--fbx', '--usdz'].includes(a))
  )
    throw Error('Pass a private job directory, followed optionally by --fbx or --usdz')
  const result = await exportAvatar(resolve(process.argv[2]), {
    fbx: process.argv.includes('--fbx'),
    usdz: process.argv.includes('--usdz')
  })
  console.log('Created', result.files.map((f) => f.filename).join(', '))
}
