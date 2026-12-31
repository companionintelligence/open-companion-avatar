// Optional second build after the normal web build. It shares its public
// assets but has an independent chunk graph so React can load before Three.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import { assertNoDistSecrets } from '../../scripts/check-dist-secrets.mjs'
import { vadAssets } from '../../scripts/vite-vad-assets.mjs'
import { resolve } from 'node:path'

export default defineConfig({
  publicDir: false,
  plugins: [
    react(),
    vadAssets(),
    {
      name: 'check-private-presenter',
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
