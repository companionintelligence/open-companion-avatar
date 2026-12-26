import { writeFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const [dir, upstream] = process.argv.slice(2)
if (!dir || !upstream)
  throw Error('Pass a generated guide directory and a mesh-2-hair checkout with dependencies installed')
const src = resolve(upstream, 'packages/plugin-mesh2hair/src/mesh2hair')
const { serializeStrandCloudToAlembicBytes } = await import(
  pathToFileURL(resolve(src, 'alembicExporter.ts')).href
)
const { Vector3 } = createRequire(new URL('../packages/core/package.json', import.meta.url))('three')
let seed = 2312
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const r = () => random() * 2 - 1
for (const id of ['bob', 'pony', 'waves']) {
  const data = JSON.parse(readFileSync(dir + '/' + id + '.json', 'utf8'))
  const strands = 72,
    P = 16,
    N = data.guides.length * strands
  const cloud = {
    positions: new Float32Array(N * P * 3),
    colors: new Float32Array(N * P * 3),
    strandGroupIds: new Uint8Array(N),
    strandGuideFlags: new Uint8Array(N),
    strandWidthScales: new Float32Array(N),
    pointsPerStrand: P,
    strandCount: N
  }
  for (const [gi, g] of data.guides.entries())
    for (let j = 0; j < strands; j++) {
      const curve = gi * strands + j,
        s = j <= 1 ? 0 : r(),
        depth = r() * 0.0021,
        phase = random() * 6.28,
        shade = 1 + r() * 0.32,
        fly = j === 3 ? 2.4 : 1
      cloud.strandGuideFlags[curve] = Number(j < 2)
      cloud.strandWidthScales[curve] = (0.84 + random() * 0.31) / fly
      for (let i = 0; i < P; i++) {
        const k = (curve * P + i) * 3,
          off = (gi * P + i) * 6,
          t = i / 15
        const p = new Vector3().fromArray(g.points, i * 3)
        const v = new Vector3().fromArray(data.positions, off + 3).sub(p)
        const n = new Vector3().fromArray(data.normals, off).normalize()
        p.addScaledVector(v, s + 0.095 * Math.sin(t * 9 + phase))
        p.addScaledVector(
          n,
          depth + 0.0009 * fly * Math.cos(phase + t * 12) + r() * 0.00045 + fly * 0.001 * t
        )
        // Match the head socket in the museum FBX. Final Unreal XYZ is glTF ZXY in cm.
        p.x *= -1
        cloud.positions.set(p.toArray(), k)
        cloud.colors.set(
          g.color.map((c) => Math.pow(c, 2.2) * shade * (0.75 + t * 0.4)),
          k
        )
      }
    }
  const opts = {
    coordinateSpace: 'ue5MetaHumanCentimeters',
    sourceMeshFrame: { normalizationScale: 1, normalizationOffset: [0, 0, 0] },
    targetImportFrame: 'ue5XForwardZNegXY',
    physicalFiberDiameterMm: 0.118,
    sourceName: id
  }
  const bytes = serializeStrandCloudToAlembicBytes(cloud, opts)
  console.log(id, N, 'strands', bytes.byteLength, 'bytes')
  writeFileSync(dir + '/' + id + '.abc', bytes)
}
