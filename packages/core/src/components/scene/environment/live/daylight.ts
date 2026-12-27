import * as T from 'three'
import type { JourneyId } from '../environmentTypes'
import type { Kit } from '../dioramas/kit'
import { surveys } from './places'

// Horizon colour, zenith, solar azimuth/elevation in radians, diffuse sky
// transmission, direct illuminance and the share of the scanned sky to retain.
const skies: Record<JourneyId, [string, string, number, number, number, number, number]> = {
  'old-gate': ['#edb76b', '#524665', -0.59, 0.13, 0.68, 2.37, 0.42],
  'northern-lights': ['#316c76', '#0b1438', 0.31, -0.21, 0.53, 1.65, 0.32],
  'star-deck': ['#2f384f', '#020314', 0.47, 0.21, 0.55, 3.42, 0],
  'concert-stage': ['#ce7056', '#322a57', 0.64, -0.07, 0.58, 1.65, 0.35],
  retrofutura: ['#dd754c', '#182347', 0.51, 0.043, 0.45, 1.56, 0.26],
  kitchen: ['#ffb85d', '#604364', -0.45, 0.086, 0.58, 2.12, 0.26],
  workshop: ['#e4c893', '#4589bc', 0.69, 0.31, 0.92, 3.1, 0.61],
  observatory: ['#645a96', '#071125', 0.42, -0.14, 0.35, 1.47, 0.17],
  'record-shop': ['#fc8653', '#49306d', 0.35, 0.047, 0.52, 1.63, 0.31],
  'datacenter-1970s': ['#e6c7a1', '#516880', -0.55, 0.205, 0.83, 2.21, 0.87],
  'museum-1960s': ['#9cc1cb', '#2e4778', 0.36, 0.138, 0.67, 2.37, 0.49],
  'museum-1970s': ['#e8ad72', '#457987', -0.32, 0.188, 0.82, 2.73, 0.56],
  'museum-1980s': ['#803865', '#080e27', 0.6, -0.19, 0.38, 1.03, 0.23],
  'museum-1990s': ['#bbdbec', '#43619e', -0.28, 0.35, 0.91, 3.06, 0.68],
  'cinder-gate': ['#854a36', '#171831', -0.51, -0.16, 0.38, 1.33, 0.27],
  tidewatch: ['#6f8eb8', '#031023', -0.23, -0.06, 0.47, 1.41, 0.36],
  'aurora-post': ['#2e7688', '#020e27', 0.48, -0.18, 0.42, 1.47, 0.26],
  'storm-orchard': ['#aea6a2', '#292b43', 0.47, 0.12, 0.59, 1.63, 0.93],
  'star-ferry': ['#141827', '#01031a', 0.61, 0.14, 0.34, 3.72, 0],
  'gaussian-workshop': ['#f8e7d6', '#72b3cd', 0.75, 0.48, 1.04, 3.16, 0.71],
  none: ['#98738b', '#081c32', 0.5, -0.09, 0.48, 1.39, 0.57]
}
export function daylight(
  k: Kit,
  id: JourneyId,
  sun: T.DirectionalLight,
  ambient: T.HemisphereLight,
  sky: T.ShaderMaterial
) {
  const [low, high, bearing, altitude, fill, key, transmission] = skies[id]
  const { warmth, accent } = surveys[id]
  const up = altitude > 0
  ambient.intensity = fill
  sun.intensity = key
  if (id === 'star-ferry' || id === 'star-deck') return
  const position = new T.Vector3(
    Math.sin(bearing) * Math.cos(altitude),
    Math.sin(altitude),
    -Math.cos(bearing) * Math.cos(altitude)
  )
  if (up) {
    sun.position.copy(position).multiplyScalar(32)
    sun.position.y = Math.max(6, sun.position.y)
    sun.color.lerp(new T.Color(low), 0.24)
  }
  sky.defines.VISTA = true
  for (const flag of ['POLAR', 'MARINE', 'RUINS', 'SQUALL']) {
    if (!['aurora-post', 'tidewatch', 'storm-orchard', 'cinder-gate', 'northern-lights'].includes(id)) delete sky.defines[flag]
  }
  Object.assign(sky.uniforms, {
    skyline: { value: new T.Color(low) },
    zenith: { value: new T.Color(high) },
    disc: { value: position },
    daylight: { value: up ? transmission : 0 },
    cloudCover: { value: transmission }
  })
  // Low practical fill from the equipment. The colour of the approaching
  // light changes when the crew powers the last instrument.
  const pool = k.add(new T.PointLight(up ? warmth : accent, 0, 6.4), [surveys[id].side * 3, 2.2, 2.5])
  k.ticks.push((time, phase) => {
    pool.intensity = (up ? 2.8 : 6.1) + (phase > 1 ? 3 : 0) + 0.12 * Math.sin(time * 2.2)
  })
}
