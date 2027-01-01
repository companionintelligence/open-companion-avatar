/** Shared by the page and the render host. Plain data, so either side can run the same rules. */

/** What a plugin gives the avatar. Only `live` and `motion` can take part in a conversation. */
export type Role =
  /** Draws a talking portrait while the voice plays. */
  | 'live'
  /** Moves the face of an existing 3D avatar. */
  | 'motion'
  /** Turns a photo into a head that another plugin draws. */
  | 'builder'
  /** Renders a clip to watch later. */
  | 'clip'

export type Accelerator = 'cuda' | 'rocm' | 'metal'

export interface BrowserNeeds {
  webgl2?: true
  webgpu?: true
  /** The `shader-f16` WebGPU feature. */
  shaderF16?: true
}

export interface HostNeeds {
  os: readonly ('linux' | 'mac')[]
  /** Leave out for a build that runs on the processor. */
  accelerator?: Accelerator
  /** The only chip its worker accepts, as the host reports it. */
  chip?: string
  /** Graphics memory with headroom, or main memory for a processor build. Absent when nobody has measured it. */
  memoryMB?: number
  cores?: number
}

/** A run somebody on this project made. A model page’s own claims belong in `note`. */
export interface Measured {
  /** As the machine reports it. Matched against a detected device. */
  device: string
  /** Fast enough for its role. A clip or a head has no deadline, so finishing is enough. */
  keepsUp: boolean
  /** One sentence with the number in it. */
  result: string
}

interface BuildBase {
  id: string
  name: string
  downloadMB?: number
  measured: readonly Measured[]
  /**
   * `app` ships with the app, `host` has a driver in scripts/neural-host, `manual` runs by hand
   * without a driver, and `none` is listed so that nobody has to look it up again.
   */
  support: 'app' | 'host' | 'manual' | 'none'
  /** Higher looks better. Only compared between builds that can run. */
  quality: number
  /** Worth knowing before installing it. */
  note?: string
}

export interface BrowserBuild extends BuildBase {
  runs: 'browser'
  needs: BrowserNeeds
}

export interface HostBuild extends BuildBase {
  runs: 'host'
  needs: HostNeeds
}

export type Build = BrowserBuild | HostBuild

export interface Plugin {
  id: string
  name: string
  role: Role
  source: string
  /** `check` has terms to read before selling anything made with it. `no` excludes commercial use. */
  commercial: 'yes' | 'check' | 'no'
  licence: string
  builds: readonly Build[]
}

export interface BrowserHardware {
  webgl2: boolean
  webgpu: boolean
  shaderF16: boolean
  /** Browsers round this down and stop at 8. Safari and Firefox leave it out. */
  memoryGB?: number
  chip?: string
}

export interface Gpu {
  accelerator: Accelerator
  name: string
  memoryMB: number
  freeMB: number
  /** The processor and the graphics chip use the same memory. */
  shared: boolean
  /** The driver and its runtime are installed and this user may open the device. */
  ready: boolean
}

export interface HostHardware {
  os: 'linux' | 'mac' | 'other'
  arch: string
  cpu: string
  cores: number
  memoryMB: number
  freeMB: number
  diskFreeMB?: number
  gpus: readonly Gpu[]
}

export interface Hardware {
  browser?: BrowserHardware
  host?: HostHardware
}

export type Verdict =
  /** Measured on this very chip, and fast enough. */
  | 'tested'
  /** Meets the requirements. Speed on this chip is not known. */
  | 'likely'
  /** The right kind of chip, but nobody here has run it and it has no adapter. */
  | 'untried'
  /** Runs, but too slowly for its role on this chip. */
  | 'slow'
  /** Cannot run here. */
  | 'no'
  /** That side of the system has not been looked at. */
  | 'unknown'

export interface Fit {
  plugin: Plugin
  build: Build
  verdict: Verdict
  device?: string
  /** Why not, or what to do first. */
  notes: readonly string[]
}
