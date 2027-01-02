import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { PUBLISHER } from '../../../scripts/package-manifests.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const read = (file) => readFile(path.join(here, file), 'utf8')
const config = JSON.parse(await read('../src-tauri/tauri.conf.json'))
const windows = JSON.parse(await read('../src-tauri/tauri.windows.conf.json'))

test('Windows names the same publisher as the package managers, and the owner of the copyright', async () => {
  assert.equal(config.bundle.publisher, PUBLISHER)
  assert.match(config.bundle.copyright ?? '', /^Copyright /)
  assert.ok((await read('../../../LICENSE')).includes(config.bundle.copyright), 'not the notice in LICENSE')
})

test('setup.exe finds the install folder of 0.3.0, which is kept under its publisher "ci"', async () => {
  const hooks = await read(path.join('../src-tauri', windows.bundle.windows.nsis.installerHooks ?? 'no-hooks'))
  const start = hooks.match(/^!define MUI_CUSTOMFUNCTION_GUIINIT (\w+)$/m)?.[1]
  assert.ok(hooks.includes(`Function ${start}\n`), 'nothing runs when the installer starts')
  // The bundler's own script reads and writes the folder there (MANUPRODUCTKEY).
  assert.match(hooks, /ReadRegStr \$1 HKCU "Software\\ci\\Companion Avatar" ""/)
  assert.ok(hooks.includes(`WriteRegStr HKCU "Software\\${config.bundle.publisher}\\${config.productName}" "" $1`))
  assert.equal(windows.bundle.windows.nsis.installMode, 'currentUser')
  // A folder that somebody names with /D= stays.
  const isDefault = `\${If} $INSTDIR == "$LOCALAPPDATA\\${config.productName}"\n`
  assert.ok(hooks.includes(`${isDefault}      StrCpy $INSTDIR $1\n`), 'the old folder replaces one named with /D=')
})
