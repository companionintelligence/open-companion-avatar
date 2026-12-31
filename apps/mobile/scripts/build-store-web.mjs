#!/usr/bin/env node
import { runPnpm } from '../../../scripts/pnpm.mjs'

const result = runPnpm(['--filter', '@ci-avatar/web', 'build'], {
  env: { ...process.env, VITE_MOBILE_STORE_BUILD: 'true', VITE_XR_PACKAGE: 'mobile' },
  stdio: 'inherit'
})

if (result.error) throw result.error
process.exitCode = result.status ?? 1
