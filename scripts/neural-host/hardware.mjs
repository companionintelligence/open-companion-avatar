// What this machine, or one reached over SSH, can run. probe.sh prints facts. This file reads them.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'

const script = readFileSync(new URL('./probe.sh', import.meta.url), 'utf8')
const MB = 1024 * 1024
/** Never starts with a dash, so it can’t pass for an option. */
export const DESTINATION = /^\w[\w.-]*(@\w[\w.-]*)?$/

function sections(text) {
  const found = {}
  let name
  for (const line of text.split('\n')) {
    if (line.startsWith('@@')) found[(name = line.slice(2).trim())] = []
    else if (name && line.trim()) found[name].push(line.trim())
  }
  return found
}

function apple({ memory, vmstat = [] }, cpu) {
  const memoryMB = Math.round(Number(memory?.[0]) / MB)
  const page = Number(/page size of (\d+)/.exec(vmstat[0])?.[1] ?? 16384)
  const pages = (label) => Number(vmstat.find((line) => line.startsWith(label))?.match(/(\d+)\.$/)?.[1] ?? 0)
  // macOS hands these back as soon as a program asks.
  const freeMB = Math.round(((pages('Pages free') + pages('Pages inactive') + pages('Pages speculative')) * page) / MB)
  // Metal lets one program hold about three quarters of the memory.
  const limit = Math.round(memoryMB * 0.75)
  return {
    memoryMB,
    freeMB,
    gpus: cpu.startsWith('Apple')
      ? [{ accelerator: 'metal', name: cpu, memoryMB: limit, freeMB: Math.min(limit, freeMB), shared: true, ready: true }]
      : [],
  }
}

function nvidia(rows = [], system) {
  return rows.flatMap((row) => {
    const [name, driver, total, free] = row.split(',').map((cell) => cell.trim())
    if (!name || !driver) return []
    // A DGX Spark has no memory of its own to report.
    const shared = !/^\d+$/.test(total ?? '')
    return {
      accelerator: 'cuda',
      name,
      memoryMB: shared ? system.memoryMB : Number(total),
      freeMB: shared ? system.freeMB : Number(free),
      shared,
      ready: true,
    }
  })
}

function amd({ amd: cards = [], gfx = [], rocm = [] }, cpu, system) {
  const ready = rocm.includes('kfd') && rocm.includes('lib')
  return cards.map((row, index) => {
    const fields = row.split(/\s+/)
    const [vram, vramUsed, gtt, gttUsed] = fields.slice(0, 4).map((bytes) => Math.round(Number(bytes) / MB))
    const product = fields.slice(5).join(' ')
    // A Ryzen AI chip sets aside a token amount and borrows the rest from main memory.
    const shared = vram < gtt / 2 && /Radeon/.test(cpu)
    const version = Number(fields[4] ?? gfx[index])
    const isa = version
      ? 'gfx' + Math.floor(version / 10000) + (Math.floor(version / 100) % 100) + (version % 100).toString(16)
      : 'unknown'
    return {
      accelerator: 'rocm',
      name: (shared ? /Radeon.*/.exec(cpu)[0] : product || 'AMD graphics') + ' (' + isa + ')',
      memoryMB: shared ? vram + gtt : vram,
      freeMB: shared ? Math.min(vram - vramUsed + gtt - gttUsed, system.freeMB) : vram - vramUsed,
      shared,
      ready,
    }
  })
}

/** @returns {import('../../packages/neural/src/types.ts').HostHardware} */
export function parse(text) {
  const found = sections(text)
  if (!found.end) throw Error('The hardware check stopped early')
  const [kernel, arch] = (found.system?.[0] ?? '').split(' ')
  const cpu = found.cpu?.[0] ?? 'Unknown processor'
  const base = {
    os: kernel === 'Darwin' ? 'mac' : kernel === 'Linux' ? 'linux' : 'other',
    arch: arch ?? '',
    cpu,
    cores: Number(found.cores?.[0] ?? 0),
    diskFreeMB: found.disk?.[0] ? Math.round(Number(found.disk[0]) / 1024) : undefined,
  }
  if (base.os === 'mac') return { ...base, ...apple(found, cpu) }
  const meminfo = (label) =>
    Math.round(Number(found.meminfo?.find((line) => line.startsWith(label))?.match(/(\d+) kB/)?.[1] ?? 0) / 1024)
  const system = { memoryMB: meminfo('MemTotal'), freeMB: meminfo('MemAvailable') }
  return { ...base, ...system, gpus: [...nvidia(found.nvidia, system), ...amd(found, cpu, system)] }
}

/** @param {string} [ssh] a destination from the owner's own command line or config, never from a page */
export function detectHost(ssh) {
  if (ssh !== undefined && !DESTINATION.test(ssh)) throw Error('Expected an SSH destination such as user@host')
  const [command, args] = ssh
    ? ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', ssh, 'sh', '-s']]
    : ['sh', ['-s']]
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { timeout: 20_000, maxBuffer: 1 << 20 }, (error, stdout) => {
      try {
        resolve(parse(stdout))
      } catch {
        reject(Error('Couldn’t read the hardware of ' + (ssh ?? 'this computer'), { cause: error }))
      }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(script)
  })
}
