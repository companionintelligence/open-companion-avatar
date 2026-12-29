import react from '@vitejs/plugin-react-swc'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  test: {
    environment: 'jsdom',
    // As in the root vitest.config.ts: Node's own localStorage hides jsdom's.
    execArgv: ['--no-experimental-webstorage'],
    include: ['apps/vision-pro/tests/*.dom.test.tsx']
  }
})
