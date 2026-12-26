import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three'
import { seededRandom } from '../../../avatar/orb/orbRandom'
import { behindAvatar, FINISH, pointSize, showMaterial, untouched } from '../shaderKit'
import type { Lake } from './lake'
import { galaxy } from './sky'

/** The Big Dipper, as it stands low in the north on a winter evening: degrees to the right and up, and brightness. */
const dipper: readonly (readonly [number, number, number])[] = [
  [34.4, 19.4, 1.5],
  [34.2, 14, 0.95],
  [26, 12.4, 0.9],
  [23.6, 16.4, 0.45],
  [17.8, 17, 1.55],
  [13.1, 17.8, 1.1],
  [6.8, 14.4, 1.45]
]

/** From cool to warm, as stars are. */
const tints = ['#9fbcff', '#cfdcff', '#ffffff', '#fff0d8', '#ffc891'].map((color) => new Color(color))

/**
 * The stars, each twice: in the sky, and upside down for the ice. There are many faint ones and few bright ones, in the
 * numbers in which they really are, and a third of them stand in the galaxy's band.
 */
function starry(count: number) {
  const random = seededRandom(1604)
  const [ways, lights]: number[][] = [[], []]
  const put = ({ x, y, z }: Vector3, warmth: number, light: number) => {
    const { r, g, b } = tints[Math.min(tints.length - 1, Math.floor(warmth * tints.length))]
    ways.push(x, y, z, x, -y, z)
    for (let i = 0; i < 2; i++) lights.push(r, g, b, light)
  }
  for (const [right, up, light] of dipper) {
    const [turn, high] = [(right * Math.PI) / 180, (up * Math.PI) / 180]
    const flat = Math.cos(high)
    put(new Vector3(Math.sin(turn) * flat, Math.sin(high), -Math.cos(turn) * flat), 0.3, light)
  }
  for (let i = dipper.length; i < count; i++) {
    const turn = random() * Math.PI * 2
    const way = new Vector3(0, random(), 0)
    way.x = Math.sin(turn) * Math.sqrt(1 - way.y * way.y)
    way.z = Math.cos(turn) * Math.sqrt(1 - way.y * way.y)
    if (random() < 0.34) {
      const off = (random() + random() + random() - 1.5) * 0.24
      way.addScaledVector(galaxy, off - way.dot(galaxy)).normalize()
      way.y = Math.abs(way.y)
    }
    put(way, random() ** 1.3, Math.min(2.2, 0.11 * random() ** -0.72))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(ways), 3))
  geometry.setAttribute('light', new BufferAttribute(new Float32Array(lights), 4))
  return geometry
}

/** Farther than all that is built, and nearer than the end of what the camera draws. */
const away = 75

export function Stars({ lake, small }: { lake: Lake; small?: boolean }) {
  const [geometry, material, measure] = useMemo(() => {
    const { tall, measure } = pointSize()
    const material = showMaterial({
      uniforms: { ...lake.uniforms, tall },
      defines: { LOOKS: 1 },
      vertexShader: /* glsl */ `
        attribute vec4 light;
        uniform float tall;
        varying vec3 glow;
        ${lake.glsl}
        void main() {
          vec3 way = position, up = vec3(way.x, abs(way.y), way.z);
          gl_PointSize = 1.0;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * way * ${away.toFixed(1)}, 1.0);
          // Most of them are beside what one sees, and need no work at all.
          float beside = max(abs(gl_Position.x), abs(gl_Position.y));
          if (gl_Position.w < 0.0 || beside > gl_Position.w * 1.02) return;
          // Low down there is more air before them.
          float seen = smoothstep(0.02, 0.26, up.y) * 0.8 + 0.2 * smoothstep(0.02, 0.06, up.y);
          float soft = 1.0;
          if (way.y > 0.0) seen *= 1.0 - farAt(normalize(cameraPosition + way * 80.0 - farFrom)).a;
          else {
            // In the ice, and only where it is bare.
            vec3 p = cameraPosition + way * ((cameraPosition.y - iceLevel) / up.y);
            float deep, snow = snowAt(p.xz, deep);
            seen *= step(length((p.xz - middle) / halves), 0.98) * (1.0 - snow) * shineAt(up.y);
            seen *= 1.0 - farAt(normalize(p + up * toShore(p, up) - farFrom)).a;
            soft = 1.35;
          }
          float own = fract(light.a * 91.7 + way.x * 37.0);
          seen *= 1.0 + 0.25 * sin(time * (1.1 + 2.4 * own) + own * 40.0) * (1.0 - smoothstep(0.1, 0.75, up.y));
          // A bright one is larger. All of them are at least as large as a dot can be without going missing.
          float size = (1.9 + 1.5 * sqrt(light.a)) * soft * max(tall / 900.0, 0.8);
          glow = light.rgb * light.a * seen * (0.95 + 1.1 * exp(-light.a * 3.0));
          gl_PointSize = size;
          if (seen < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 glow;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = dot(p, p);
          gl_FragColor = vec4(glow * max(exp(-r * 3.2) - 0.041, 0.0) * 1.4, 0.0);
          ${FINISH}
        }`
    })
    return [starry(small ? 3000 : 5200), material, measure] as const
  }, [lake, small])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material]
  )
  // After the crystals, which hide them.
  return (
    <points
      geometry={geometry}
      material={material}
      renderOrder={behindAvatar}
      frustumCulled={false}
      raycast={untouched}
      onBeforeRender={measure}
    />
  )
}
