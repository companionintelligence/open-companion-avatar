import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { defineConfig } from 'vite'
import { recordings } from './src/day/story'

export default defineConfig({
  publicDir: false,
  build: { emptyOutDir: false, assetsDir: 'assets/day', rollupOptions: { input: 'day.html' } },
  plugins: [
    {
      name: 'day-runtime-assets',
      writeBundle({ dir }) {
        copyFileSync(resolve('public/story-mic.js'), resolve(dir!, 'story-mic.js'))
        for (const asset of [
          'avatars/rocketbox/Female_Adult_07.hd.glb',
          'animations/rocketbox/rocketbox-anims-female.glb',
          'environments/studio_small_03_1k.hdr',
          'environments/machine-room-02.glb',
          ...recordings.map((r) => r.answerAudio)
        ]) {
          const file = resolve(dir!, 'assets', asset)
          mkdirSync(dirname(file), { recursive: true })
          copyFileSync(resolve('../../assets', asset), file)
        }
      }
    }
  ]
})
