import { Vector3, type PerspectiveCamera } from 'three'

/** Lift the picture above the transcript without changing the orbit or a scripted camera move. */
export class GuideLens {
  private camera?: PerspectiveCamera
  private readonly point = new Vector3()
  private lift = 0
  private span = 1
  private left = 0

  // Three reuses the same mutable view object when another feature sets an offset.
  private ownsView() {
    const view = this.camera?.view
    return view?.enabled && view.offsetY === this.lift && view.offsetX === this.left &&
      view.fullHeight === 1 && view.height === this.span && view.fullWidth * this.span === view.width
  }

  clear() {
    if (this.ownsView()) this.camera?.clearViewOffset()
    this.camera = undefined
    this.lift = this.left = 0
    this.span = 1
  }

  frame(camera: PerspectiveCamera, head: Vector3, aim: number | undefined, dt: number, still: boolean, taken: boolean, fit = 1) {
    if (camera !== this.camera || !this.ownsView()) {
      this.clear()
      if (camera.view?.enabled || aim === undefined) return
    }
    // A drag or pinch gives the visitor the view as it is, with no correction fighting them.
    if (taken && aim !== undefined) return
    let wanted = 0
    let extent = 1
    if (aim !== undefined) {
      // Work in fractions of the original picture. The current projection includes the
      // previous lift, which otherwise feeds back as the guide walks or points something out.
      const point = this.point.copy(head).project(camera)
      if (point.z >= -1 && point.z <= 1) {
        const y = (1 - point.y) / 2 * this.span + this.lift
        extent = Math.min(2.15, Math.max(1, fit))
        wanted = Math.min(.35, Math.max(0, y - aim)) - (extent - 1) * aim
      }
    }
    const next = still || Math.abs(wanted - this.lift) < .0002
      ? wanted
      : this.lift + (wanted - this.lift) * (1 - Math.exp(-12 * dt))
    // Expand the projection around the same point to fit a tall animal in a
    // short gap. Backing up the orbit could place the camera beyond a wall.
    const span = still || Math.abs(extent - this.span) < .0002
      ? extent : this.span + (extent - this.span) * (1 - Math.exp(-12 * dt))
    if (!next && span === 1) return this.clear()
    const left = (1 - span) * camera.aspect / 2
    if (next === this.lift && span === this.span && left === this.left) return
    this.camera = camera
    this.lift = next
    this.span = span
    this.left = left
    camera.setViewOffset(camera.aspect, 1, left, next, camera.aspect * span, span)
  }
}
