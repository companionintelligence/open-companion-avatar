/** webllm.worker.ts with the page's copy of the library, whose address is the first message. What follows waits for it. */
import type { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm'

let handler: Promise<WebWorkerMLCEngineHandler> | undefined

self.onmessage = async (message: MessageEvent) => {
  if (!handler) {
    handler = import(/* @vite-ignore */ message.data.library).then(
      (library: typeof import('@mlc-ai/web-llm')) => new library.WebWorkerMLCEngineHandler()
    )
    return
  }
  ;(await handler).onmessage(message)
}
