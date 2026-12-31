/** Reuse one worker per page. WAV buffers transfer directly into the existing playback queue. */
export function createAudioConverter(create: () => Worker) {
  let worker: Worker | undefined
  let serial = 0
  const pending = new Map<number, (wave?: ArrayBuffer) => void>()

  function close() {
    worker?.terminate()
    worker = undefined
    for (const finish of pending.values()) finish()
    pending.clear()
  }

  function convert(encoded: string): Promise<ArrayBuffer | undefined> {
    if (!encoded || encoded.length > 2560000) return Promise.resolve(undefined)
    return new Promise(resolve => {
      try {
        if (!worker) {
          const instance = create()
          worker = instance
          instance.onmessage = ({ data }) => {
            if (instance !== worker) return
            pending.get(data.id)?.(data.wave instanceof ArrayBuffer ? data.wave : undefined)
          }
          instance.onmessageerror = instance.onerror = () => {
            if (worker === instance) close()
          }
        }
        const id = ++serial
        const timer = setTimeout(close, 10000)
        pending.set(id, wave => {
          clearTimeout(timer)
          pending.delete(id)
          resolve(wave)
        })
        worker.postMessage({ id, encoded })
      } catch {
        close()
        resolve(undefined)
      }
    })
  }

  return { convert, close }
}
