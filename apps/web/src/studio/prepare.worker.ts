import { prepare, type Job } from './prepare'

self.onmessage = async (event: MessageEvent<{ file: File; job: Job }>) => {
  try {
    self.postMessage({ file: await prepare(event.data.file, event.data.job) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not package this source.' })
  }
}
