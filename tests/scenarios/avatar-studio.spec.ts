import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { bodyOnScreen, watchStage } from '../support/stage'
import { DIRECTED_SCRIPT_INIT } from './_scenario'

test('Settings keeps a saved design but lets the visitor cancel the switch', async ({ page }) => {
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.goto('/?env=none')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const selected = () => page.evaluate(() => localStorage.getItem('ci_avatar_selected_model'))
  await click('Continue')
  const initial = await selected()
  await click('Settings')
  await click('Create avatar')
  const name = page.getByLabel('Avatar name', { exact: true })
  await name.fill(' ')
  await click('Save & use')
  await expect(name).toBeFocused()
  await name.fill('Nova')
  await click('Save & use')
  await expect(settings.getByRole('radio', { name: /Nova/ })).toBeChecked()
  await click('Cancel')
  await expect(settings).toBeHidden()
  expect(await selected()).toBe(initial)
  await click('Settings')
  await settings.getByRole('radio', { name: /Nova/ }).check()
  await click('Save')
  await expect(settings).toBeHidden()
  expect(await selected()).toMatch(/^studio:/)
})

test('design, audition, wear and reopen a personal avatar on the live stage', async ({ page }) => {
  test.setTimeout(240_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await watchStage(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  const choose = (name: string) => studio.getByRole('button', { name, exact: true }).click()
  const ready = async () => {
    await expect(studio.locator('canvas')).toBeVisible()
    await expect(studio.getByRole('status')).toHaveCount(0)
    await expect(studio.getByRole('alert')).toHaveCount(0)
  }
  // Check the mesh in the actual scene. A saved card alone would also pass if a stock avatar stood in.
  const shirt = () =>
    page.evaluate(() => {
      let color: string | undefined
      window.avatar()?.traverseVisible((part) => {
        if (part.name.includes('Outfit_Top') && 'material' in part) {
          color = (part.material as { color: { getHexString(): string } }).color.getHexString()
        }
      })
      return color
    })
  await page.goto('/?env=none&gallery=people')
  await button('Continue').click()
  await expect.poll(() => bodyOnScreen(page)).toBeDefined()
  const original = await bodyOnScreen(page)
  await button('Create avatar').click()
  await page.getByRole('button', { name: 'Use library characters or photos' }).click()
  await ready()
  await studio.getByLabel('Avatar name').fill('Linden')
  await choose('Toby')
  await ready()
  await choose('Face')
  await studio.getByLabel('Glasses').check()
  await ready()
  // A solid swatch makes sampling deterministic. Use a local Blob, never a personal photo.
  const swatch = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#794532'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL().split(',')[1]
  })
  await studio.getByLabel('Reference photo').setInputFiles({
    name: 'private-reference.png',
    mimeType: 'image/png',
    buffer: Buffer.from(swatch, 'base64'),
  })
  await expect(studio.getByAltText('Your local reference')).toHaveJSProperty('complete', true)
  await choose('Sample photo color')
  await expect(button('Skin tone 6')).toHaveAttribute('aria-pressed', 'true')
  await choose('Hair')
  await choose('Curls')
  await ready()
  await choose('Outfit')
  await choose('Top · Plum')
  await choose('Turn left')
  await choose('Motion')
  await choose('George · GB')
  const sample = page.waitForResponse(
    (response) => response.url().includes('/assets/voices/john/') && response.ok(),
  )
  await choose('Play voice sample')
  await sample
  await expect(button('Play voice sample')).toBeVisible()
  await choose('Smile')
  const sequence = studio.getByLabel('Move sequence')
  await sequence.fill('Wave then jump to the moon')
  await expect(button('Play sequence')).toBeDisabled()
  await sequence.fill('Wave then clap')
  await choose('Play sequence')
  await expect(studio.getByRole('button', { name: 'Wave', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(studio.getByRole('button', { name: 'Clap', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await choose('Stop sequence')
  await ready()
  await choose('Touch pads')
  await ready()
  await choose('Pause motion')
  await ready()
  expect(await bodyOnScreen(page)).toBe(original)
  const file = page.waitForEvent('download')
  await choose('Download design')
  const data = await readFile(await (await file).path())
  expect(JSON.parse(data.toString())).toMatchObject({
    name: 'Linden',
    voice: 'George',
    face: 'Toby',
    glasses: true,
    hair: 'Noor',
    top: '#975489',
    skin: 5,
  })
  expect(data.toString()).not.toMatch(/private-reference|blob:|data:image/)
  const model = page.waitForEvent('download', { timeout: 60_000 })
  await choose('Download 3D model')
  const glb = await readFile(await (await model).path())
  expect(glb.toString('utf8', 0, 4)).toBe('glTF')
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  expect(json.asset.copyright).toContain('Ready Player Me')
  expect(json.asset.copyright).toContain('CC BY-NC 4.0')
  expect(json.skins[0].joints.length).toBeGreaterThanOrEqual(52)
  const head = json.nodes.find((part: { name: string }) => part.name === 'Wolf3D_Head')
  expect(json.meshes[head.mesh].extras.targetNames).toEqual(
    expect.arrayContaining(['eyeBlinkLeft', 'viseme_PP']),
  )
  expect(json.animations).toBeUndefined()
  expect(json.extensions.VRMC_springBone.specVersion).toBe('1.0')
  expect(json.scenes[0].extras.companionClothSolver.version).toBe(1)
  expect(
    json.images.every((image: { bufferView: number }) => Number.isInteger(image.bufferView)),
  ).toBe(true)
  await choose('Save & use')
  await expect(studio).toBeHidden()
  expect(await page.evaluate(() => localStorage.getItem('ci_avatar_studio_v1'))).not.toMatch(
    /private-reference|blob:|data:image\/png/,
  )
  await expect.poll(shirt).toBe('975489')
  await page.setViewportSize({ width: 390, height: 844 })
  // Explicit scene links load the scene's cast. Return to the main app to
  // check the saved personal selection, as in galleryCast.dom.test.ts.
  await page.goto('/?gallery=people')
  await button('Continue').click()
  await expect.poll(shirt).toBe('975489')
  await expect(page.getByRole('radio', { name: /Linden/ })).toBeChecked()
  await button('Edit avatar').click()
  await ready()
  await choose('Outfit')
  await choose('Top · Moss')
  await choose('Save changes')
  await expect.poll(shirt).toBe('596c4a')
  await button('Create avatar').click()
  const input = studio.getByLabel('Design file')
  await input.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await expect(studio.getByRole('alert')).toContainText('design file')
  await input.setInputFiles({
    name: 'import.json',
    mimeType: 'application/json',
    buffer: data,
  })
  await expect(studio.getByLabel('Avatar name')).toHaveValue('Linden')
  await ready()
  await choose('Close studio')
  await button('Edit avatar').click()
  await choose('Delete avatar')
  await choose('Delete')
  await expect(page.getByRole('radiogroup', { name: 'My avatars' })).toHaveCount(0)
  await expect.poll(() => bodyOnScreen(page)).toBeDefined()
  // Reopen the export through the ordinary GLB loader, including its embedded textures.
  await page.route('**/assets/studio-test.glb', (route) =>
    route.fulfill({ body: glb, contentType: 'model/gltf-binary' }),
  )
  await page.evaluate(() =>
    localStorage.setItem('ci_avatar_selected_model', '/assets/studio-test.glb'),
  )
  await page.reload()
  await button('Continue').click()
  await expect.poll(shirt).toBe('975489')
  expect(errors).toEqual([])
})

test('a local portrait becomes a speaking rig with moving fabric and a text-generated GLB', async ({
  page,
}) => {
  test.setTimeout(360000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await watchStage(page)
  await page.goto('/?env=none&gallery=people')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Continue').click()
  await button('Create avatar').click()
  await page.getByRole('button', { name: 'Use library characters or photos' }).click()
  await page.getByRole('button', { name: 'Face view', exact: true }).click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  const ready = async () => {
    await expect(studio.locator('.studio-status')).toHaveCount(0)
  }
  const pick = studio.getByLabel('Avatar photo', { exact: true })
  await ready()
  await button('Pause motion').click()
  // Use our rendered, synthetic portrait so the test never needs a real person's photo.
  const photo = await studio.locator('canvas').screenshot()
  await button('Body view').click()
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  const body = await studio.locator('canvas').screenshot()
  const files: string[] = []
  const origin = new URL(page.url()).origin
  const violations: string[] = []
  const prompt = 'walk forward then raise both hands above the head'
  await page.context().route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname.includes('studio-v1/')) files.push(url.pathname.split('/').pop()!)
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
    if (
      url.origin !== origin ||
      req.method() !== 'GET' ||
      req.postData() ||
      decodeURIComponent(url.search).includes(prompt)
    ) {
      violations.push(req.method() + ' ' + url.origin + url.pathname)
      return route.abort()
    }
    return route.continue()
  })
  await pick.setInputFiles({
    name: 'broken.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('invalid'),
  })
  await expect(studio.getByRole('alert')).toContainText('open this photo')
  await pick.setInputFiles([
    { name: 'private-image.png', mimeType: 'image/png', buffer: photo },
    { name: 'full-body.png', mimeType: 'image/png', buffer: body },
  ])
  await expect(studio.getByText(/Photo fitted/)).toBeVisible()
  await ready()
  await expect(studio.getByText(/Body fitted from/)).toBeVisible()
  await button('Undo').click()
  await expect(studio.getByText(/Photo fitted/)).toBeHidden()
  await button('Redo').click()
  await expect(studio.getByText(/Photo fitted/)).toBeVisible()
  await ready()
  await button('Face').click()
  await button('Eye color · Blue').click()
  await expect(studio.getByLabel('Custom eye color')).toHaveValue('#5483ac')
  await button('Outfit').click()
  await button('Silk').click()
  await studio.getByLabel('Draped cape').check()
  await studio.getByLabel('Breeze').press('End')
  await ready()
  await button('Off').click()
  await expect(button('Download cloth test GLB')).toBeHidden()
  await button('Silk').click()
  const htmlFile = page.waitForEvent('download')
  await studio.getByRole('link', { name: 'Download offline player' }).click()
  const player = await htmlFile
  const clothFile = page.waitForEvent('download', { timeout: 60000 })
  await button('Download cloth test GLB').click()
  const clothPath = await (await clothFile).path()
  const cloth = await readFile(clothPath)
  const testClip = JSON.parse(cloth.toString('utf8', 20, 20 + cloth.readUInt32LE(12))).animations[0]
  expect(testClip.name).toBe('Cloth test')
  expect(
    testClip.channels.filter((c: { target: { path: string } }) => c.target.path === 'weights'),
  ).toHaveLength(3)
  await button('Motion').click()
  const movement = studio.getByLabel('Describe a movement')
  await movement.fill('Walk 2 meters for 2.5s then turn left 90 degrees for 1.5s')
  await expect(studio.getByLabel('Duration in seconds')).toBeDisabled()
  await expect(studio.getByText(/2.5 s → 1.5 s/)).toBeVisible()
  await movement.fill('Walk a 90 degree arc left with a 2 m radius in 8 steps for 4s')
  await expect(studio.getByText(/90° left arc · 2 m radius · 3.142 m travel/)).toBeVisible()
  await movement.fill(
    'Jump forward 80 cm and 25 cm high twice for 3s then jump 60 cm to the right and 20 cm high while turning left 90 degrees for 2s then walk forward 1 m in 3 steps for 2s',
  )
  await expect(studio.getByText(/2 jumps · 80 cm forward each · 25 cm clearance/)).toBeVisible()
  await expect(studio.getByText(/1 jump · 60 cm right · 20 cm clearance · 90° left/)).toBeVisible()
  await movement.fill(prompt)
  await studio.getByLabel('Duration in seconds').selectOption('1')
  await expect(button('Generate motion')).toBeDisabled()
  await studio.getByLabel('Duration in seconds').selectOption('3')
  await expect(studio.getByLabel('Compare three takes')).toBeChecked()
  await button('Generate motion').click()
  await expect(button('Download animated GLB')).toBeVisible({ timeout: 60000 })
  await ready()
  await expect(studio.getByText(/2 actions/)).toBeVisible()
  const download = page.waitForEvent('download', { timeout: 60000 })
  await button('Download animated GLB').click()
  const glbPath = await (await download).path()
  const glb = await readFile(glbPath)
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  expect(json.skins[0].joints.length).toBeGreaterThanOrEqual(52)
  const head = json.nodes.find((p: { name: string }) => p.name === 'Wolf3D_Head')
  expect(json.meshes[head.mesh].extras.targetNames).toContain('viseme_PP')
  expect(json.nodes.some((p: { name: string }) => p.name === 'Studio_Cape')).toBe(true)
  const take = json.animations[0]
  // The full and compact recordings add folds to the facial channels.
  // In a spring-driven export the viewer owns the garment motion.
  const facialNodes = ['EyeLeft', 'EyeRight', 'Wolf3D_Head', 'Wolf3D_Teeth']
  const clothNodes = ['Studio_Cape', 'Wolf3D_Outfit_Bottom', 'Wolf3D_Outfit_Top']
  type Channel = { target: { path: string; node: number }; sampler: number }
  const weights = (channel: Channel) => channel.target.path === 'weights'
  const nodeName = (channel: Channel) => json.nodes[channel.target.node].name
  const animated: Channel[] = take.channels.filter(weights)
  expect(animated.map(nodeName).sort()).toEqual([...facialNodes, ...clothNodes].sort())
  for (const channel of animated) {
    const sampler = take.samplers[channel.sampler]
    const mesh = json.meshes[json.nodes[channel.target.node].mesh]
    if (clothNodes.includes(nodeName(channel))) {
      expect(mesh.primitives[0].targets[1]).toMatchObject({
        POSITION: expect.any(Number),
        NORMAL: expect.any(Number),
      })
    } else {
      expect(mesh.extras.targetNames).toHaveLength(mesh.weights.length)
    }
    expect(json.accessors[sampler.output].count).toBe(
      mesh.weights.length * json.accessors[sampler.input].count,
    )
  }
  expect(
    json.nodes.every(
      (node: { skin?: number }, i: number) =>
        node.skin === undefined || json.scenes[0].nodes.includes(i),
    ),
  ).toBe(true)
  expect(take.channels.length).toBeGreaterThan(15)
  // Sixty pose samples plus the end of the last 50 ms hold on the root.
  const hipTravel = take.channels.find(
    (ch: { target: { path: string; node: number } }) =>
      ch.target.path === 'translation' && json.nodes[ch.target.node].name === 'Hips',
  )
  const rotation = take.channels.find(
    (ch: { target: { path: string } }) => ch.target.path === 'rotation',
  )
  expect(json.accessors[take.samplers[rotation.sampler].input].count).toBe(60)
  expect(json.accessors[take.samplers[hipTravel.sampler].input]).toMatchObject({
    count: 61,
    min: [0],
    max: [3],
  })
  expect(JSON.stringify(json)).not.toContain(prompt)
  expect(json.scenes[0].extras.companionCloth).toMatchObject({
    version: 1,
    fabric: 'Silk',
    breeze: 100,
  })
  const compactDownload = page.waitForEvent('download', { timeout: 60000 })
  await button('Download compact GLB').click()
  const compact = await readFile(await (await compactDownload).path())
  const reduced = JSON.parse(compact.toString('utf8', 20, 20 + compact.readUInt32LE(12)))
  expect(compact.length).toBeLessThan(glb.length)
  expect(reduced.scenes[0].extras.companionClothSolver.panels).toHaveLength(3)
  const names = reduced.animations[0].channels
    .filter(weights)
    .map((c: Channel) => reduced.nodes[c.target.node].name)
  expect(names.sort()).toEqual([...facialNodes, ...clothNodes].sort())
  for (const name of clothNodes) {
    const node = reduced.nodes.find((n: { name: string }) => n.name === name)
    expect(reduced.meshes[node.mesh].primitives[0].targets).toHaveLength(8)
  }
  const standaloneDownload = page.waitForEvent('download', { timeout: 60000 })
  await button('Download live HTML').click()
  const standalone = await standaloneDownload
  expect(standalone.suggestedFilename()).toMatch(/-live\.html$/)
  // Reopen a portable file in Studio itself and replace the animation.
  const liveDownload = page.waitForEvent('download', { timeout: 60000 })
  await button('Download live GLB').click()
  const livePath = await (await liveDownload).path()
  const portable = await readFile(livePath)
  const meta = JSON.parse(portable.toString('utf8', 20, 20 + portable.readUInt32LE(12)))
  expect(meta.extensions.VRMC_springBone.springs.length).toBeGreaterThan(5)
  expect(
    meta.extensions.VRMC_springBone.colliders.some(
      (c: { shape: { capsule?: unknown } }) => c.shape.capsule,
    ),
  ).toBe(true)
  const gaps = meta.scenes[0].extras.companionClothSolver.panels.map(
    (p: { selfCollisionDistance: number }) => p.selfCollisionDistance,
  )
  expect(gaps.sort()).toEqual([0.004, 0.004, 0.008])
  expect(meta.scenes[0].extras.companionClothSolver.version).toBe(1)
  expect(
    meta.animations[0].channels
      .filter(weights)
      .map((c: Channel) => meta.nodes[c.target.node].name)
      .sort(),
  ).toEqual(facialNodes)
  await button('Profile').click()
  await studio.getByLabel('Avatar GLB').setInputFiles(livePath)
  await expect(button('Play embedded motion')).toHaveAttribute('aria-pressed', 'true')
  await ready()
  await studio.getByLabel('Animation GLB').setInputFiles(clothPath)
  await expect(studio.getByText(/Animation ·/)).toBeVisible()
  await ready()
  const newRecording = page.waitForEvent('download', { timeout: 90000 })
  await button('Record animation and cloth to GLB').click()
  const fresh = await readFile(await (await newRecording).path())
  const recorded = JSON.parse(fresh.toString('utf8', 20, 20 + fresh.readUInt32LE(12)))
  expect(recorded.animations).toHaveLength(1)
  expect(recorded.animations[0].name).toEqual(testClip.name)
  expect(
    recorded.animations[0].channels.filter(
      (c: { target: { path: string } }) => c.target.path === 'weights',
    ),
  ).toHaveLength(3)
  expect(recorded.extensionsUsed ?? []).not.toContain('VRMC_springBone')
  await button('Play last take').click()
  await ready()
  await button('Back to design').click()
  await ready()
  // The downloaded player runs from disk with the network disconnected.
  const offline = await page.context().browser()!.newContext({ offline: true })
  try {
    const viewer = await offline.newPage()
    viewer.on('pageerror', (err) => errors.push(err.message))
    viewer.on('request', (req) => {
      if (/^https?:/.test(req.url())) violations.push('player ' + req.url())
    })
    // One file, launched without loading any external player or GLB.
    const single = (await standalone.path()) + '.html'
    await standalone.saveAs(single)
    await viewer.goto(pathToFileURL(single).href)
    await expect(viewer.getByLabel('Motion')).toBeEnabled()
    await expect(viewer.locator('#motion option:checked')).toHaveText('Generated motion')
    await expect(viewer.getByLabel('Fabric', { exact: true })).toHaveValue('Silk')
    await viewer.getByLabel('Motion').selectOption({ label: 'Turn right' })
    await viewer.getByLabel('Breeze').fill('65')
    await expect(viewer.locator('#level')).toHaveText('65%')
    await expect(viewer.locator('#status')).toBeEmpty()
    const local = (await player.path()) + '.html'
    await player.saveAs(local)
    await viewer.goto(pathToFileURL(local).href)
    await viewer.getByLabel('Avatar GLB').setInputFiles(glbPath)
    await expect(
      viewer.getByRole('status').filter({ hasText: 'Playing Generated motion' }),
    ).toBeVisible()
    await expect(viewer.getByLabel('Fabric')).toHaveValue('Silk')
    await expect(viewer.getByLabel('Breeze')).toHaveValue('100')
    await viewer.getByLabel('Animation GLB').setInputFiles(clothPath)
    await expect(viewer.getByText('Playing Imported · Cloth test', { exact: true })).toBeVisible()
    await viewer.getByLabel('Fabric').selectOption('Denim')
    await expect(viewer.getByText('Live · Denim')).toBeVisible()
    const recording = viewer.waitForEvent('download', { timeout: 90000 })
    await viewer.getByRole('button', { name: 'Download animated GLB' }).click()
    const saved = await readFile(await (await recording).path())
    const meta = JSON.parse(saved.toString('utf8', 20, 20 + saved.readUInt32LE(12)))
    expect(meta.scenes[0].extras.companionCloth.fabric).toBe('Denim')
    expect(meta.animations[0].name).toBe('Cloth test')
    expect(
      meta.animations[0].channels.filter(
        (c: { target: { path: string } }) => c.target.path === 'weights',
      ),
    ).toHaveLength(3)
    expect(meta.asset.copyright).toContain('Ready Player Me')
    await viewer.getByRole('button', { name: 'Pause' }).click()
    await expect(viewer.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await viewer.getByLabel('Animation GLB').setInputFiles({
      name: 'bad.glb',
      mimeType: 'model/gltf-binary',
      buffer: Buffer.alloc(128),
    })
    await expect(viewer.getByText('Choose a binary glTF 2.0 file.')).toBeVisible()
  } finally {
    await offline.close()
  }
  expect(files).toEqual(
    expect.arrayContaining([
      'face_landmarker.task',
      'pose_landmarker_lite.task',
      'hair_segmenter.tflite',
      'standalone-cloth.txt',
      'motion-0.bin',
      'motion-1.bin',
    ]),
  )
  const downloadDesign = page.waitForEvent('download')
  await button('Download design').click()
  const file = await readFile(await (await downloadDesign).path())
  const design = JSON.parse(file.toString())
  expect(design.fit.offsets).toHaveLength(468 * 3)
  expect(design.fit.pixels.length).toBeGreaterThan(72000)
  expect(design.fit.body.fronts).toBe(1)
  expect(design.fit.body.shirt.length).toBe(128 * 160 * 4)
  expect(file.length).toBeLessThan(2 * 1024 * 1024)
  expect(design).toMatchObject({
    fabric: 'Silk',
    cape: true,
    breeze: 100,
    iris: '#5483ac',
    tone: expect.stringMatching(/^#[a-f0-9]{6}$/),
  })
  expect(file.toString()).not.toMatch(/private-image|blob:|data:image/)
  expect(file.toString()).not.toContain(prompt)
  expect(file.toString()).not.toContain(photo.toString('base64').slice(0, 120))
  await button('Reset design').click()
  await studio.getByLabel('Design file').setInputFiles({
    name: 'local.json',
    mimeType: 'application/json',
    buffer: file,
  })
  await expect(studio.getByText(/Photo fitted/)).toBeVisible()
  await ready()
  expect(violations).toEqual([])
  await button('Save & use').click()
  const hem = () =>
    page.evaluate(() => {
      const cape = window.avatar()?.getObjectByName('Studio_Cape')
      if (!cape || !('geometry' in cape)) return
      const { position } = (cape.geometry as { attributes: { position: { array: Float32Array } } })
        .attributes
      return position.array.at(-3)
    })
  await expect.poll(hem).toBeDefined()
  const first = await hem()
  await expect.poll(hem).not.toBeCloseTo(first!, 4)
  expect(errors).toEqual([])
})

test('an imported Studio GLB runs live cloth on the main avatar in this tab only', async ({
  page,
}) => {
  test.setTimeout(150000)
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await watchStage(page)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const saved = () => page.evaluate(() => localStorage.getItem('ci_avatar_selected_model'))
  await page.goto('/?env=none&gallery=people')
  await click('Continue')
  const previous = await saved()
  await click('Create avatar')
  await page.getByRole('button', { name: 'Use library characters or photos' }).click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  await click('Outfit')
  await studio.getByLabel('Draped cape').check()
  await studio.getByLabel('Breeze').press('End')
  const file = page.waitForEvent('download', { timeout: 60000 })
  await click('Download 3D model')
  const path = await (await file).path()
  await click('Profile')
  const input = studio.getByLabel('Avatar GLB')
  await input.setInputFiles({
    name: 'broken.glb',
    mimeType: 'model/gltf-binary',
    buffer: Buffer.alloc(36),
  })
  await expect(studio.getByRole('alert')).toContainText('binary glTF')
  await input.setInputFiles(path)
  await expect(
    studio.getByText(/Cloth follows each move with self-collision within each garment/),
  ).toBeVisible()
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Use in this tab')
  await expect(studio).toBeHidden()
  const tip = () =>
    page.evaluate(() => {
      const cape = window.avatar()?.getObjectByName('Studio_Cape')
      if (!cape || !('geometry' in cape)) return
      const { position } = (cape.geometry as { attributes: { position: { array: Float32Array } } })
        .attributes
      return position.array.at(-3)
    })
  await expect.poll(tip).toBeDefined()
  const before = await tip()
  await expect.poll(tip).not.toBeCloseTo(before!, 4)
  expect(await saved()).toBe(previous)
})

test('four local body angles stay editable and carry their own masked clothing detail', async ({
  page,
}) => {
  test.setTimeout(150000)
  // Freeze the same idle pose on the very first frame, independent of GPU speed.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.goto('/?env=none&gallery=people')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Continue')
  await click('Create avatar')
  await page.getByRole('button', { name: 'Use library characters or photos' }).click()
  await page.getByRole('button', { name: 'Face view', exact: true }).click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await expect(studio.getByRole('button', { name: 'Play motion', exact: true })).toBeVisible()
  const capture = async (name: string) => {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    return {
      name: name + '.png',
      mimeType: 'image/png',
      buffer: await studio.locator('canvas').screenshot(),
    }
  }
  const portrait = await capture('portrait')
  await click('Body view')
  const views = [portrait, await capture('front')]
  for (const view of ['left', 'back', 'right']) {
    await click('Turn right')
    await click('Turn right')
    views.push(await capture(view))
  }
  await studio.getByLabel('Avatar photo', { exact: true }).setInputFiles(views)
  await expect(studio.getByText(/All four directions captured/)).toBeVisible({
    timeout: 35000,
  })
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await click('Download design')
  const file = await readFile(await (await download).path())
  const body = JSON.parse(file.toString()).fit.body
  expect(Object.keys(body.fabricMaps).sort()).toEqual(['back', 'front', 'left', 'right'])
  for (const data of Object.values(body.fabricMaps) as string[])
    expect(data.length).toBe(192 * 416 * 4)
  expect(body.fabricMaps.front === body.fabricMaps.back).toBe(false)
  expect(body.silhouette.depths.some((n: number) => n > 0)).toBe(true)
  await click('Reset design')
  await studio.getByLabel('Design file').setInputFiles({
    name: 'angles.json',
    mimeType: 'application/json',
    buffer: file,
  })
  await click('Inspect back fit')
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Outfit')
  await click('Remove clothing detail')
  await expect(studio.getByRole('button', { name: 'Remove clothing detail' })).toHaveCount(0)
  await expect(studio.getByRole('alert')).toHaveCount(0)
})

test('360° body scan constructs a fresh skinned GLB locally from numbered views', async ({
  page,
}) => {
  test.setTimeout(180000)
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.goto('/?env=none&gallery=people')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Continue')
  await click('Create avatar')
  await page.getByRole('button', { name: 'Use library characters or photos' }).click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Toby')
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Pause motion')
  await click('Face view')
  const portrait = await studio.locator('canvas').screenshot()
  await click('Body view')
  const files = []
  for (let i = 0; i < 8; i++) {
    if (i > 0) await click('Turn right')
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    files.push({
      name: 'view-' + (i + 8) + '.png',
      mimeType: 'image/png',
      buffer: await studio.locator('canvas').screenshot(),
    })
  }
  const violations: string[] = []
  await page.route('**/*', (route) => {
    const req = route.request()
    if (
      req.url().startsWith('http') &&
      (new URL(req.url()).origin !== new URL(page.url()).origin || req.method() !== 'GET')
    ) {
      violations.push(req.url())
      return route.abort()
    }
    return route.continue()
  })
  const ref = studio.getByLabel('Face close-up photo')
  await expect(ref).toHaveAttribute('multiple', '')
  await ref.setInputFiles(
    Array.from({ length: 4 }, (_, i) => ({
      name: 'face-' + i + '.png',
      mimeType: 'image/png',
      buffer: portrait,
    })),
  )
  await expect(studio.getByRole('alert')).toContainText('1–3 face close-ups')
  await ref.setInputFiles({
    name: 'extra-face.png',
    mimeType: 'image/png',
    buffer: portrait,
  })
  await click('Remove close-up')
  await expect(studio.getByRole('button', { name: 'Add face close-up' })).toBeVisible()
  await ref.setInputFiles({
    name: 'extra-face.png',
    mimeType: 'image/png',
    buffer: portrait,
  })
  const pick = studio.getByLabel('360° photos or video')
  await pick.setInputFiles(files.slice(0, 3))
  await expect(studio.getByRole('alert')).toContainText('8–24')
  await pick.setInputFiles(files.reverse())
  const scan = studio.getByRole('button', { name: 'Download scan GLB' })
  await expect(scan.or(studio.getByRole('alert'))).toBeVisible({
    timeout: 95000,
  })
  await expect(studio.getByRole('alert')).toHaveCount(0, { timeout: 1000 })
  await expect(studio.getByText('360° scan · 8 views')).toBeVisible()
  const detail = studio.getByRole('checkbox', {
    name: 'Mesh-bound Gaussian detail',
  })
  await expect(detail).toBeChecked()
  await detail.uncheck()
  await expect(detail).not.toBeChecked()
  await detail.check()
  const coverage = studio.getByRole('checkbox', {
    name: 'Show photo coverage',
  })
  await coverage.check()
  await expect(detail).toBeDisabled()
  await coverage.uncheck()
  await expect(detail).toBeChecked()
  for (const name of ['Left hand view', 'Right hand view']) {
    await click(name)
    await expect(studio.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
  }
  await studio.getByText('Review capture angles').click()
  const picker = studio.getByLabel('Capture angle')
  await expect(picker.locator('option')).toHaveCount(8)
  await picker.selectOption('2')
  await expect(picker).toHaveValue('2')
  await studio.getByText('Review capture angles').click()
  await expect(picker).toBeHidden()
  await studio.getByText('Review capture angles').click()
  await expect(picker).toBeVisible()
  await expect(picker).toHaveValue('2')
  await click('Inspect weakest view')
  await expect(studio.getByText(/Silhouette overlap/)).toBeVisible()
  for (const [name, file] of [
    ['Portable cloth module', 'CompanionClothPortable.mjs'],
    ['PlayCanvas cloth module', 'CompanionClothPlayCanvas.mjs'],
    ['Babylon.js cloth module', 'CompanionClothBabylon.mjs'],
    ['Three.js loader plugin', 'CompanionCloth.mjs'],
  ]) {
    const link = studio.getByRole('link', { name })
    await expect(link).toHaveAttribute('href', '/assets/studio-v1/' + file)
    await expect(link).toHaveAttribute('download', '')
  }
  await expect(studio.getByRole('link', { name: 'Godot cloth component' })).toHaveAttribute(
    'href',
    '/assets/studio-v1/CompanionCloth.gd',
  )
  await expect(studio.getByRole('link', { name: 'Unity cloth importer' })).toHaveAttribute(
    'href',
    '/assets/studio-v1/CompanionClothImporter.cs',
  )
  await expect(studio.getByRole('link', { name: 'Blender cloth add-on' })).toHaveAttribute(
    'href',
    '/assets/studio-v1/companion_cloth.py',
  )
  const download = page.waitForEvent('download')
  await scan.click()
  const file = await readFile(await (await download).path())
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
  const extras = json.scenes[0].extras
  expect(extras.companionScan.views).toBe(8)
  expect(extras.companionSplats).toMatchObject({
    version: 1,
    attribute: '_SPLAT',
    binding: 'triangle-centroid',
  })
  expect(extras.companionHair.guides).toBeGreaterThan(0)
  expect(json.nodes.filter((n: { name?: string }) => n.name?.startsWith('HairGuide_')).length).toBe(
    extras.companionHair.guides * 3,
  )
  const head = json.nodes.find((n: { name?: string }) => n.name === 'Wolf3D_Head')
  const names = json.meshes[head.mesh].extras.targetNames
  expect(names).toHaveLength(66)
  expect(names).toEqual(
    expect.arrayContaining(['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen', 'mouthClose', 'viseme_PP']),
  )
  for (const side of ['Left', 'Right']) {
    const eye = json.nodes.find((n: { name?: string }) => n.name === 'Wolf3D_Eye' + side)
    expect(json.meshes[eye.mesh].extras.targetNames).toContain('eyeLookIn' + side)
  }
  expect(
    json.extensions.VRMC_springBone.colliderGroups.some((g: { name: string }) =>
      g.name.startsWith('Cloth '),
    ),
  ).toBe(true)
  expect(
    extras.companionClothSolver.panels.every(
      (p: { selfCollisionDistance: number }) => p.selfCollisionDistance > 0,
    ),
  ).toBe(true)
  expect(extras.companionScan.closeup).toBe(true)
  expect(extras.companionScan.closeups).toBe(1)
  expect(extras.companionScan.viewChecks).toHaveLength(8)
  expect(
    extras.companionScan.viewChecks.every(
      (c: { overlap: number }) => c.overlap > 0 && c.overlap <= 1,
    ),
  ).toBe(true)
  expect(extras.companionScan.faceViews).toBeGreaterThan(1)
  expect(file.includes('extra-face.png')).toBe(false)
  expect([0, 1, 2]).toContain(extras.companionScan.hands)
  expect(extras.companionScan.locks).toBeGreaterThan(0)
  expect(extras.companionScan.strands).toBe(extras.companionScan.locks)
  const strands = json.nodes.find((node: { name?: string }) => node.name === 'Studio_Strands')
  expect(strands.skin).toBeDefined()
  const fibers = json.meshes[strands.mesh].primitives[0]
  expect(json.accessors[fibers.attributes.POSITION].count).toBeGreaterThan(
    extras.companionScan.strands * 3,
  )
  expect(fibers.attributes.WEIGHTS_0).toBeDefined()
  expect(json.asset.copyright).toBeUndefined()
  const body = json.nodes.find((node: { name?: string }) => node.name === 'Wolf3D_Body')
  const surface = json.meshes[body.mesh].primitives[0]
  const finish = json.materials[surface.material]
  expect(surface.attributes.TANGENT).toBeDefined()
  expect(json.accessors[surface.attributes._SPLAT]).toMatchObject({
    type: 'VEC4',
    count: json.accessors[surface.attributes.POSITION].count,
  })
  const maps = [
    finish.normalTexture,
    finish.pbrMetallicRoughness.metallicRoughnessTexture,
    finish.pbrMetallicRoughness.baseColorTexture,
    json.materials[fibers.material].pbrMetallicRoughness.baseColorTexture,
  ]
  expect(new Set(maps.map((map) => json.textures[map.index].source)).size).toBe(4)
  const mouth = json.nodes.find((n: { name?: string }) => n.name === 'Wolf3D_Teeth')
  const interior = json.materials[json.meshes[mouth.mesh].primitives[0].material]
  expect(interior.pbrMetallicRoughness.baseColorTexture).toBeDefined()
  expect(json.images).toHaveLength(5)
  expect(
    json.images.every(
      (image: { bufferView?: number; uri?: string }) =>
        image.bufferView !== undefined && !image.uri,
    ),
  ).toBe(true)
  expect(json.skins[0].joints.length).toBeGreaterThan(50)
  expect(extras.companionClothSolver.panels).toHaveLength(2)
  expect(json.extensions.VRMC_springBone.springs.length).toBeGreaterThan(0)
  expect(file.includes('view-8.png')).toBe(false)
  await studio.getByText('Facial animation', { exact: true }).click()
  await click('Try face sample')
  await expect(studio.getByText(/Face · 4.00 s/)).toBeVisible()
  const faceDownload = page.waitForEvent('download')
  await click('Download facial animation GLB')
  const take = await readFile(await (await faceDownload).path())
  const animated = JSON.parse(take.toString('utf8', 20, 20 + take.readUInt32LE(12)))
  const moving = animated.animations[0].channels.map(
    ({ target }: { target: { node: number; path: string } }) => {
      expect(target.path).toBe('weights')
      return animated.nodes[target.node].name
    },
  )
  expect(moving.sort()).toEqual([
    'Wolf3D_EyeLeft',
    'Wolf3D_EyeRight',
    'Wolf3D_Head',
    'Wolf3D_Teeth',
  ])
  const hair = animated.extensions.VRMC_springBone.springs.filter((s: { name: string }) =>
    s.name.startsWith('HairGuide_'),
  )
  expect(hair).toHaveLength(extras.companionHair.guides)
  expect(animated.nodes[hair[0].center].name).toBe('Hips')
  const compactDownload = page.waitForEvent('download', { timeout: 90000 })
  await click('Download compact face and cloth GLB')
  const compact = await readFile(await (await compactDownload).path())
  const replay = JSON.parse(compact.toString('utf8', 20, 20 + compact.readUInt32LE(12)))
  expect(replay.scenes[0].extras.companionClothSolver.panels).toHaveLength(2)
  const replayWeights = replay.animations[0].channels
    .filter((c: { target: { path: string } }) => c.target.path === 'weights')
    .map((c: { target: { node: number } }) => replay.nodes[c.target.node].name)
  expect(replayWeights.sort()).toEqual(
    [...moving, 'Wolf3D_Outfit_Top', 'Wolf3D_Outfit_Bottom'].sort(),
  )
  expect(replay.extensionsUsed ?? []).not.toContain('VRMC_springBone')
  await click('Clear facial animation')
  expect(violations).toEqual([])
  await click('Back to design')
  await expect(pick).toBeAttached()
})

test('a local WebM yields a face and full-body fit without a separate photo', async ({ page }) => {
  test.setTimeout(150000)
  await page.addInitScript(DIRECTED_SCRIPT_INIT)
  await page.goto('/?env=none&gallery=people')
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Continue')
  await click('Create avatar')
  await page.getByRole('button', { name: 'Use library characters or photos' }).click()
  await page.getByRole('button', { name: 'Face view', exact: true }).click()
  const studio = page.getByRole('dialog', { name: 'Avatar studio' })
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Pause motion')
  const canvas = studio.locator('canvas')
  const portrait = (await canvas.screenshot()).toString('base64')
  await click('Body view')
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  const standing = (await canvas.screenshot()).toString('base64')
  // A browser recording of the synthetic rig supplies real encoded video.
  // No camera permission or identifiable fixture is needed.
  const buffer = await page.evaluate(
    async (frames) => {
      const images = await Promise.all(
        frames.map(async (data) => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          return image
        }),
      )
      const surface = document.createElement('canvas')
      surface.width = images[0].width
      surface.height = images[0].height
      const ctx = surface.getContext('2d')!
      // Synchronize each sample with a completed browser paint. A fixed timer
      // can expire before any frame reaches the recorder on software WebGL.
      const stream = surface.captureStream(0)
      const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => chunks.push(e.data)
      const finished = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
      })
      recorder.start()
      for (const image of images)
        for (let i = 0; i < 5; i++) {
          ctx.drawImage(image, 0, 0)
          track.requestFrame()
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
      recorder.stop()
      await finished
      stream.getTracks().forEach((track) => track.stop())
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
    },
    [portrait, standing],
  )
  const pick = studio.getByLabel('Avatar photo', { exact: true })
  // Catch a broken test recording before handing any bytes to Studio.
  expect(buffer.slice(0, 4)).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  expect(buffer.length).toBeGreaterThan(1024)
  const clip = {
    name: 'local.webm',
    mimeType: 'video/webm',
    buffer: Buffer.from(buffer),
  }
  await pick.setInputFiles([clip, clip])
  await expect(studio.getByRole('alert')).toContainText('at most one video')
  await pick.setInputFiles(clip)
  await expect(studio.getByText(/Body fitted from/).or(studio.getByRole('alert'))).toBeVisible({
    timeout: 60000,
  })
  await expect(studio.getByRole('alert')).toHaveCount(0, { timeout: 1000 })
  await expect(studio.getByText(/Body fitted from/)).toBeVisible({
    timeout: 60000,
  })
  await expect(studio.locator('.studio-status')).toHaveCount(0)
  await click('Outfit')
  await click('Remove shirt detail')
  await expect(studio.getByRole('button', { name: 'Remove shirt detail' })).toHaveCount(0)
  await expect(studio.getByRole('alert')).toHaveCount(0)
})
