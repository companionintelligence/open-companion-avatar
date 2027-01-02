import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('windows-store.ps1 asks for PowerShell 7 itself, because Windows comes with 5.1', async () => {
  const script = await readFile(new URL('../scripts/windows-store.ps1', import.meta.url), 'utf8')
  // PowerShell reads this line before it runs anything, and names the version that is missing.
  assert.match(script, /^#Requires -Version 7$/m)
})
