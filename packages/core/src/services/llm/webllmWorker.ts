/** Starts the on-device model's engine. A phone build has webllmWorker.phone.ts here instead (scripts/vite-phone.mjs). */
export const startWebLlmWorker = (): Worker =>
  new Worker(new URL('./webllm.worker.ts', import.meta.url), { type: 'module' })
