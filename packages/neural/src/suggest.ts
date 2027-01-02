import type {
  Accelerator,
  Build,
  Fit,
  Gpu,
  Hardware,
  HostBuild,
  HostHardware,
  Plugin,
  Role,
  Verdict
} from './types.ts'

const RUNTIME: Record<Accelerator, string> = {
  cuda: 'an NVIDIA card',
  rocm: 'an AMD graphics chip with ROCm',
  metal: 'an Apple silicon Mac'
}
const gb = (mb: number) => (mb < 1024 ? Math.ceil(mb) + ' MB' : (mb / 1024).toFixed(mb < 10_240 ? 1 : 0) + ' GB')

interface Answer {
  verdict: Verdict
  device?: string
  notes: string[]
}

/** Prefer a compatible chip, then a ready device, then capacity and free memory. */
function bestGpu(host: HostHardware, accelerator: Accelerator, chip?: string): Gpu | undefined {
  return host.gpus
    .filter((gpu) => gpu.accelerator === accelerator)
    .sort((a, b) =>
      (chip ? Number(b.name.includes(chip)) - Number(a.name.includes(chip)) : 0) ||
      Number(b.ready) - Number(a.ready) || b.memoryMB - a.memoryMB || b.freeMB - a.freeMB
    )[0]
}

function speed(build: Build, device: string | undefined): Answer {
  const known = device ? build.measured.find((run) => device.includes(run.device)) : undefined
  if (known) return { verdict: known.keepsUp ? 'tested' : 'slow', device, notes: [known.result] }
  if (build.support === 'none') return { verdict: 'untried', device, notes: [] }
  const elsewhere = build.measured[0]
  return {
    verdict: 'likely',
    device,
    notes: elsewhere ? ['Only timed on ' + elsewhere.device + '. Time it here before relying on it.'] : []
  }
}

function onHost(build: HostBuild, host: HostHardware): Answer {
  const { os, accelerator, chip, memoryMB, cores } = build.needs
  const no = (note: string, device?: string): Answer => ({ verdict: 'no', device, notes: [note] })
  if (host.os === 'other' || !os.includes(host.os))
    return no('Needs ' + os.map((name) => (name === 'mac' ? 'a Mac' : 'Linux')).join(' or ') + '.')
  const gpu = accelerator && bestGpu(host, accelerator, chip)
  if (accelerator && !gpu) return no('Needs ' + RUNTIME[accelerator] + '.')
  const device = gpu ? gpu.name : host.cpu
  if (chip && !device.includes(chip)) return no('Its worker only runs on ' + chip + '.', device)
  if (gpu && !gpu.ready) return no('Found ' + gpu.name + ', but its driver or runtime isn’t ready.', device)
  if (cores && host.cores < cores) return no('Needs ' + cores + ' processor cores.', device)
  const pool = gpu ?? host
  if (memoryMB && pool.memoryMB < memoryMB)
    return no('Needs ' + gb(memoryMB) + ' of memory and this has ' + gb(pool.memoryMB) + '.', device)
  const answer = speed(build, device)
  if (memoryMB && pool.freeMB < memoryMB)
    answer.notes.push('Free ' + gb(memoryMB - pool.freeMB) + ' of memory before starting it.')
  if (build.downloadMB && host.diskFreeMB !== undefined && host.diskFreeMB < build.downloadMB * 1.1)
    answer.notes.push('Not enough disk space to install it: needs ' + gb(build.downloadMB * 1.1) + '.')
  return answer
}

function answerFor(build: Build, { browser, host }: Hardware): Answer {
  if (build.runs === 'host') return host ? onHost(build, host) : { verdict: 'unknown', notes: [] }
  if (!browser) return { verdict: 'unknown', notes: [] }
  const missing = [
    build.needs.webgl2 && !browser.webgl2 && 'WebGL 2',
    build.needs.webgpu && !browser.webgpu && 'WebGPU',
    // Without WebGPU there is no adapter to ask, so the second complaint would say nothing new.
    build.needs.shaderF16 && browser.webgpu && !browser.shaderF16 && 'WebGPU with 16-bit shaders'
  ].filter(Boolean)
  if (missing.length) return { verdict: 'no', device: browser.chip, notes: ['This browser lacks ' + missing.join(' and ') + '.'] }
  return speed(build, browser.chip)
}

export function assess(plugin: Plugin, build: Build, hardware: Hardware): Fit {
  const { verdict, device, notes } = answerFor(build, hardware)
  // Why it can't run here is all there is to say about a build that can't.
  return { plugin, build, verdict, device, notes: build.note && verdict !== 'no' ? [...notes, build.note] : notes }
}

const ORDER: Record<Verdict, number> = { tested: 0, likely: 1, slow: 2, unknown: 3, untried: 4, no: 5 }
/** A build without an adapter is worth knowing about and never worth suggesting. */
export const installable = ({ build, verdict }: Fit) =>
  build.support !== 'none' && (verdict === 'tested' || verdict === 'likely')

/**
 * Something measured on this chip beats something better looking that nobody has timed, except for
 * the builds inside the app: they start without an install and the page sees straight away if one fails.
 */
function compare(a: Fit, b: Fit) {
  const order = (fit: Fit) => (fit.verdict === 'likely' && fit.build.support === 'app' ? 0 : ORDER[fit.verdict])
  return (
    Number(installable(b)) - Number(installable(a)) || order(a) - order(b) || b.build.quality - a.build.quality
  )
}

export interface Suggestions {
  /** The best build for each job that this hardware can do. */
  best: Partial<Record<Role, Fit>>
  /** Draws in the page, so it stays up when a host portrait arrives late. */
  fallback?: Fit
  /** Every build, best first. */
  all: readonly Fit[]
}

export function suggest(
  catalog: readonly Plugin[],
  hardware: Hardware,
  { commercial = false }: { commercial?: boolean } = {}
): Suggestions {
  const all = catalog
    .filter((plugin) => !commercial || plugin.commercial !== 'no')
    .flatMap((plugin) => plugin.builds.map((build) => assess(plugin, build, hardware)))
    .sort(compare)
  const best: Suggestions['best'] = {}
  for (const fit of all) if (installable(fit)) best[fit.plugin.role] ??= fit
  // The lightest one in the page. It has to keep going when everything else has failed.
  const fallback = all
    .filter((fit) => installable(fit) && fit.build.runs === 'browser' && fit.plugin.role === 'live')
    .sort((a, b) => (a.build.downloadMB ?? 0) - (b.build.downloadMB ?? 0))[0]
  return { best, fallback, all }
}

export function findBuild(catalog: readonly Plugin[], id: string) {
  for (const plugin of catalog) {
    const build = plugin.builds.find((entry) => entry.id === id)
    if (build) return { plugin, build }
  }
  return undefined
}
