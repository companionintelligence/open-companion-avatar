// Only a deliberate action can sample the preview. Superseded permissions can
// resolve long after the tab was hidden, an input changed or the view closed.
export class Preview {
  private revision = 0
  private stream?: MediaStream
  constructor(privateVideo: HTMLVideoElement, change: (on: boolean) => void) {
    this.video = privateVideo
    this.change = change
  }
  private video: HTMLVideoElement
  private change: (on: boolean) => void

  stop() {
    this.revision++
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = undefined
    this.video.srcObject = null
    this.change(false)
  }
  async start(selfie: boolean) {
    this.stop()
    const revision = this.revision
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: selfie ? 'user' : 'environment' }, width: { ideal: 1280 } }
    })
    if (revision !== this.revision || document.hidden) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.stream = stream
    for (const t of stream.getVideoTracks())
      t.onended = () => {
        if (revision === this.revision) this.stop()
      }
    this.video.srcObject = stream
    try {
      await this.video.play()
      if (revision === this.revision) this.change(true)
    } catch (e) {
      if (revision === this.revision) {
        this.stop()
        throw e
      }
    }
  }
  capture(edge: number) {
    const { videoWidth: w, videoHeight: h, readyState } = this.video
    if (!w || !h || readyState < 2 || !this.stream?.active || document.hidden) throw Error('Camera is not ready')
    const scale = Math.min(1, edge / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const context = canvas.getContext('2d')
    if (!context) throw Error('No frame')
    context.drawImage(this.video, 0, 0, canvas.width, canvas.height)
    return canvas
  }
}
