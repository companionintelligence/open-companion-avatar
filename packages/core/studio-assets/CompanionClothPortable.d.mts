// Shared particle contacts used directly by the Studio and offline solvers.
export interface PanelContactData {
  vertices: number[]
  particleByVertex: number[]
  stretchPairs: number[]
  inverseMass: number[]
  columns: number
  selfCollisionDistance?: number
}
export interface ContactStats {
  faces: number
  visits: number
  candidates: number
  contacts: number
  crossings: number
  edgeContacts: number
  betweenGarments: number
  limited: boolean
}
export function layerDistance(columns: number): number
export interface SurfaceData {
  spec: PanelContactData
  indices: ArrayLike<number>
  points: { x: number; y: number; z: number }[]
  rest: Float32Array
  mass?: number[]
}
export function createSurfaceCollision(surfaces: SurfaceData[]): SurfaceCollision | null
export function createSelfCollision(
  panel: PanelContactData,
  indices: ArrayLike<number>,
  points: { x: number; y: number; z: number }[],
  rest: Float32Array,
  inverseMass?: number[]
): SurfaceCollision | null
export interface SurfaceCollision {
  panels: { touched: Uint8Array; stats: ContactStats }[]
  capture(): void
  solve(scale: number): ContactStats
  touched: Uint8Array
  stats: ContactStats
}
export function createHairMotion(paths: { root: number[]; mid: number[]; tip: number[]; normal: number[] }[]): {
  update(seconds: number, head: ArrayLike<number>, breeze?: number): Float32Array
  reset(): void
  rotations: Float32Array
}
