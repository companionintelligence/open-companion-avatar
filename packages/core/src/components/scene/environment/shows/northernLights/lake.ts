import { useMemo } from 'react'
import type { IUniform } from 'three'
import { levelOf, sceneTime, still } from '../../levels'
import { northernLights } from '../../scenes/northernLights'
import { useFar } from '../farView'
import { noisePicture } from '../shaderKit'
import type { Aurora } from './aurora'
import { useEtching } from './etching'
import { iceLevel, jettyEnd, jettySide, lake } from './place'
import { driftsPlate } from './scratches'
import { nightCode } from './sky'

const number = (value: number) => value.toFixed(4)

/** What the ice and all that stands on it or is mirrored in it have in common. */
export interface Lake {
  /**
   * `shineAt`: how much the ice mirrors. `snowAt`: where snow lies on it. `outThere`: what a ray comes to that leaves
   * the lake. `onWhite`: how bright snow and frost are at a place. A shader that uses it defines `LOOKS`.
   */
  glsl: string
  uniforms: Record<string, IUniform>
}

export function useLake(aurora: Aurora, small = false): Lake {
  const far = useFar(northernLights)
  const drifts = useEtching(useMemo(() => driftsPlate(small), [small]))
  return useMemo(
    () => ({
      uniforms: {
        ...far.uniforms,
        ...aurora.uniforms,
        time: sceneTime,
        still,
        noises: noisePicture(),
        drifts,
        auroraLevel: levelOf('aurora'),
        crystalLevel: levelOf('crystals'),
        farFrom: { value: far.from }
      },
      glsl: /* glsl */ `
        uniform sampler2D noises, drifts;
        uniform vec3 farFrom;
        uniform float time, still, auroraLevel, crystalLevel;
        ${far.glsl}
        ${aurora.glsl}
        ${nightCode}
        const float iceLevel = ${number(iceLevel)};
        const vec2 middle = vec2(${number(lake.x)}, ${number(lake.z)});
        const vec2 halves = vec2(${number(lake.wide)}, ${number(lake.long)});

        /** The share of the light that is mirrored: facing is 0 for a look along the ice, 1 for one straight down. */
        float shineAt(float facing) { return 0.03 + 0.97 * pow(1.0 - facing, 3.5); }

        /** Snow on the ice, 0 to 1: long low drifts, more of it toward the shore and against the jetty. */
        float snowAt(vec2 p, out float deep) {
          vec2 blown = mat2(0.82, 0.57, -0.57, 0.82) * p;
          float drift = texture2D(drifts, blown / 27.0).r * 0.66 + texture2D(drifts, blown / 6.3 + 0.37).r * 0.34;
          float rim = length((p - middle) / halves);
          vec2 jetty = max(abs(p - vec2(0.0, ${number(jettyEnd + 6)})) - vec2(${number(jettySide)}, 6.0), 0.0);
          float heap = max(smoothstep(0.84, 1.0, rim) * 0.6, exp(-dot(jetty, jetty) * 5.0) * 0.30);
          deep = drift + heap;
          return smoothstep(0.62, 0.72, deep);
        }

        /** The light on snow and frost, from the sky and from the crystals. */
        vec3 onWhite(vec2 p) {
          vec3 light = vec3(0.022, 0.063, 0.162) + vec3(0.045, 0.213, 0.124) * auroraLevel;
          vec2 near = (p - vec2(1.9, -3.7)) * vec2(0.62, 0.9), left = (p - vec2(-1.7, -3.4)) * vec2(0.7, 1.1);
          return light + vec3(0.10, 0.23, 0.31) * crystalLevel * (exp(-dot(near, near)) + 0.5 * exp(-dot(left, left)));
        }

        /** How far a ray goes over the lake until it comes to the shore, where the trees and the cabin stand. */
        float toShore(vec3 from, vec3 way) {
          vec2 o = (from.xz - middle) / (halves * 1.03), d = way.xz / (halves * 1.03);
          float a = dot(d, d), b = dot(o, d);
          return (-b + sqrt(max(b * b - a * (dot(o, o) - 1.0), 0.0))) / max(a, 1e-5);
        }

        /** What a ray that leaves a place on the lake comes to: the shore with all that stands on it, or the sky. */
        vec3 outThere(vec3 from, vec3 way, float blur) {
          float k = toShore(from, way);
          vec4 land = vec4(0.0);
          for (int i = 0; i < LOOKS; i++) {
            float off = (float(i) - float(LOOKS - 1) * 0.5) * blur;
            vec4 one = farAt(normalize(from + way * k + vec3(0.0, off * k, 0.0) - farFrom));
            land += vec4(one.rgb * one.a, one.a);
          }
          land /= float(LOOKS);
          vec3 sky = night(way) + auroraAt(way, 1.0 + blur * 60.0) * 1.7;
          return sky * (1.0 - land.a) + land.rgb;
        }`
    }),
    [far, aurora, drifts]
  )
}
