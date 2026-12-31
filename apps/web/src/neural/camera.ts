// One preview per mini window. getUserMedia has no AbortSignal, so a permission
// prompt may complete *after* cancel, a lens change, pagehide or unmount.
export function preview(video: HTMLVideoElement, lens: VideoFacingModeEnum, failed: (message: string) => void) {
  let closed = false
  let stream: MediaStream | undefined
  const stop = () => {
    closed = true
    window.removeEventListener('pagehide', stop)
    document.removeEventListener('visibilitychange', hide)
    for (const track of stream?.getTracks() ?? []) track.stop()
    if (video.srcObject === stream) video.srcObject = null
    stream = undefined
  }
  const hide = () => {
    if (document.hidden) stop()
  }
  const open = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        failed('Camera needs HTTPS or localhost and a browser with camera support.')
        return
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: lens }, width: { ideal: 1280 }, height: { ideal: 960 } }
      })
      if (closed || document.hidden) return stop()
      const track = stream.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') throw new Error()
      track.addEventListener(
        'ended',
        () => {
          if (!closed) {
            stop()
            failed('The camera stopped. Open it again to retry.')
          }
        },
        { once: true }
      )
      video.srcObject = stream
      await video.play()
    } catch (error) {
      if (closed) return
      stop()
      failed(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Camera access was denied. Allow it in site settings to take a photo.'
          : 'Camera unavailable. Close any other camera app and try again.'
      )
    }
  }
  if (!document.hidden) {
    // Release the physical device even if React work is suspended in the background.
    window.addEventListener('pagehide', stop, { once: true })
    document.addEventListener('visibilitychange', hide)
    void open()
  }
  return stop
}

/** Draw once, without an EXIF payload, and preserve the scene orientation for reading text. */
export function capture(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return false
  const scale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  const context = canvas.getContext('2d')
  if (!context) return false
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  return true
}

export function picture(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode portrait'))), 'image/jpeg', 0.94)
  })
}

export function visionFrame(canvas: HTMLCanvasElement) {
  const scale = Math.min(1, 384 / Math.max(canvas.width, canvas.height))
  return createImageBitmap(canvas, {
    resizeWidth: Math.max(1, Math.round(canvas.width * scale)),
    resizeHeight: Math.max(1, Math.round(canvas.height * scale)),
    resizeQuality: 'high'
  })
}
