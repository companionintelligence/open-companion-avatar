// Optional second build after the normal web build. It shares its public
// assets but has an independent chunk graph so React can load before Three.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import { assertNoDistSecrets } from '../../scripts/check-dist-secrets.mjs'
import { vadAssets } from '../../scripts/vite-vad-assets.mjs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

// The phone has no access to model files. Ship only the credited portrait,
// reduced at build time when ffmpeg is installed.
const mara = resolve('public/pocket/files/people/mara-big.jpg')
const preview = existsSync(mara) ? 'assets/presenter/mara.jpg' : ''

export default defineConfig({
  publicDir: false,
  define: { 'import.meta.env.VITE_CALL_MARA': JSON.stringify(preview && '/' + preview) },
  plugins: [
    react(),
    vadAssets(),
    {
      name: 'check-private-presenter',
      buildStart() {
        const cast = resolve('src/presenter/cast')
        if (existsSync(cast)) {
          for (const name of readdirSync(cast)) {
            if (!/^[a-z0-9_-]+\.jpg$/.test(name)) continue
            this.emitFile({
              type: 'asset',
              fileName: 'assets/presenter/cast/' + name,
              source: readFileSync(resolve(cast, name)),
            })
          }
        }
        if (!preview) return
        const crop = spawnSync('ffmpeg', [
          '-v',
          'error',
          '-i',
          mara,
          '-vf',
          'scale=176:176',
          '-frames:v',
          '1',
          '-f',
          'mjpeg',
          '-',
        ])
        this.emitFile({
          type: 'asset',
          fileName: preview,
          source: crop.status === 0 && crop.stdout.length ? crop.stdout : readFileSync(mara),
        })
      },
      writeBundle() {
        assertNoDistSecrets({ dist: resolve('dist'), envDirs: [resolve('.'), resolve('../..')] })
      },
    },
  ],
  resolve: { dedupe: ['react', 'react-dom', 'three'] },
  worker: { format: 'es' },
  build: {
    emptyOutDir: false,
    assetsDir: 'assets/presenter',
    rollupOptions: { input: ['presenter.html', 'host-renderer.html'] },
  },
})
