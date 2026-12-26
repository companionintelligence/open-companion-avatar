import { useMemo } from 'react'
import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type IUniform } from 'three'
import { usePictures } from '../../pictures'
import { noisePicture } from '../shaderKit'

/** Dunes and rocks of the other world at four distances, in one picture, by `scripts/rooms/pictures/old_gate.py`. */
const pictures = ['/assets/environments/old-gate/show-world.webp']

/** The same numbers as in that script: rows of the picture, and the lowest and highest of each strip in degrees. */
const tall = 1504
const strips = [
  { name: 'NEAR', first: 0, rows: 344, low: -11.6, high: -2.05 },
  { name: 'DUNES', first: 352, rows: 320, low: -9.6, high: -0.5 },
  { name: 'ROCKS', first: 680, rows: 552, low: -5.6, high: 9.75 },
  { name: 'FAR', first: 1240, rows: 256, low: -2.6, high: 7.4 }
]
const number = (n: number) => n.toFixed(6)
const tangent = (degrees: number) => Math.tan((degrees * Math.PI) / 180)

/**
 * `vec3 otherWorld(vec3 eye, vec3 way)`: what somebody at `eye` sees through the gate in the direction `way`, in the
 * colours of the screen. Before that, and outside of every condition, `takeRun(way)` has to be called.
 *
 * It is a place and no picture on a wall: each distance is looked up where the ray meets it, so the dunes move against
 * the rocks and these against the planet as the visitor moves, and each eye of a headset sees its own side of them. The
 * land was drawn from where a visitor first stands. From there it is exact.
 */
export const OTHER_WORLD = /* glsl */ `
  uniform sampler2D worldPicture, worldNoise;
  uniform float worldTime;
  const vec3 DRAWN_FROM = vec3(0.0, 1.6, 2.9);
  // Straight up in the picture is the tangent of the angle: first row, rows, tangent of the lowest and the highest.
  ${strips
    .map(
      ({ name, first, rows, low, high }) =>
        `const vec4 ${name} = vec4(${[first / tall, rows / tall, tangent(low), tangent(high)].map(number).join(', ')});`
    )
    .join('\n  ')}
  const vec3 PLANET = vec3(0.0829, 0.1788, -0.9804);
  const vec3 SUN_THERE = vec3(-0.8333, 0.4384, -0.3367);

  float turnOf(vec3 way) { return 0.5 + atan(3.2 * way.x, -way.z) * 0.31830989; }

  /** How far down in a strip a way leads, from 0 to 1. */
  float downIn(vec3 way, vec4 strip) { return (strip.w - way.y / length(way.xz)) / (strip.w - strip.z); }

  /** The top rows of every strip are empty, and what lies above them as well: nothing has to be looked up there. */
  const float EMPTY = 0.007;

  vec2 inStrip(vec3 way, float down, vec4 strip) {
    return vec2(turnOf(way), strip.x + strip.y * min(down, 0.994));
  }

  /** How fast the way runs over the screen. Asked for inside a condition it would not be defined. */
  vec2 runX, runY;
  float wayStep;
  void takeRun(vec3 way) {
    vec2 turned = vec2(turnOf(way), way.y / length(way.xz));
    runX = dFdx(turned);
    runY = dFdy(turned);
    wayStep = length(fwidth(way));
  }

  /** How fast a strip runs over the screen, from how fast the way does. */
  vec2 runIn(vec2 run, vec4 strip) { return run * vec2(1.0, strip.y / (strip.z - strip.w)); }

  /** 0 at the top of a strip, where a blurred look at the picture would find the strip above it. */
  float clear(float down) { return smoothstep(0.02, 0.09, down); }

  /** The planet with its rings, and how much of it hides the sky. The light of the sky lies over all of it. */
  vec4 planetAt(vec3 way, float dot_) {
    vec3 right = normalize(cross(PLANET, vec3(0.0, 1.0, 0.0))), up = cross(right, PLANET);
    vec2 at = vec2(dot(way, right), dot(way, up)) / 0.0455;
    float r = length(at);
    if (r > 2.75) return vec4(0.0);
    dot_ /= 0.0455;
    const vec3 light = vec3(-0.76, 0.46, 0.46);
    const vec3 pole = vec3(0.3030, 0.9091, 0.2857);
    vec4 result = vec4(0.0);
    if (r < 1.0) {
      vec3 out_ = vec3(at, sqrt(1.0 - r * r));
      float lat = dot(out_, pole);
      float bend = textureLod(worldNoise, vec2(out_.x * 0.35 - out_.z * 0.12, lat * 0.9), 0.0).r - 0.5;
      float band = textureLod(worldNoise, vec2(0.37, lat * 0.62 + bend * 0.05), 0.0).g;
      float thin = textureLod(worldNoise, vec2(0.71, lat * 1.7 + bend * 0.09), 0.0).b;
      vec3 stuff = mix(vec3(0.78, 0.55, 0.42), vec3(1.0, 0.93, 0.80), smoothstep(0.3, 0.7, band));
      stuff = mix(stuff, vec3(0.72, 0.60, 0.62), 0.55 * smoothstep(0.55, 0.8, thin));
      float day = smoothstep(-0.10, 0.75, dot(out_, light));
      // The shadow of the rings on it.
      float off = -dot(out_, pole) / dot(light, pole);
      float ring = length(out_ + light * off);
      day *= 1.0 - 0.55 * step(0.0, off) * smoothstep(1.38, 1.46, ring) * (1.0 - smoothstep(2.2, 2.3, ring));
      result = vec4(stuff * day * (0.55 + 0.45 * out_.z), 1.0) * (1.0 - smoothstep(1.0 - 1.6 * dot_, 1.0, r));
    }
    // The rings: where the ray goes through their plane.
    float deep = -(at.x * pole.x + at.y * pole.y) / pole.z;
    vec3 on = vec3(at, deep);
    float ring = length(on);
    float edge = dot_ * 2.5;
    float there = smoothstep(1.36 - edge, 1.36 + edge, ring) * (1.0 - smoothstep(2.34 - edge, 2.34 + edge, ring));
    if (there > 0.0 && (deep > 0.0 || r > 1.0 - dot_)) {
      float grain = textureLod(worldNoise, vec2(ring * 0.61, 0.13), 0.0).a;
      float fine = textureLod(worldNoise, vec2(ring * 1.9, 0.57), 0.0).r;
      there *= 0.40 + 0.75 * smoothstep(0.25, 0.75, grain * 0.65 + fine * 0.35);
      there *= 1.0 - 0.85 * (1.0 - smoothstep(0.02, 0.045, abs(ring - 1.98)));
      float along = dot(on, light);
      float shade = along < 0.0 ? smoothstep(0.92, 1.04, length(on - light * along)) : 1.0;
      vec4 band = vec4(vec3(1.0, 0.88, 0.74) * shade, 1.0) * clamp(there, 0.0, 1.0) * 0.8;
      result = band + result * (1.0 - band.a);
    }
    return result;
  }

  vec3 skyThere(vec3 way, float px) {
    float up = max(way.y, 0.0);
    vec3 light = mix(vec3(1.0, 0.76, 0.47), vec3(0.93, 0.53, 0.29), smoothstep(0.0, 0.15, up));
    light = mix(light, vec3(0.70, 0.35, 0.27), smoothstep(0.12, 0.36, up));
    light = mix(light, vec3(0.30, 0.20, 0.33), smoothstep(0.3, 0.85, up));
    light += vec3(0.32, 0.22, 0.10) * pow(max(dot(way, SUN_THERE), 0.0), 5.0);
    vec4 planet = planetAt(way, px);
    light = light * (1.0 - 0.30 * planet.a) + planet.rgb * vec3(0.44, 0.47, 0.50);
    // A small moon.
    vec3 off = way - normalize(vec3(-0.0905, 0.2140, -1.0));
    float r = length(off) / 0.0072;
    float lit = smoothstep(-0.7, 0.5, dot(off, vec3(-0.8, 0.5, 0.0)) / 0.0072);
    light += vec3(0.24, 0.27, 0.30) * (1.0 - smoothstep(0.75, 1.0, r)) * lit;
    // High, thin clouds, drawn out by the wind.
    vec2 at = way.xz / (up + 0.12);
    at = mat2(0.96, 0.28, -0.28, 0.96) * at;
    float bend = textureLod(worldNoise, at * 0.05, 0.0).a;
    float veil = textureLod(worldNoise, at * vec2(0.11, 0.21) + vec2(worldTime * 0.0012, bend * 0.10), 0.0).g;
    float hair = textureLod(worldNoise, at * vec2(0.17, 0.95) + vec2(worldTime * 0.0021, bend * 0.35), 0.0).b;
    float cloud = smoothstep(0.40, 0.90, veil * 0.62 + hair * 0.42) * smoothstep(0.03, 0.12, up);
    return mix(light, vec3(1.0, 0.87, 0.68), cloud * 0.42);
  }

  /** Puts something behind all that has been seen so far. */
  void under(inout vec4 sum, vec4 more) { sum += vec4(more.rgb, 1.0) * (more.a * (1.0 - sum.a)); }

  vec3 otherWorld(vec3 eye, vec3 way) {
    way.z = min(way.z, -0.02);

    // The brow of the near dune: level ground first, and at its end the edge that one sees against the valley.
    float brow = (-9.7 - eye.z) / way.z, ground = way.y < -0.0005 ? (0.24 - eye.y) / way.y : 1e6;
    float far = min(brow, ground);
    vec3 near = eye + way * far, seen = near - DRAWN_FROM;

    // From the nearest to the farthest: what hides all behind it ends the look.
    vec4 sum = vec4(0.0);
    float down = downIn(seen, NEAR);
    if (down > EMPTY) {
      vec2 a = inStrip(seen, down, NEAR);
      // Whoever comes closer than where it was drawn from sees it larger.
      float larger = far / length(seen);
      vec4 land = textureGrad(worldPicture, a, runIn(runX, NEAR) * larger, runIn(runY, NEAR) * larger);
      // Thin veils of sand run over the ground.
      if (land.a > 0.0) {
        vec2 on = near.xz * mat2(0.93, 0.37, -0.37, 0.93);
        vec2 drift = vec2(on.x * 0.11 - worldTime * 0.23, on.y * 0.42 + 0.02 * worldTime);
        float veil = textureLod(worldNoise, drift, 0.0).b
          * textureLod(worldNoise, vec2(on.x * 0.027 - worldTime * 0.05, on.y * 0.05), 0.0).a;
        land.rgb = mix(land.rgb, vec3(1.0, 0.74, 0.46), 0.55 * smoothstep(0.28, 0.62, veil));
      }
      under(sum, land);
      // And off the crests: just above an edge, where a blurred look at the picture already finds some of the dune.
      if (sum.a < 0.99) {
        float blown = textureLod(worldNoise, vec2(a.x * 7.0 - worldTime * 0.17, a.y * 19.0 + a.x * 8.0), 0.0).g;
        float crest = textureLod(worldPicture, a + vec2(0.0, 0.006), 4.0).a * clear(down);
        under(sum, vec4(1.0, 0.74, 0.46, crest * smoothstep(0.4, 0.9, blown) * 0.6));
      }
    }
    seen = eye + way * ((-50.0 - eye.z) / way.z) - DRAWN_FROM;
    down = downIn(seen, DUNES);
    if (sum.a < 0.99 && down > EMPTY) {
      vec2 b = inStrip(seen, down, DUNES);
      under(sum, textureGrad(worldPicture, b, runIn(runX, DUNES), runIn(runY, DUNES)));
      if (sum.a < 0.99) {
        float blown = textureLod(worldNoise, vec2(b.x * 9.0 - worldTime * 0.075, b.y * 26.0 + b.x * 6.0), 0.0).r;
        float crest = textureLod(worldPicture, b + vec2(0.0, 0.0045), 3.6).a * clear(down);
        under(sum, vec4(1.0, 0.76, 0.48, crest * smoothstep(0.45, 0.95, blown) * 0.65));
      }
    }
    far = (-150.0 - eye.z) / way.z;
    seen = eye + way * far - DRAWN_FROM;
    if (sum.a < 0.99 && max(downIn(seen, ROCKS), downIn(way, FAR)) > EMPTY) {
      // Warm air over the plain makes what stands behind it tremble.
      float air = (textureLod(worldNoise, vec2(way.x * 2.3, way.y * 7.0 - worldTime * 0.045), 0.0).a - 0.5) * 0.0011;
      vec3 warped = vec3(way.x, way.y + air, way.z);
      seen.y += air * far;
      down = downIn(seen, ROCKS);
      if (down > EMPTY)
        under(sum, textureGrad(worldPicture, inStrip(seen, down, ROCKS), runIn(runX, ROCKS), runIn(runY, ROCKS)));
      down = downIn(warped, FAR);
      if (sum.a < 0.99 && down > EMPTY)
        under(sum, textureGrad(worldPicture, inStrip(warped, down, FAR), runIn(runX, FAR), runIn(runY, FAR)));
    }
    if (sum.a < 0.99) under(sum, vec4(skyThere(way, wayStep), 1.0));
    return sum.rgb;
  }
`

/** What `OTHER_WORLD` needs. */
export function useOtherWorld(time: IUniform<number>): Record<string, IUniform> {
  const [land] = usePictures(pictures, 'as in models')
  return useMemo(() => {
    land.colorSpace = SRGBColorSpace
    land.wrapS = land.wrapT = ClampToEdgeWrapping
    land.magFilter = LinearFilter
    land.minFilter = LinearMipmapLinearFilter
    land.generateMipmaps = true
    land.anisotropy = 4
    land.needsUpdate = true
    return { worldPicture: { value: land }, worldNoise: noisePicture(), worldTime: time }
  }, [land, time])
}
