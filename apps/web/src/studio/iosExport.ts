// WKWebView does not download blob: links. Only the bundled iOS app installs
// this handler. Wait for each acknowledgement so a scan never crosses the
// process boundary as a single large base64 string.
type FilesHandler = { postMessage(data: Record<string, string | number>): Promise<boolean> }
type HostWindow = Window & { webkit?: { messageHandlers?: { studioFiles?: FilesHandler } } }

const chunkBytes = 192 * 1024
let exporting = false

export function filesHandler() {
  if (location.protocol === 'capacitor:' && location.host === 'localhost')
    return (window as HostWindow).webkit?.messageHandlers?.studioFiles
}

export async function saveToFiles(handler: FilesHandler, name: string, file: Blob) {
  if (exporting) throw Error('Finish saving the previous file first.')
  exporting = true
  let started = false
  try {
    await handler.postMessage({ op: 'start', name, size: file.size })
    started = true
    for (let offset = 0; offset < file.size; offset += chunkBytes) {
      const bytes = new Uint8Array(await file.slice(offset, offset + chunkBytes).arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
      await handler.postMessage({ op: 'append', data: btoa(binary) })
    }
    return await handler.postMessage({ op: 'save' })
  } catch {
    if (started) await handler.postMessage({ op: 'cancel' }).catch(() => {})
    throw Error('Could not save to Files. Check available space and try again.')
  } finally {
    exporting = false
  }
}
