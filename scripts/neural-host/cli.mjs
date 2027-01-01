#!/usr/bin/env node
// pnpm neural            what this computer can run, and what to install
// pnpm neural serve      lend its graphics chip to the neural window
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { CATALOG, suggest } from '../../packages/neural/src/index.ts'
import { DESTINATION, detectHost } from './hardware.mjs'
import { neuralHost, readConfig } from './server.mjs'

const GUIDE = 'docs/NEURAL-PLUGINS.md'
const ROLES = { live: 'Live portrait', motion: 'Face motion for 3D avatars', builder: 'Heads from photos', clip: 'Recorded clips' }
const WORDS = { tested: 'Yes', likely: 'Should', slow: 'Too slow', untried: 'Untried', no: 'No', unknown: 'In browser' }
const gb = (mb) => Math.round(mb / 1024) + ' GB'

function report(hardware, options) {
  const { os, arch, cpu, cores, memoryMB, diskFreeMB, gpus } = hardware
  const { best, all } = suggest(CATALOG, { host: hardware }, options)
  const out = [`${cpu}, ${cores} cores, ${gb(memoryMB)} memory, ${diskFreeMB === undefined ? 'unknown' : gb(diskFreeMB)} disk free (${os} ${arch})`]
  for (const gpu of gpus)
    out.push(`${gpu.name}: ${gb(gpu.freeMB)} of ${gb(gpu.memoryMB)} ${gpu.shared ? 'shared ' : ''}memory free${gpu.ready ? '' : ', runtime missing'}`)
  if (!gpus.length) out.push('No graphics chip that a render host can use')
  out.push('', 'Install')
  for (const [role, title] of Object.entries(ROLES)) {
    const fit = best[role]
    out.push(`  ${title}: ${fit ? `${fit.plugin.name}, ${fit.build.name} (${fit.build.id})` : role === 'live' ? 'nothing extra. Portraits draw in the browser' : 'nothing suitable'}`)
    if (fit) for (const note of fit.notes) out.push('    ' + note)
  }
  out.push('', 'Everything tried')
  const width = Math.max(...all.map(({ build }) => build.id.length))
  for (const fit of all) {
    out.push(`  ${fit.build.id.padEnd(width)}  ${WORDS[fit.verdict].padEnd(10)}  ${fit.notes.join(' ')}`)
  }
  out.push('', 'Steps and licences: ' + GUIDE)
  return out.join('\n')
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ssh: { type: 'string' },
      json: { type: 'boolean' },
      commercial: { type: 'boolean' },
      config: { type: 'string', default: join(homedir(), '.config/companion-avatar/neural.json') },
      port: { type: 'string', default: '18970' },
    },
  })
  const [action = 'suggest'] = positionals
  if (action === 'suggest') {
    const hardware = await detectHost(values.ssh)
    const options = { commercial: values.commercial }
    return console.log(values.json ? JSON.stringify({ hardware, ...suggest(CATALOG, { host: hardware }, options) }, null, 2) : report(hardware, options))
  }
  if (action !== 'serve') throw Error('Use suggest or serve')
  let text
  try {
    text = readFileSync(values.config, 'utf8')
  } catch {
    throw Error(`No config at ${values.config}. ${GUIDE} has one to copy`)
  }
  const config = readConfig(text, DESTINATION)
  const host = neuralHost({ config, hardware: () => detectHost(config.ssh) })
  const where = await host.listen(config.socket ?? Number(values.port))
  console.log(`Neural host ready on ${config.socket ? where : '127.0.0.1:' + where} with ${Object.keys(config.builds).join(', ') || 'no portraits'}`)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => host.close().then(() => process.exit(0)))
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
