/**
 * Your own Ollama for the hosted web app (docs/DEPLOYMENT.md, "Local Ollama Over The Web"), with a program of its own
 * and no `sh`, because Windows has none:
 *
 *   pnpm ollama:serve     # Ollama, which then answers the pages in OLLAMA_ORIGINS
 *   pnpm ollama:tunnel    # a public address for the Ollama at OLLAMA_HOST_URL, from Cloudflare
 */
import { spawnSync } from 'node:child_process'

const { env } = process
const COMMANDS = {
  serve: {
    program: 'ollama',
    args: ['serve'],
    set: { OLLAMA_ORIGINS: env.OLLAMA_ORIGINS || 'https://opencompanion.org,https://avatar.ci.computer' }
  },
  tunnel: {
    program: 'cloudflared',
    args: ['tunnel', '--url', env.OLLAMA_HOST_URL || 'http://localhost:11434', '--http-host-header=localhost:11434']
  }
}

const { program, args, set } = COMMANDS[process.argv[2]]
const { error, status } = spawnSync(program, args, { env: { ...env, ...set }, stdio: 'inherit' })
if (error) console.error(error.code === 'ENOENT' ? `${program} is not installed, or not on the PATH.` : error.message)
process.exitCode = status ?? 1
