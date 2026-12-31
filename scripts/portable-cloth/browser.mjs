/* global document */
import { createCloth, readStudioGLB } from '../../packages/core/studio-assets/CompanionClothPortable.mjs'
import { createRenderer } from './renderer.mjs'
import { verifyModel, check } from './check.mjs'

const gl = document.querySelector('canvas').getContext('webgl2', { antialias: true })
const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)

function compareBuffer(handle, expected) {
  const gpu = new Float32Array(expected.length)
  gl.bindBuffer(gl.COPY_READ_BUFFER, handle)
  gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, gpu)
  gl.bindBuffer(gl.COPY_READ_BUFFER, null)
  check(
    gpu.every((x, i) => Number.isFinite(x) && x === expected[i]),
    'Uploaded vertex data is stale'
  )
}

// Swap one of the supplied material inputs at a time while the animated
// pose stays fixed. Count the pixels that actually changed on screen.
function compareMaps(renderer, model, world, morphs) {
  const counts = {}
  const altered = new Uint8Array(pixels.length)
  for (const kind of ['normal', 'metallicRoughness', 'vertexColor']) {
    const affected = renderer.surfaces.filter((surface) => {
      if (kind === 'vertexColor') return surface.colors
      const material = model.document.materials?.[model.meshes.find((mesh) => mesh.node === surface.node).material]
      return kind === 'normal' ? material?.normalTexture : material?.pbrMetallicRoughness?.metallicRoughnessTexture
    })
    if (!affected.length) continue
    const field = kind === 'normal' ? 'normalScale' : 'materialMap'
    const originals = affected.map((s) => s[field])
    for (const s of affected) {
      if (kind === 'vertexColor') {
        gl.bindVertexArray(s.vao)
        gl.disableVertexAttribArray(5)
        gl.bindVertexArray(null)
      } else s[field] = kind === 'normal' ? 0 : s.color
    }
    renderer.draw(world, {}, morphs)
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, altered)
    check(gl.getError() === gl.NO_ERROR, 'Material readback failed')
    affected.forEach((s, i) => {
      if (kind === 'vertexColor') {
        gl.bindVertexArray(s.vao)
        gl.enableVertexAttribArray(5)
        gl.bindVertexArray(null)
      } else s[field] = originals[i]
    })
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== altered[i] || pixels[i + 1] !== altered[i + 1] || pixels[i + 2] !== altered[i + 2]) count++
    }
    if (kind === 'vertexColor' && model.meshes.some((mesh) => mesh.name === 'HairStrands'))
      check(count > 0, 'Hair and face tints did not affect rendered pixels')
    counts[kind] = count
  }
  return counts
}

globalThis.verifyFile = async (file) => {
  const model = readStudioGLB(await file.arrayBuffer())
  const cloth = createCloth(model)
  const renderer = await createRenderer(gl, model, cloth)
  try {
    let changedPixels
    const report = verifyModel(model, cloth, (world, morphs) => {
      renderer.draw(world, {}, morphs)
      for (const surface of renderer.surfaces) {
        if (surface.strand) {
          compareBuffer(surface.position, surface.strand.positions)
          continue
        }
        const deformation = surface.panel ?? morphs.get(surface.node)
        if (!deformation) continue
        compareBuffer(surface.position, deformation.positions)
        compareBuffer(surface.normal, deformation.normals)
      }
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      check(gl.getError() === gl.NO_ERROR, 'GPU readback failed')
      let covered = 0
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] === 255) covered++
      check(covered > pixels.length / 100, 'Avatar was not rendered')
      changedPixels ??= compareMaps(renderer, model, world, morphs)
    })
    return { report, changedPixels }
  } finally {
    renderer.dispose()
    for (const surface of renderer.surfaces)
      check(!gl.isBuffer(surface.position) && !gl.isTexture(surface.bones), 'Leaked GPU resource')
  }
}
