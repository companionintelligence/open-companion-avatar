import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DESKTOP = join(dirname(fileURLToPath(import.meta.url)), '../../apps/desktop')

/** Writes the icons that the desktop app's Tauri CLI makes from app-icon.png into `folder`. */
export function tauriIcons(folder) {
  // The CLI's own file and not the command in node_modules/.bin, which Windows cannot start without a shell.
  const tauri = join(DESKTOP, 'node_modules/@tauri-apps/cli/tauri.js')
  if (!existsSync(tauri)) throw new Error('generate-icons: the desktop app\'s Tauri CLI is missing; run pnpm install first')
  execFileSync(process.execPath, [tauri, 'icon', join(DESKTOP, 'app-icon.png'), '--output', folder], { stdio: 'ignore' })
}
