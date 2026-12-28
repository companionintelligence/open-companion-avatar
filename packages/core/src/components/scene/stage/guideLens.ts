import { Vector3, type PerspectiveCamera } from 'three'

/** Lift the picture above the transcript without changing the orbit or a scripted camera move. */
export class GuideLens {
  private camera?: PerspectiveCamera
  private readonly point = new Vector3()
  private lift = 0

  // Three reuses the same mutable view object when another feature sets an offset.
  private ownsView() {
    const view = this.camera?.view
    return view?.enabled && view.offsetY === this.lift && view.offsetX === 0 &&
      view.fullHeight === 1 && view.height === 1 && view.fullWidth === view.width
  }

  clear() {
    if (this.ownsView()) this.camera?.clearViewOffset()
    this.camera = undefined
    this.lift = 0
  }

  frame(camera: PerspectiveCamera, head: Vector3, aim: number | undefined, dt: number, still: boolean, taken: boolean) {
    if (camera !== this.camera || !this.ownsView()) {
      this.clear()
      if (camera.view?.enabled || aim === undefined) return
    }
    // A drag or pinch gives the visitor the view as it is, with no correction fighting them.
    if (taken && aim !== undefined) return
    let wanted = 0
    if (aim !== undefined) {
      // Work in fractions of the original picture. The current projection includes the
      // previous lift, which otherwise feeds back as the guide walks or points something out.
      const point = this.point.copy(head).project(camera)
      if (point.z >= -1 && point.z <= 1) {
        const y = (1 - point.y) / 2 + this.lift
        wanted = Math.min(.35, Math.max(0, y - aim))
      }
    }
    const next = still || Math.abs(wanted - this.lift) < .0002
      ? wanted
      : this.lift + (wanted - this.lift) * (1 - Math.exp(-12 * dt))
    if (!next) return this.clear()
    if (next === this.lift) return
    this.camera = camera
    this.lift = next
    camera.setViewOffset(camera.aspect, 1, 0, next, camera.aspect, 1)
  }
}
