// Boundary to the visual-only build of EnterLocus/locus-web. See scripts/locus/refresh.mjs.
import type { Camera, Group, Mesh, Vector3, WebGLRenderer } from 'three'

type Triple = readonly [number, number, number]
type Manifest = { id: string }
type Air = { sky: string; progress: number; weather: string; amount: number }
type Sun = { directionToSun: Triple; sunLightColor: Triple; panoramaGrade: Triple }
type Staged = { dispose(): void }
type View = Staged & { sunState?: Sun; activeEnvPano: unknown; reflection?: unknown }
type Room = Staged & { field: unknown }
export type Catalog = { rooms: Manifest[]; views: Manifest[]; sharedSky?: unknown }
export function arrivalState(catalog: Catalog, query: string): {
  roomId: string
  viewId: string
  air: Air
  sunHour: number | null
  seatId: string
  roomEV: number
  lightsOn: boolean
  interactiveStates: Record<string, string>
  disc?: unknown
  journey?: { time: number; speed: number }
}
export function computeViewRootYawRadians(room: Manifest, view: Manifest): number
export function computeViewGroundY(room: Manifest): number
export function rotateYawY(v: Triple, radians: number): Triple
export const showSeconds: number
export class ModelTransfers {
  constructor(room: Manifest, view: Manifest, report: (p: { loaded: number; total: number }) => void, compact: boolean)
  room: unknown
  view: unknown
  modules: unknown
  field: unknown
  cancel(): void
}
export class SkyViewRenderer {
  skyGroup: Group
  worldGroup: Group
  prepare(view: Manifest, room: Manifest, options: Record<string, unknown>): Promise<View>
  commit(view: View): void
  updateSunHour(hour: number | null, air: Air): void
  getRoute(): { duration: number; meters: number } | null
  seekJourney(time: number): void
  update(renderer: WebGLRenderer, time: number, dt: number, eye: Vector3, motion: boolean, camera: Camera, air: Air, disc?: unknown): void
  dispose(): void
}
export class RoomRenderer {
  root: Group
  prepare(room: Manifest, options: Record<string, unknown>): Promise<Room>
  commit(room: Room): void
  linkWaterSky(sky: unknown): void
  applyInteractiveStates(states: Record<string, string>, immediate: boolean): void
  applyLightingState(state: { lightsOn: boolean; roomEV: number; disabledLuminaires: Set<string>; activeSeatId: string }): void
  setSpeedKmh(speed: number): void
  updateModuleVisibility(eye: Vector3, density: number, far: number): void
  update(renderer: WebGLRenderer, time: number, dt: number, camera: Camera, motion: boolean): void
  dispose(): void
}
export class Weather {
  mesh: Mesh
  configure(field: unknown, floor: number, vista: boolean, air: Air, light: number): void
  update(time: number, center: Vector3, dt: number): void
  dispose(): void
}
