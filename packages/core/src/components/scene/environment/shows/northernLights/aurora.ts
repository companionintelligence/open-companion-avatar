import { useFrame } from '@react-three/fiber'
import { useXR } from '@react-three/xr'
import { useEffect, useMemo } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  CustomBlending,
  DataTexture,
  DoubleSide,
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  OneFactor,
  OrthographicCamera,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector4,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
  type WebGLRenderer
} from 'three'
import { useContextReturns } from '../../../rendering/useContextReturns'
import { levelOf, sceneTime, still } from '../../levels'
import { noisePicture } from '../shaderKit'

/**
 * Northern lights as they are: thin curtains, a hundred kilometres up, hanging along the lines of the Earth's
 * magnetism.
 *
 * Each curtain is a ribbon on a course over flat land, which winds like a river. It is thin, so it is brightest where
 * one looks along it, and where it turns back it hangs before itself. That gives the bright upright edges without
 * painting any. The ribbons are drawn into a long picture of the whole sky a few times a second, and the sky, the ice
 * and the crystals all read that one. Between two such pictures they are blended, so nothing jumps.
 */

/** The picture ends this far up, radians. Higher is only the glow that is left over. */
const highest = 0.95

/** Lengths are in hundreds of kilometres: the lower edge of every curtain hangs at 1. */
interface Curtain {
  /** How far off its course is, straight ahead: while the sky sleeps, and when it is awake. */
  far: [number, number]
  /** How much nearer it comes with each step to the right, and how it goes round the visitor. */
  slope: number
  bend: number
  /** How strongly it winds. */
  swing: [number, number]
  /** How far up its light reaches. */
  tall: [number, number]
  light: [number, number]
  /** How much of it is violet. */
  violet: number
  /** At which share of the waking it begins, and at which it is all there. */
  wakes: [number, number]
  /** The way its middle lies from straight ahead, radians: 2 is behind the visitor, on the right. */
  turned?: number
}

const curtains: readonly Curtain[] = [
  // The arc that is always there, low over the mountains.
  {
    ...{ far: [6.4, 7], slope: -0.05, bend: 0.012, swing: [0.35, 0.8] },
    ...{ tall: [0.36, 0.5], light: [4, 0.8], violet: 0.2, wakes: [0, 0.5] }
  },
  // The great curtain, from low on the left to high on the right.
  {
    ...{ far: [6.4, 5.1], slope: 0.24, bend: 0.012, swing: [0.3, 1] },
    ...{ tall: [0.2, 0.62], light: [0, 1.25], violet: 0.75, wakes: [0, 0.5] }
  },
  // A second one behind it, that crosses it.
  {
    ...{ far: [5, 3], slope: -0.12, bend: 0.03, swing: [0.4, 0.9] },
    ...{ tall: [0.2, 0.7], light: [0, 0.62], violet: 1, wakes: [0.3, 0.9] }
  },
  // High up, wide and faint.
  {
    ...{ far: [3.4, 1.7], slope: 0.05, bend: 0.05, swing: [0.4, 0.7] },
    ...{ tall: [0.3, 0.9], light: [0, 0.32], violet: 1.1, wakes: [0.5, 1] }
  },
  // Two behind the visitor. Neither goes past the place where the picture's ends meet.
  {
    ...{ far: [5.4, 4.6], slope: 0.1, bend: 0.02, swing: [0.4, 0.9], turned: 2.1 },
    ...{ tall: [0.25, 0.5], light: [0.2, 0.55], violet: 0.6, wakes: [0.2, 0.9] }
  },
  {
    ...{ far: [5.8, 5], slope: -0.1, bend: 0.02, swing: [0.4, 0.9], turned: -2.1 },
    ...{ tall: [0.25, 0.5], light: [0.2, 0.45], violet: 0.6, wakes: [0.3, 1] }
  }
]

/** Half as long as a curtain is, measured along all its bends, and half as wide as it is seen from here. */
const long = 20
const wide = 13
/** Bends longer than this are taken out again, or the ends would swing about like a rope. */
const steady = 6

const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Places on every curtain: which step along it, how far up (0 to 1), and which one it is. */
function ribbons(columns: number, rows: number) {
  const seats: number[] = []
  const index: number[] = []
  curtains.forEach((_, which) => {
    const first = seats.length / 3
    for (let i = 0; i <= columns; i++) for (let k = 0; k <= rows; k++) seats.push(i, k / rows, which)
    for (let i = 0; i < columns; i++)
      for (let k = 0; k < rows; k++) {
        const a = first + i * (rows + 1) + k
        const b = a + rows + 1
        index.push(a, b, a + 1, b, b + 1, a + 1)
      }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('seat', new BufferAttribute(new Float32Array(seats), 3))
  geometry.setIndex(index)
  return geometry
}

/**
 * Gives what lays the course of a curtain down in `out`: for each step along it, where it hangs over the land and how
 * thick it is for whoever looks at it from here. Its direction swings to and fro in waves that travel along it, as a
 * river's does, so it can turn back but never crosses itself. It runs many times a second, so its arrays are made once.
 */
function winding(columns: number, out: Float32Array) {
  const step = (2 * long) / columns
  const more = Math.ceil(steady / step)
  const count = columns + 1 + 2 * more
  const [xs, zs] = [new Float32Array(count + 1), new Float32Array(count + 1)]
  return (
    which: number,
    { far, slope, bend, swing }: Record<'far' | 'slope' | 'bend' | 'swing', number>,
    time: number
  ) => {
    const at = which * (columns + 1) * 4
    const k = which * 2.1
    let [x, z, sumX, sumZ] = [0, 0, 0, 0]
    for (let i = 0; i < count; i++) {
      const s = (i - more) * step - long
      const folds = MathUtils.smoothstep(Math.sin(s * 0.37 - time * 0.043 + k * 1.9), -0.5, 0.9)
      const way =
        swing *
        (0.55 * Math.sin(s * 0.42 + time * 0.045 + k) +
          0.95 * Math.sin(s * 1.12 - time * 0.1 + k * 2.3 + 0.9 * Math.sin(s * 0.23 + time * 0.031)) +
          1.25 * folds * Math.sin(s * 2.7 + time * 0.23 + k * 1.3 + 1.1 * Math.sin(s * 0.61 - time * 0.05)) +
          0.14 * Math.sin(s * 7.3 - time * 0.57 + 1.5 * Math.sin(s * 1.7 + time * 0.12)))
      x += Math.cos(way) * step
      z += Math.sin(way) * step
      xs[i + 1] = sumX += x
      zs[i + 1] = sumZ += z
    }
    // Each place without the middle of all places round it, and with the course instead.
    const around = 2 * more + 1
    let [lastX, lastZ] = [0, 0]
    for (let i = 0; i <= columns; i++) {
      const [a, b] = [i, i + around]
      const middle = i + more
      const px = xs[middle + 1] - xs[middle] - (xs[b] - xs[a]) / around
      const pz = zs[middle + 1] - zs[middle] - (zs[b] - zs[a]) / around
      const across = ((i / columns) * 2 - 1) * wide
      const seenX = across + px
      const seenZ = -(far - slope * across + bend * across * across) + pz
      const spot = at + i * 4
      out[spot] = seenX
      out[spot + 1] = seenZ
      if (i > 0) {
        const [dx, dz] = [seenX - lastX, seenZ - lastZ]
        const edge = (dx * seenZ - dz * seenX) / (Math.hypot(dx, dz) * Math.hypot(seenX, seenZ) + 1e-6)
        // It is thin, so it is brighter where one looks along it. Right where it turns it is round, and fades.
        out[spot + 2] = (0.54 * MathUtils.smoothstep(Math.abs(edge), 0, 0.75)) / Math.sqrt(edge * edge + 0.03)
        if (i === 1) out[at + 2] = out[spot + 2]
      }
      out[spot + 3] = i * step - long
      ;[lastX, lastZ] = [seenX, seenZ]
    }
  }
}

/** The way across the picture: finer straight ahead than behind the visitor, by the same rule as `farAt`. */
const across = /* glsl */ `0.5 + 0.375 * sin(turn * 0.5) + 0.0397887 * turn`

const ribbonMaterial = (courses: DataTexture) =>
  new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    forceSinglePass: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    uniforms: {
      moment: { value: 0 },
      calm: { value: 1 },
      noises: noisePicture(),
      courses: { value: courses },
      temper: { value: curtains.map(() => new Vector4()) }
    },
    vertexShader: /* glsl */ `
      attribute vec3 seat;
      uniform highp sampler2D courses;
      uniform vec4 temper[${curtains.length}];
      // A curtain that is seen from its edge is narrower than a dot. Its light is then read inside it, not beside it.
      centroid varying vec4 spot;
      centroid varying float thing;
      void main() {
        int which = int(seat.z + 0.5);
        vec4 how = temper[which], place = texelFetch(courses, ivec2(int(seat.x + 0.5), which), 0);
        // From a little under the edge to where nothing is left, closer together below.
        float y = -0.16 + 3.6 * seat.y * (0.4 + 0.6 * seat.y);
        float up = 1.0 + y * how.x;
        // The lines of magnetism lean to the south.
        vec2 at = place.xy + vec2(0.0, (up - 1.0) * 0.24);
        float turn = clamp(atan(at.x, -at.y) + how.w, -3.13, 3.13);
        float ends = 1.0 - smoothstep(${(long * 0.72).toFixed(1)}, ${long.toFixed(1)}, abs(place.w));
        spot = vec4(place.w, y, place.z * how.y * ends, how.z);
        thing = seat.z;
        gl_Position = vec4((${across}) * 2.0 - 1.0, atan(up, length(at)) / ${highest.toFixed(3)} * 2.0 - 1.0, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float moment, calm;
      uniform sampler2D noises;
      centroid varying vec4 spot;
      centroid varying float thing;
      void main() {
        float x = spot.x, y = spot.y, k = thing;
        // Rays: long ones that wander, and fine ones that come and go.
        float wide = texture2D(noises, vec2(x * 0.021 - moment * 0.0023 + k * 0.31, moment * 0.0061 + k * 0.17)).b;
        float long_ = texture2D(noises, vec2(x * 0.17 + moment * 0.0045, moment * 0.013 + k * 0.37)).r;
        float fine = texture2D(noises, vec2(x * 1.05 - moment * 0.007, moment * 0.027 + k * 0.61)).g;
        float hair = texture2D(noises, vec2(x * 3.1 + moment * 0.011, moment * 0.041 + k * 0.23)).a;
        float rays = smoothstep(0.22, 0.80, long_ * 0.42 + fine * 0.32 + hair * 0.26);
        // Its light wanders along it, and only a little while the sky sleeps.
        float shown = smoothstep(0.25, 0.75, wide);
        shown = mix(0.18 + 1.25 * shown, 0.34 + 0.58 * shown, calm);
        float reach = mix(0.45, 1.75, rays * long_);
        float up = max(y, 0.0) / reach;
        float edge = smoothstep(-0.04 - 0.03 * fine, 0.06, y);
        float body = edge * exp(-up * 3.0) * mix(0.5 + 0.5 * rays, 0.15 + 1.15 * rays, smoothstep(0.0, 0.5, y));
        float veil = smoothstep(0.05, 0.7, up) * exp(-up * 1.3) * (0.10 + 1.05 * rays * (0.35 + 0.65 * rays));
        float below = (y + 0.03) / 0.065;
        float hem = exp(-below * below) * smoothstep(0.45, 0.85, wide * 0.5 + hair * 0.2 + fine * 0.3);
        vec3 light = mix(vec3(0.13, 0.90, 0.40), vec3(0.05, 0.42, 0.70), smoothstep(0.15, 0.95, up)) * body;
        light += vec3(0.40, 0.13, 0.68) * veil * spot.w;
        light += vec3(0.62, 0.10, 0.52) * hem * spot.w * 0.42;
        gl_FragColor = vec4(light * (spot.z * shown * (1.0 - smoothstep(2.4, 3.4, y))), 1.0);
      }`
  })

export interface Aurora {
  /** Has `vec3 auroraAt(vec3 way, float blur)`: its light from that way. Each step of `blur` makes it twice as soft. */
  glsl: string
  uniforms: Record<string, IUniform>
}

/** What draws the curtains, and the two pictures of them: the last moment, and the one that comes. */
function studio(small: boolean, exact: boolean) {
  const [columns, rows] = small ? [360, 8] : [640, 12]
  const places = new Float32Array((columns + 1) * curtains.length * 4)
  const wind = winding(columns, places)
  const courses = new DataTexture(places, columns + 1, curtains.length, RGBAFormat, FloatType)
  const geometry = ribbons(columns, rows)
  const material = ribbonMaterial(courses)
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.background = new Color(0)
  scene.add(mesh)
  const camera = new OrthographicCamera()
  const pictures = [0, 1].map(() => {
    const target = new WebGLRenderTarget(small ? 1536 : 2560, small ? 320 : 384, {
      type: exact ? HalfFloatType : UnsignedByteType,
      depthBuffer: false,
      samples: 4,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true
    })
    target.texture.wrapS = RepeatWrapping
    target.texture.wrapT = ClampToEdgeWrapping
    return target
  })
  const { temper, moment, calm } = material.uniforms as Record<string, IUniform>
  return {
    pictures,
    draw(gl: WebGLRenderer, target: WebGLRenderTarget, time: number, level: number) {
      moment.value = time
      const awake = Math.min(1, Math.max(0, (level - 0.22) / 0.78))
      const there = Math.min(1, level / 0.22)
      calm.value = 1 - MathUtils.smoothstep(awake, 0, 0.5)
      // A phone's tone curve bleaches strong light, and the arc of a sleeping sky is to stay green.
      const dim = there * (small ? 1 - 0.22 * (calm.value as number) : 1)
      curtains.forEach(({ far, slope, bend, swing, tall, light, violet, wakes, turned = 0 }, i) => {
        const t = MathUtils.smoothstep(awake, ...wakes)
        // For a visitor who asked for less motion it hangs in its place from the start, and only its light comes.
        const up = still.value ? 1 : t
        wind(i, { far: mix(...far, up), slope: slope * (0.3 + 0.7 * up), bend, swing: mix(...swing, up) }, time)
        const how = (temper.value as Vector4[])[i]
        how.set(mix(...tall, up), mix(...light, t) * dim, violet * (0.25 + 0.75 * t), turned)
      })
      courses.needsUpdate = true
      const before = gl.getRenderTarget()
      const { enabled } = gl.xr
      gl.xr.enabled = false
      gl.setRenderTarget(target)
      gl.render(scene, camera)
      gl.setRenderTarget(before)
      gl.xr.enabled = enabled
    },
    dispose() {
      courses.dispose()
      geometry.dispose()
      material.dispose()
      for (const picture of pictures) picture.dispose()
    }
  }
}

/** The northern lights as this scene's shaders read them, drawn anew 12 times a second, or 20 on a computer. */
export function useAurora(small = false): Aurora {
  const uniforms = useMemo(
    () => ({
      auroraWas: { value: null as Texture | null },
      auroraIs: { value: null as Texture | null },
      auroraShare: { value: 0 }
    }),
    []
  )
  const room = useMemo(() => {
    const studios = new Map<WebGLRenderer, ReturnType<typeof studio>>()
    return {
      studios,
      step: 1 / (small ? 12 : 20),
      /** When the later picture is of, on a clock that runs even for a visitor who wants less motion. */
      next: -1,
      now: 0,
      /** What the later picture shows, and how many in a row have shown the same. */
      time: 0,
      level: 0,
      alike: 0
    }
  }, [small])
  useEffect(
    () => () => {
      for (const one of room.studios.values()) one.dispose()
      room.studios.clear()
      room.next = -1
    },
    [room]
  )
  const away = useXR((state) => state.mode === 'immersive-ar')
  const returns = useContextReturns()
  // After a lost context the pictures are empty, and after augmented reality they are old.
  useEffect(() => {
    room.next = -1
  }, [room, away, returns])
  useFrame(({ gl }, dt) => {
    // In augmented reality the lake is put away, and nobody sees its sky.
    if (away && room.next >= 0) return
    let one = room.studios.get(gl)
    if (!one) {
      const exact = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float')
      room.studios.set(gl, (one = studio(small, exact)))
      room.next = -1
    }
    room.now += Math.min(dt, 0.1)
    const { step, now } = room
    const level = levelOf('aurora').value
    const time = sceneTime.value
    if (room.next < 0 || time !== room.time || level !== room.level) room.alike = 0
    // Where time stands still both pictures are the same in the end, and are kept.
    if (room.alike > 1) return
    if (now >= room.next) {
      const [was, is] = one.pictures
      if (room.next < 0 || now - room.next > step) {
        one.draw(gl, is, time, level)
        room.next = now
      }
      // The one that came is now the one that was, and the other is drawn as the sky will be a step from now.
      one.pictures.reverse()
      one.draw(gl, was, still.value ? time : time + step, level)
      room.next += step
      room.time = time
      room.level = level
      room.alike++
      uniforms.auroraWas.value = is.texture
      uniforms.auroraIs.value = was.texture
    }
    uniforms.auroraShare.value = 1 - (room.next - now) / step
  })
  return useMemo(
    () => ({
      uniforms,
      glsl: /* glsl */ `
        uniform sampler2D auroraWas, auroraIs;
        uniform float auroraShare;
        vec3 auroraAt(vec3 way, float blur) {
          float turn = atan(way.x, -way.z);
          vec2 at = vec2(${across}, asin(clamp(way.y, -1.0, 1.0)) / ${highest.toFixed(3)});
          vec3 light = mix(textureLod(auroraWas, at, blur).rgb, textureLod(auroraIs, at, blur).rgb, auroraShare);
          return light * (1.0 - smoothstep(0.82, 1.0, at.y)) * step(0.0, at.y);
        }`
    }),
    [uniforms]
  )
}
