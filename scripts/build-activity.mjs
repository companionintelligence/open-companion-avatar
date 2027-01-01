// Vite already copies these files from public/. Package just the isolated
// viewer for an existing compatible installation or a local browser test.
import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(process.argv[2] || 'dist-activity')
await mkdir(out, { recursive: true })
for (const file of ['companion-activities.json', 'activity.html', 'activity.js', 'activity-session.js', 'activity.css']) {
  await copyFile(resolve(root, 'apps/web/public', file), resolve(out, file))
}
const portrait = 'assets/avatars/guide-frames-01'
await mkdir(resolve(out, portrait), { recursive: true })
await copyFile(resolve(root, portrait, 'june.webp'), resolve(out, portrait, 'june.webp'))
