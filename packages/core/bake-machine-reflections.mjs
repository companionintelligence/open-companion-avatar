// From a workspace install with Playwright Chromium available, run
//   node packages/core/bake-machine-reflections.mjs --write
// after changing machineLights.json or the Three.js CubeUV layout. Verify with
//   node packages/core/bake-machine-reflections.mjs --check
// No server, external requests or user assets are needed.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const room = new URL('./src/components/scene/environment/', import.meta.url)
const setup = JSON.parse(await readFile(new URL('machineLights.json', room), 'utf8'))
const output = new URL('machineReflections.png', room)
const mode = process.argv[2]
assert(mode === '--check' || mode === '--write', 'Use --write to regenerate or --check to compare the existing atlas')
const stored = mode === '--check' ? (await readFile(output)).toString('base64') : undefined
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio']
})
try {
  const page = await browser.newPage()
  await page.route('**/*', async (route) => {
    const url = route.request().url()
    if (url === 'http://localhost/') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Machine room</title>' })
    }
    const file = /^http:\/\/localhost\/(three\.(?:module|core)\.js)$/.exec(url)?.[1]
    if (!file) return route.abort()
    await route.fulfill({
      contentType: 'text/javascript',
      body: await readFile(new URL(file, import.meta.resolve('three')))
    })
  })
  await page.goto('http://localhost/')
  const result = await page.evaluate(async ({ background, panels, resolution, range, stored }) => {
    const T = await import('/three.module.js')
    const gl = new T.WebGLRenderer()
    const scene = new T.Scene()
    scene.background = new T.Color(background)
    for (const { color, intensity, position, size } of panels) {
      const panel = new T.Mesh(
        new T.PlaneGeometry(),
        new T.MeshBasicMaterial({ color, toneMapped: false, side: T.DoubleSide })
      )
      panel.material.color.multiplyScalar(intensity)
      panel.position.set(...position)
      panel.scale.set(...size, 1)
      panel.lookAt(0, 0, 0)
      scene.add(panel)
    }
    const target = new T.WebGLCubeRenderTarget(resolution, { type: T.HalfFloatType })
    new T.CubeCamera(0.1, 1000, target).update(gl, scene)
    const pmrem = new T.PMREMGenerator(gl).fromCubemap(target.texture)
    const { width, height } = pmrem
    if (stored) {
      // Check orientation, roughness levels, exposure and colour transfer in
      // an actual material. PNG compression can vary between Chromium builds.
      const map = await new T.TextureLoader().loadAsync('data:image/png;base64,' + stored)
      map.mapping = T.CubeUVReflectionMapping
      map.flipY = false
      map.colorSpace = T.SRGBColorSpace
      map.minFilter = T.LinearFilter
      map.generateMipmaps = false
      const sample = new T.Scene()
      const camera = new T.OrthographicCamera(-3, 3, 1, -1, 0.1, 20)
      camera.position.z = 5
      const surface = new T.WebGLRenderTarget(360, 120)
      const sphere = new T.SphereGeometry(0.96, 64, 48)
      for (const [index, roughness] of [0.1, 0.45, 0.9].entries()) {
        const ball = new T.Mesh(sphere, new T.MeshStandardMaterial({ roughness, metalness: 1 }))
        ball.position.x = 2 * index - 2
        sample.add(ball)
      }
      const render = (environment, intensity) => {
        gl.setRenderTarget(surface)
        sample.environment = environment
        sample.environmentIntensity = intensity
        gl.render(sample, camera)
        const buffer = new Uint8Array(4 * 360 * 120)
        gl.readRenderTargetPixels(surface, 0, 0, 360, 120, buffer)
        return buffer
      }
      const before = render(pmrem.texture, 0.8)
      const after = render(map, 0.8 * range)
      let peak = 0, difference = 0, brightness = 0
      for (let i = 0; i < before.length; i++) {
        if (i % 4 === 3) continue
        const delta = Math.abs(before[i] - after[i])
        brightness += before[i]
        peak = Math.max(peak, delta)
        difference += delta
      }
      const pixels = before.length / 4
      return { pixels, peak, meanDifference: difference / (3 * pixels), meanLevel: brightness / (3 * pixels) }
    }
    const pixels = new Uint16Array(width * height * 4)
    gl.readRenderTargetPixels(pmrem, 0, 0, width, height, pixels)
    // Encode one normalized sRGB atlas. Linear sampling and environmentIntensity
    // restore its original radiance, including the lights brighter than white.
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    const image = ctx.createImageData(width, height)
    let max = 0
    let error = 0
    for (let i = 0; i < pixels.length; i++) {
      if (i % 4 === 3) {
        image.data[i] = 255
        continue
      }
      const value = T.DataUtils.fromHalfFloat(pixels[i])
      max = Math.max(max, value)
      const x = value / range
      image.data[i] = 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
      const srgb = image.data[i] / 255
      const decoded = range * (srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4)
      error = Math.max(error, Math.abs(value - decoded))
    }
    ctx.putImageData(image, 0, 0)
    return { width, height, max, error, atlas: canvas.toDataURL().split(',')[1] }
  }, { ...setup, stored })
  const { atlas, ...stats } = result
  console.log(stats)
  if (mode === '--check') {
    assert(stats.meanLevel > 10 && stats.meanDifference < 1 && stats.peak < 8, 'Check the baked lamp reflections')
  } else {
    assert.equal(stats.width, 3 * setup.resolution)
    assert.equal(stats.height, 4 * setup.resolution)
    assert(stats.max > 3 && stats.max <= setup.range && stats.error < 0.025)
    await writeFile(output, Buffer.from(atlas, 'base64'))
  }
} finally {
  await browser.close()
}
