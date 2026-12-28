import type { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

type View = {
  buffer: number
  byteLength: number
  byteOffset: number
  byteStride?: number
}
type Writer = {
  json: {
    bufferViews: View[]
    meshes: { primitives: { targets?: { POSITION?: number; NORMAL?: number }[] }[] }[]
    accessors: {
      bufferView?: number
      byteOffset?: number
      type: string
      count: number
      componentType: number
      sparse?: unknown
    }[]
  }
  buffers: ArrayBuffer[]
  byteOffset: number
}

// Each expression moves only a small part of the face. Replace the exporter's
// dense morph views before it merges the buffers. Image encoding may still be
// pending at this hook, so leave the writer at the new aligned end offset.
export function sparseExpressions(exporter: GLTFExporter) {
  exporter.register((ctx) => ({
    afterParse() {
      const writer = ctx as unknown as Writer
      const { json, buffers } = writer
      const views = json.bufferViews
      if (
        !buffers ||
        !views ||
        views.length !== buffers.length ||
        views.some((v, i) => v.byteLength !== buffers[i].byteLength)
      )
        return
      const refs = new Uint32Array(views.length)
      for (const a of json.accessors) if (a.bufferView !== undefined) refs[a.bufferView]++
      for (const m of json.meshes)
        for (const p of m.primitives)
          for (const target of p.targets ?? [])
            for (const index of [target.POSITION, target.NORMAL]) {
              if (index === undefined) continue
              const a = json.accessors[index]
              const id = a.bufferView
              if (
                id === undefined ||
                refs[id] !== 1 ||
                a.sparse ||
                a.byteOffset ||
                a.count > 65536 ||
                a.type !== 'VEC3' ||
                a.componentType !== 5126
              )
                continue
              const data = new Float32Array(buffers[id])
              if (data.length !== a.count * 3 || (views[id].byteStride ?? 12) !== 12) continue
              const changed: number[] = []
              for (let i = 0; i < data.length; i += 3)
                if (data[i] || data[i + 1] || data[i + 2]) changed.push(i / 3)
              if (changed.length === 0) changed.push(0)
              if (changed.length * 14 + 256 >= data.byteLength) continue
              const ids = new Uint16Array(changed.length + (changed.length % 2))
              ids.set(changed)
              const values = new Float32Array(changed.length * 3)
              for (let i = 0; i < changed.length; i++) {
                const j = changed[i] * 3
                values[3 * i] = data[j]
                values[3 * i + 1] = data[j + 1]
                values[3 * i + 2] = data[j + 2]
              }
              delete a.bufferView
              delete a.byteOffset
              a.sparse = {
                count: changed.length,
                indices: { bufferView: id, componentType: 5123 },
                values: { bufferView: views.length },
              }
              buffers[id] = ids.buffer
              buffers.push(values.buffer)
              views[id] = {
                buffer: 0,
                byteOffset: 0,
                byteLength: ids.byteLength,
              }
              views.push({
                buffer: 0,
                byteOffset: 0,
                byteLength: values.byteLength,
              })
            }
      writer.byteOffset = 0
      for (const view of views) {
        view.byteOffset = writer.byteOffset
        writer.byteOffset += view.byteLength
      }
    },
  }))
}
