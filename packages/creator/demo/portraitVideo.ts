// Desktop file pickers can leave the MIME type blank. Give the local decoder
// a container hint in that case. It still has to decode a real video track.
function source(file: File) {
  if (file.size > 0 && file.size <= 128 * 1024 ** 2) {
    if (/^video\/(mp4|webm|quicktime)(;|$)/i.test(file.type)) return file
    if (!file.type || file.type === 'application/octet-stream') {
      const ext = /\.(mp4|mov|webm)$/i.exec(file.name)?.[1].toLowerCase()
      if (ext) return file.slice(0, file.size, 'video/' + (ext === 'mov' ? 'quicktime' : ext))
    }
  }
  throw Error('Choose a short MP4, WebM or MOV video up to 128 MiB.')
}

// Own one paused decoder for a fit or performance. The callback can read the
// first frame immediately and seek sequentially to any other time in seconds.
export async function withPortraitVideo<T>(
  file: File,
  signal: AbortSignal,
  run: (video: HTMLVideoElement, seek: (time: number) => Promise<void>) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  const blob = source(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const url = URL.createObjectURL(blob)

  function wait(event: 'loadeddata' | 'seeked', start: () => void) {
    signal.throwIfAborted()
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(stop, 12000)
      function clear() {
        clearTimeout(timer)
        video.removeEventListener(event, done)
        video.removeEventListener('error', stop)
        signal.removeEventListener('abort', stop)
      }
      function done() {
        clear()
        resolve()
      }
      function stop() {
        clear()
        reject(signal.reason ?? Error('Cannot decode this video. Try a local H.264 MP4 or WebM.'))
      }
      video.addEventListener(event, done)
      video.addEventListener('error', stop)
      signal.addEventListener('abort', stop)
      try {
        start()
      } catch {
        stop()
      }
    })
  }

  async function seek(time: number) {
    signal.throwIfAborted()
    if (!Number.isFinite(time) || time < 0 || time > video.duration)
      throw Error('Choose a time within the video.')
    // A seek to the current time may never fire seeked. Avoid decoding
    // precisely at the end, where some players clear the displayed frame.
    const target = Math.min(time, video.duration - 0.001)
    if (target !== video.currentTime) await wait('seeked', () => (video.currentTime = target))
  }

  try {
    await wait('loadeddata', () => (video.src = url))
    signal.throwIfAborted()
    if (!video.videoWidth || !video.videoHeight) throw Error('Choose a file with a video track.')
    if (!Number.isFinite(video.duration) || video.duration < 0.5 || video.duration > 12.02)
      throw Error('Choose 0.5–12 seconds. Start facing the camera.')
    return await run(video, seek)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
