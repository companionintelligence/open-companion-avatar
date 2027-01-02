/**
 * A worker is bundled by itself, so it and the page each got a copy of @mlc-ai/web-llm, 5.5 MB. In a phone build the
 * worker imports the page's: scripts/vite-phone.mjs gives the library a file of its own and writes its address here.
 */
export function startWebLlmWorker(): Worker {
  const worker = new Worker(new URL('./webllm.worker.phone.ts', import.meta.url), { type: 'module' })
  worker.postMessage({ library: __WEB_LLM_FILE__ })
  return worker
}

declare const __WEB_LLM_FILE__: string
