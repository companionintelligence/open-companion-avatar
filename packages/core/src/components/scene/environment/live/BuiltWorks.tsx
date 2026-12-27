import { useLayoutEffect, useRef } from 'react'
import { Box3, Vector3, type Group } from 'three'
import { disposeMuseum } from '../museum/kit'
import { homeWorks } from './homeWorks'
import { fieldWorks } from './fieldWorks'
import type { JourneyScene } from './episodes'

export default function BuiltWorks({
  scene,
  away,
  finishes
}: {
  scene: JourneyScene
  away: boolean
  finishes: readonly number[]
}) {
  const mount = useRef<Group>(null)
  const [a, b, c] = finishes
  useLayoutEffect(() => {
    const parent = mount.current!
    const root = (away ? fieldWorks : homeWorks)(scene, [a, b, c])
    // Compute the close-up in stage space before attaching to a scaled or translated XR room.
    for (const item of root.children) {
      const box = new Box3().setFromObject(item)
      if (box.isEmpty()) continue
      const center = box.getCenter(new Vector3()),
        size = box.getSize(new Vector3())
      const yaw = item.rotation.y
      const width = Math.hypot(size.x, size.z)
      const height = Math.min(size.y, Math.max(0.9, width * 0.95))
      center.y = box.max.y - height * 0.48
      item.userData.examine = (aspect: number, fov: number) => {
        const portrait = aspect < 0.95
        const scale = Math.tan((Math.PI * fov) / 360)
        const back = Math.max(0.82, (0.71 * height) / scale, (0.76 * width) / (scale * Math.min(aspect, 1.35)))
        const target = center.clone()
        if (portrait) target.y -= back * scale * 0.21
        else target.addScaledVector(new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), -0.32 * back * scale)
        const eye = target.clone().addScaledVector(new Vector3(Math.sin(yaw), 0.19, Math.cos(yaw)), back)
        return { eye: eye.toArray(), target: target.toArray() }
      }
    }
    parent.add(root)
    return () => {
      parent.remove(root)
      disposeMuseum(root)
    }
  }, [scene, away, a, b, c])
  return <group name="world-improvements" ref={mount} />
}
