export const maxHeadBytes: number
export function inspectSnapHead(bytes: ArrayBuffer): {
  generator: string
  byteLength: number
  meshCount: number
  vertices: number
  triangles: number
  skins: number
  joints: number
  morphTargets: number
  animations: number
  meshes: { name: string; vertices: number; triangles: number; tangents: boolean }[]
  images: { name: string; width: number; height: number }[]
}
