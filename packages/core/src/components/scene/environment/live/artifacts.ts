import * as T from 'three'
import type { Kit } from '../dioramas/kit'
import type { JourneyId } from '../environmentTypes'

// Keep literal URLs here for the build's asset catalog check.
export const artifacts: Record<JourneyId, string> = {
  'old-gate': '/assets/environments/artifacts/old-gate.glb',
  'northern-lights': '/assets/environments/artifacts/northern-lights.glb',
  'star-deck': '/assets/environments/artifacts/star-deck.glb',
  'concert-stage': '/assets/environments/artifacts/concert-stage.glb',
  retrofutura: '/assets/environments/artifacts/retrofutura.glb',
  kitchen: '/assets/environments/artifacts/kitchen.glb',
  workshop: '/assets/environments/artifacts/workshop.glb',
  observatory: '/assets/environments/artifacts/observatory.glb',
  'record-shop': '/assets/environments/artifacts/record-shop.glb',
  'datacenter-1970s': '/assets/environments/artifacts/datacenter-1970s.glb',
  'museum-1960s': '/assets/environments/artifacts/museum-1960s.glb',
  'museum-1970s': '/assets/environments/artifacts/museum-1970s.glb',
  'museum-1980s': '/assets/environments/artifacts/museum-1980s.glb',
  'museum-1990s': '/assets/environments/artifacts/museum-1990s.glb',
  'cinder-gate': '/assets/environments/artifacts/cinder-gate.glb',
  tidewatch: '/assets/environments/artifacts/tidewatch.glb',
  'aurora-post': '/assets/environments/artifacts/aurora-post.glb',
  'storm-orchard': '/assets/environments/artifacts/storm-orchard.glb',
  'star-ferry': '/assets/environments/artifacts/star-ferry.glb',
  'gaussian-workshop': '/assets/environments/artifacts/gaussian-workshop.glb',
  none: '/assets/environments/artifacts/none.glb'
}

export function artifact(k: Kit, id: JourneyId, x: number, z: number, model?: T.Group) {
  const finishes: T.MeshStandardMaterial[] = []
  // The director can build a navigation-only field with no media loaded.
  if (model) {
    const group = k.add(model.clone(), [x, 0, z])
    group.name = 'artifact-' + id
    // Face the approach, keeping labels legible from the inspection mark.
    group.rotation.y = Math.atan2(-x, 13)
    group.traverse((node) => {
      if (!(node instanceof T.Mesh)) return
      node.castShadow = node.receiveShadow = true
      k.borrowed.add(node.geometry)
      // Kit owns local material overrides. GLTFLoader keeps the original
      // finishes and buffers in its cache when we return to the first room.
      const finish: T.MeshStandardMaterial = node.material.clone()
      node.material = finish
      if (k.assets) {
        if (finish.name === 'Oak' || finish.name === 'Cedar') {
          finish.map = k.assets.timber
          finish.color.multiplyScalar(2.8)
          finish.normalMap = k.assets.grain
          finish.normalScale.setScalar(0.46)
        } else if (['Fibre', 'Saddle', 'Paper', 'Cast'].includes(finish.name)) {
          finish.normalMap = k.assets.relief
          finish.normalScale.setScalar(finish.name === 'Paper' ? 0.035 : 0.16)
        }
      }
      finish.emissive.copy(finish.color)
      finish.emissiveIntensity = 0
      finishes.push(finish)
    })
    const size = new T.Box3().setFromObject(group).getSize(new T.Vector3())
    k.shadow([x, 0.013, z], size.x * 2.9, size.z * 2.9)
  }
  let since: number | undefined
  return (active: boolean, t: number) => {
    // A single glint catches the inlay or display as a clue comes into play.
    since = active ? (since ?? t) : undefined
    const glint = since === undefined ? 0 : Math.max(0, 1 - (t - since) / 1.8)
    for (const finish of finishes) {
      const display = finish.name === 'Focus'
      finish.emissiveIntensity = (display ? (active ? 0.68 : 0.25) : 0) + glint * 0.16
    }
  }
}
