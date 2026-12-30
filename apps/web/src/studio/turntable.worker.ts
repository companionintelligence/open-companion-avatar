import { turntableArchive, type Capture } from './turntable'
self.onmessage = async ({ data }: MessageEvent<Capture>) => {
  try {
    self.postMessage({ file: await turntableArchive(data) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not prepare capture.' })
  }
}
