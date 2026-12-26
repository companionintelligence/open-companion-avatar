#!/usr/bin/env node
/**
 * Paints what stands outside the windows of the star deck, once and for all, because no phone could work it out sixty
 * times a second: the clouds between the stars round the black hole and round the planet, and the planet's own.
 *
 *   node scripts/rooms/pictures/star-deck-sky.mjs [folder, assets/environments/star-deck]
 *
 * It writes show-clouds.webp, show-clouds-blue.webp and show-giant.webp in about a minute on a graphics card, and needs
 * Playwright's Chromium and cwebp. `shows/starDeck/space.ts` and `giant.ts` read them.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = fileURLToPath(new URL('../../../assets/environments/star-deck/', import.meta.url))
const folder = resolve(process.argv[2] ?? here)

const noise = /* glsl */ `
  // These two are from "Hash without Sine" (shadertoy.com/view/4djSRW, MIT, (c) 2014 David Hoskins).
  float h13(vec3 q) { q = fract(q * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
  vec3 h33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
  }
  float grad(vec3 p) {
    vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    #define G(o) dot(h33(i + o), f - o)
    return mix(
      mix(mix(G(vec3(0, 0, 0)), G(vec3(1, 0, 0)), u.x), mix(G(vec3(0, 1, 0)), G(vec3(1, 1, 0)), u.x), u.y),
      mix(mix(G(vec3(0, 0, 1)), G(vec3(1, 0, 1)), u.x), mix(G(vec3(0, 1, 1)), G(vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
  float fbm(vec3 p, int n, float less) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < n; i++) { s += a * grad(p); p = p * 2.03 + vec3(1.7, 9.2, 4.1); a *= less; }
    return s;
  }`

/** Clouds with suns inside them, on a sphere seen from its middle (stereographic, round straight ahead). */
const clouds = /* glsl */ `
  float ridge(vec3 p, int n) {
    float s = 0.0, a = 0.5, w = 1.0;
    for (int i = 0; i < n; i++) {
      float r = clamp(1.0 - abs(grad(p)) * 1.6, 0.0, 1.0);
      r *= r * w;
      w = clamp(r * 1.8, 0.0, 1.0);
      s += a * r;
      p = p * 2.07 + vec3(3.1, 7.3, 1.9);
      a *= 0.5;
    }
    return s;
  }
  vec3 wayTo(float a, float u) { a = radians(a); u = radians(u); return vec3(sin(a) * cos(u), sin(u), -cos(a) * cos(u)); }
  float density(vec3 p, int n) {
    vec3 w = vec3(fbm(p * 0.8 + 3.0, 5, 0.52), fbm(p * 0.8 + 17.0, 5, 0.52), fbm(p * 0.8 + 31.0, 5, 0.52));
    vec3 q = p + w * 1.5;
    float base = fbm(q * 1.5 + kind * 40.0, n, 0.52);
    float thread = ridge(q * 1.3 + w * 0.6 + 5.0 + kind * 13.0, n);
    return base * 1.25 + 0.75 * (thread - 0.62);
  }
  vec4 paint(vec2 uv) {
    vec2 s = (uv * 2.0 - 1.0) * vec2(0.9, 0.45) + vec2(0.0, 0.05);
    float n2 = dot(s, s);
    vec3 way = vec3(2.0 * s, n2 - 1.0) / (1.0 + n2);
    float aside = degrees(atan(way.x, -way.z)), up = degrees(asin(way.y));
    const int LAMPS = 5;
    vec3 L[LAMPS], C[LAMPS];
    if (kind < 0.5) {
      L[0] = wayTo(-31.0, 18.0) * 2.35; C[0] = vec3(1.0, 0.25, 0.17) * 0.85;
      L[1] = wayTo(29.0, 2.0) * 2.5; C[1] = vec3(0.10, 0.40, 0.80) * 0.9;
      L[2] = wayTo(-60.0, -4.0) * 2.4; C[2] = vec3(0.30, 0.20, 0.72) * 0.75;
      L[3] = wayTo(60.0, 22.0) * 2.4; C[3] = vec3(0.90, 0.24, 0.12) * 0.75;
      // The glow of the gas round the hole.
      L[4] = wayTo(0.0, 8.5) * 2.2; C[4] = vec3(1.0, 0.42, 0.12) * 0.55;
    } else {
      L[0] = wayTo(27.0, 13.0) * 2.4; C[0] = vec3(0.2, 0.55, 1.0);
      L[1] = wayTo(-52.0, 6.0) * 2.5; C[1] = vec3(0.2, 0.3, 0.95) * 0.85;
      L[2] = wayTo(58.0, -2.0) * 2.4; C[2] = vec3(0.12, 0.48, 0.85) * 0.8;
      L[3] = wayTo(-8.0, 30.0) * 2.6; C[3] = vec3(0.42, 0.34, 0.9) * 0.6;
      L[4] = wayTo(8.0, -14.0) * 2.4; C[4] = vec3(0.1, 0.5, 0.6) * 0.5;
    }
    // They lie in a band that crosses the window, and leave a clear place where the hole is.
    float lean = kind < 0.5 ? 0.22 : -0.3;
    float band = exp(-pow((way.y - 0.13 - lean * way.x) / 0.36, 2.0));
    float clear = kind < 0.5 ? exp(-pow(length(vec2(aside, (up - 9.0) * 1.3)) / 13.0, 2.0)) : 0.0;
    const float from = 1.95, to = 2.75;
    const int N = 120;
    float ds = (to - from) / float(N), jit = h13(vec3(uv * 4096.0, kind)), T = 1.0;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < N; i++) {
      float t = from + (float(i) + jit) * ds;
      vec3 p = way * t;
      float d = density(p, 9) + 0.02 + 0.22 * band - 0.10 - 0.22 * clear;
      d = smoothstep(0.0, 0.5, d * smoothstep(from, from + 0.2, t) * smoothstep(to, to - 0.2, t));
      if (d <= 0.002) continue;
      vec3 glow = vec3(0.006, 0.006, 0.012);
      for (int k = 0; k < LAMPS; k++) {
        vec3 v = L[k] - p;
        float r2 = dot(v, v), r = sqrt(r2), dark = 0.0;
        for (int j = 1; j <= 4; j++)
          dark += smoothstep(0.0, 0.5, density(p + v * (float(j) * 0.045 / max(r, 0.2)), 6) + 0.05);
        glow += C[k] * exp(-dark * 1.5) / (0.12 + r2 * 2.2);
      }
      float ext = d * 16.0;
      sum += T * glow * ext * ds * 0.5;
      T *= exp(-ext * ds * 0.9);
    }
    return vec4(sum, T);
  }`

/** A pale giant's clouds as a map, longitude from left to right and latitude up: bands that a wind has carried along. */
const giant = /* glsl */ `
  float jet(float y) { return sin(y * 17.0) * 0.6 + sin(y * 31.0 + 1.3) * 0.4; }
  float stream(vec3 p) {
    return fbm(p * vec3(3.2, 5.5, 3.2) + 2.0, 3, 0.5) * 0.55 + fbm(p * vec3(8.0, 13.0, 8.0) + 11.0, 3, 0.5) * 0.13
      + fbm(p * vec3(19.0, 27.0, 19.0) + 5.0, 2, 0.5) * 0.05;
  }
  vec4 paint(vec2 uv) {
    float lon = (uv.x - 0.5) * 6.2831853, lat = (uv.y - 0.5) * 3.14159265;
    vec3 p = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));
    const vec2 e = vec2(0.004, 0.0);
    for (int i = 0; i < 70; i++) {
      // Along the lines where 'stream' is the same, so that it swirls and never piles up.
      vec3 g = vec3(
        stream(p + e.xyy) - stream(p - e.xyy),
        stream(p + e.yxy) - stream(p - e.yxy),
        stream(p + e.yyx) - stream(p - e.yyx)) / (2.0 * e.x);
      vec3 wind = cross(p, g) * 0.00115 + cross(vec3(0, 1, 0), p) * jet(p.y) * 0.0034;
      p = normalize(p - wind * (1.0 - 0.6 * smoothstep(0.75, 1.0, abs(p.y))));
    }
    float y = p.y;
    // Bands of many widths, and fine threads in each.
    float wide = 0.5 + 0.21 * sin(y * 15.0 + 0.6) + 0.15 * sin(y * 27.0 + 2.0) + 0.09 * sin(y * 52.0 + 4.0);
    float fine = 0.06 * sin(y * 110.0) + 0.05 * sin(y * 190.0 + 1.0)
      + 0.24 * fbm(p * vec3(4.0, 40.0, 4.0) + 3.0, 5, 0.5) + 0.10 * fbm(p * vec3(20.0, 60.0, 20.0) + 9.0, 5, 0.5);
    float b = wide + fine;
    float warm = smoothstep(0.42, 0.72, 0.5 + 0.34 * sin(y * 9.0 + 2.4) + 0.35 * fbm(p * 3.0 + 20.0, 4, 0.5));
    vec3 c = mix(vec3(0.10, 0.20, 0.36), vec3(0.24, 0.41, 0.62), smoothstep(0.05, 0.38, b));
    c = mix(c, vec3(0.56, 0.69, 0.82), smoothstep(0.34, 0.66, b));
    c = mix(c, vec3(0.84, 0.88, 0.92), smoothstep(0.64, 1.0, b));
    c = mix(c, c * vec3(1.16, 0.96, 0.74) + vec3(0.03, 0.01, 0.0), warm * smoothstep(0.3, 0.8, b));
    c = mix(c, vec3(0.32, 0.48, 0.68), smoothstep(0.66, 0.98, abs(y)) * 0.7);
    return vec4(c, 1.0);
  }`

/** In the page: draws a picture in small tiles, so that no single one keeps the graphics card too long. */
async function paint({ code, kind, width, height }) {
  const tile = 256
  const canvas = Object.assign(document.createElement('canvas'), { width: tile, height: tile })
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })
  const program = gl.createProgram()
  for (const [type, text] of [
    [gl.VERTEX_SHADER, 'in vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'],
    [
      gl.FRAGMENT_SHADER,
      `precision highp float; uniform vec2 corner, whole; uniform float kind; out vec4 colour;
      ${code}
      void main() {
        vec3 light = max(paint((corner + gl_FragCoord.xy) / whole).rgb, 0.0);
        colour = vec4(mix(1.055 * pow(light, vec3(1.0 / 2.4)) - 0.055, light * 12.92, vec3(lessThan(light, vec3(0.0031308)))), 1.0);
      }`
    ]
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, '#version 300 es\n' + text)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0)
  gl.uniform2f(gl.getUniformLocation(program, 'whole'), width, height)
  gl.uniform1f(gl.getUniformLocation(program, 'kind'), kind)
  const sheet = Object.assign(document.createElement('canvas'), { width, height })
  const flat = sheet.getContext('2d')
  for (let y = 0; y < height; y += tile)
    for (let x = 0; x < width; x += tile) {
      gl.uniform2f(gl.getUniformLocation(program, 'corner'), x, y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      flat.drawImage(canvas, x, height - y - tile)
      await new Promise((done) => setTimeout(done, 1))
    }
  return sheet.toDataURL('image/png').split(',')[1]
}

const pictures = [
  { name: 'show-clouds', code: clouds, kind: 0, width: 2048, height: 1024, quality: 65 },
  { name: 'show-clouds-blue', code: clouds, kind: 1, width: 2048, height: 1024, quality: 65 },
  { name: 'show-giant', code: giant, kind: 0, width: 1024, height: 512, quality: 75 }
]

const scratch = mkdtempSync(join(tmpdir(), 'star-deck-'))
const graphics = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=vulkan', '--enable-features=Vulkan']
const browser = await chromium.launch({ args: [...graphics, '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage()
  for (const { name, code, quality, ...how } of pictures) {
    const png = join(scratch, name + '.png')
    writeFileSync(png, Buffer.from(await page.evaluate(paint, { ...how, code: noise + code }), 'base64'))
    execFileSync('cwebp', ['-quiet', '-m', '6', '-q', String(quality), png, '-o', join(folder, name + '.webp')])
    console.log(name)
  }
} finally {
  await browser.close()
  rmSync(scratch, { recursive: true })
}
