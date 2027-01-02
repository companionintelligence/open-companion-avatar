#!/usr/bin/env node
import { runPnpm } from '../../../scripts/pnpm.mjs'

const steps = [
  ['--filter', '@ci-avatar/web', 'build'],
  // Given --write, it accepts new files to download.
  ['--filter', '@ci-avatar/mobile', 'exec', 'node', 'scripts/trim-phone.mjs', ...process.argv.slice(2)]
]

for (const args of steps) {
  const result = runPnpm(args, {
    env: { ...process.env, VITE_MOBILE_STORE_BUILD: 'true', VITE_XR_PACKAGE: 'mobile' },
    stdio: 'inherit'
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
  if (process.exitCode) break
}
