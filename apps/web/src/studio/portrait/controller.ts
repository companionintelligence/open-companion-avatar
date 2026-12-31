import type { PortraitOverlay } from '@ci-avatar/core/services/studio'
import { swingHair } from './hair'
import { attachPortrait, type PortraitPose, type PortraitViseme } from './rig'
import type { Pack } from './pack'

export const poses = ['Live', 'Neutral', 'Blink', 'Smile', 'Jaw'] as const
export type Pose = (typeof poses)[number]

export function createOverlay(source: string, pack: Pack) {
  const subscribers = new Set<() => void>()
  let state = 'Fitting portrait…'
  const status = (text: string) => {
    if (text === state) return
    state = text
    for (const notify of subscribers) notify()
  }
  const controls = {
    pose: 'Live' as Pose,
    viseme: undefined as PortraitViseme | undefined,
    breeze: false,
    hair: true,
    quiet: false
  }
  let retired = false,
    mounted = false
  const overlay: PortraitOverlay = {
    source,
    bind(body) {
      if (retired || mounted) return { frame() {}, dispose() {} }
      try {
        const rig = attachPortrait(body, pack.head, {
          quality: pack.quality,
          skinGain: pack.skinGain,
          orm: pack.orm
        })
        const motion = pack.hair && swingHair(pack.hair, rig.anchor, body)
        mounted = true
        performance.mark?.('studio:portrait-bound')
        // A skeleton can be bound several seconds before its first draw on
        // mobile WebKit. Wait for a real draw and the following animation frame.
        const rendered = rig.surface.onAfterRender
        let drew = false
        rig.surface.onAfterRender = function (...args) {
          drew = true
          performance.mark?.('studio:portrait-rendered')
          this.onAfterRender = rendered
          rendered.apply(this, args)
        }
        const sample: PortraitPose = {}
        return {
          frame(dt, reduced) {
            if (drew) {
              drew = false
              status('Attached')
              performance.mark?.('studio:portrait-drawn')
            }
            const pose = controls.pose
            sample.viseme = controls.viseme
            sample.blink = Number(pose === 'Blink')
            sample.smile = Number(pose === 'Smile')
            sample.jaw = pose === 'Jaw' ? 0.75 : 0
            rig.update(pose === 'Live' && !sample.viseme ? undefined : sample)
            if (pack.hair) pack.hair.visible = controls.hair
            if (controls.hair) motion?.frame(dt, reduced || controls.quiet, controls.breeze)
          },
          dispose() {
            rig.surface.onAfterRender = rendered
            motion?.dispose()
            rig.dispose()
            mounted = false
            if (retired) pack.dispose()
            else status('Fitting portrait…')
          }
        }
      } catch (e) {
        status(e instanceof Error ? e.message : 'Could not attach portrait.')
        return { frame() {}, dispose() {} }
      }
    },
    release() {
      if (retired) return
      retired = true
      if (!mounted) pack.dispose()
    }
  }
  return Object.assign(overlay, {
    pack,
    controls,
    subscribe(callback: () => void) {
      subscribers.add(callback)
      return () => subscribers.delete(callback)
    },
    getStatus: () => state
  })
}
export type Overlay = ReturnType<typeof createOverlay>
