import {
  AmbientLight,
  AnimationMixer,
  DirectionalLight,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
  type AnimationAction
} from 'three'
import { createFabric } from '../src/fabric'
import { reopenPhoto } from './reopen'
import { livePage } from './livePage'
import { fitVoice } from './voice'
import {
  captureHuman,
  exportHuman,
  recordedGlb,
  releaseHuman,
  dressHuman,
  humanOutfits,
  humanExpressions,
  poseHumanFace,
  type HumanOutfit
} from '../src/human'
import { installed, photos } from './photographs'

const copy = `<div class="capture-layout">
  <div class="capture-stage">
    <canvas tabindex="0" aria-label="Photo avatar. Drag or use the arrow keys to rotate." hidden></canvas>
    <div id="capture-placeholder">
      <svg viewBox="0 0 320 266" width="310" aria-hidden="true" fill="none">
        <ellipse cx="160" cy="218" rx="137" ry="31" stroke="#8db1a5" stroke-width="1.5" stroke-dasharray="5 5"/>
        <path d="M47 81V49h32m162 0h32v32m0 102v32h-32m-162 0H47v-32" stroke="#539583" stroke-width="4" stroke-linecap="round"/>
        <g stroke="#285c51" stroke-width="15" stroke-linecap="round" stroke-linejoin="round">
          <path d="M148 137l-6 87m30-87 6 87" stroke-width="22"/>
          <path d="M137 74l-38 70m84-70 38 70"/>
          <path d="M136 78q24-19 48 0l-4 62h-40z" fill="#285c51"/>
          <circle cx="160" cy="39" r="13" fill="#285c51"/>
        </g>
        <path d="M40 137Q160 201 280 137m-21 0h21l-11 18" stroke="#56b794" stroke-width="4" stroke-linecap="round"/>
      </svg>
      <strong>Start facing the camera</strong>
      <p>Stand with arms apart and both feet visible.</p>
    </div>
    <div id="capture-play" hidden>
      <button id="capture-turn" type="button">Rotate</button>
      <button id="capture-orbit" type="button" aria-pressed="false">Orbit</button>
      <button id="capture-zoom" type="button">Face view</button>
      <select aria-label="Photo avatar motion" id="capture-clip">
        <option>Rest</option>
      </select>
    </div>
  </div>
  <div class="capture-settings">
    <div class="dialog-heading"><h2 id="capture-title">Photo human</h2><button id="capture-close" aria-label="Close photo creator">✕</button></div>
    <section id="capture-source">
    <input type="file" accept=".glb" id="capture-project" hidden>
    <button id="capture-open">Open editable photo GLB</button>
    <p>Use a front photo, 4–24 numbered views or a 1–40 second video. Everything runs on this device.</p>
    <p>For a full turn, start at the front and move evenly in one direction. Keep the same pose and leave out the repeated front view.</p>
    <label class="capture-files">Choose photos or video<input type="file" id="capture-input" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"></label>
    <p id="capture-order"></p>
    <label>Background<select id="capture-mask"><option value="auto">Detect person locally</option><option value="plain">Transparent or plain backdrop</option></select></label>
    <label>After the front view<select id="capture-direction"><option value="left">Nose turns to screen left</option><option value="right">Nose turns to screen right</option></select></label>
    <div class="capture-pair">
      <label>Height (cm)<input id="capture-height" type="number" min="75" max="260" value="175"></label>
      <label>Camera (m)<input id="capture-distance" type="number" min="0.9" max="12" step="0.1" value="3.5"></label>
    </div>

    <fieldset id="capture-motion"><legend>Live motion after export</legend>
      <label><input type="checkbox" id="capture-shirt" checked>Shirt</label>
      <label><input type="checkbox" id="capture-hair">Rear hair</label>
      <p>Approximate surface movement in viewers with VRMC_springBone support. Use rear hair only for hair covering the back of the head.</p>
    </fieldset>
    <button id="capture-create" class="primary" disabled>Create photo avatar</button>
        </section>
    <p role="status" id="capture-status"></p>
    <section id="capture-style" hidden>
      <div class="capture-pair">
        <label>Expression<select id="capture-expression"><option value="">Follow motion</option></select></label>
        <label>Outfit<select id="capture-outfit"></select></label>
      </div>
      <div class="capture-pair" id="capture-colors" hidden>
        <label>Fabric<input id="capture-dye" type="color" value="#205767"></label>
        <label>Trim<input id="capture-accent" type="color" value="#edbf75"></label>
      </div>
      <div id="capture-sim" hidden>
        <label>Wind<input id="capture-wind" type="range" min="-16" max="20" value="4"></label>
        <p id="capture-stats"></p>
      </div>
      <section id="capture-speech">
        <label class="capture-files">Lip sync from local audio<input type="file" id="capture-voice" accept="audio/*"></label>
        <p id="capture-voice-status" role="status">Choose up to 60 seconds of speech. GLB keeps the animation only.</p>
        <audio id="capture-audio" aria-label="Voice preview" controls hidden></audio>
        <label id="capture-consent" hidden><input type="checkbox" id="capture-embed">Include my recording in live HTML</label>
        <button id="capture-remove-voice" hidden>Remove voice</button>
      </section>
      <p id="capture-inspect"></p>
      <label hidden id="capture-reviews">Review original silhouette fit<select id="capture-angle"></select></label>
      <label>Photo credit (optional)<input type="text" maxlength="200" id="capture-credit" placeholder="Saved in the GLB"></label>
      <button id="capture-redo">Edit capture settings</button>
    </section>
    <div id="capture-actions" hidden>
      <button id="capture-save">Download animated GLB</button>
      <button id="capture-editable">Save editable GLB</button>
      <button id="capture-record" hidden>Record cloth to GLB</button>
      <button id="capture-live" class="primary" hidden>Download live HTML</button>
      <p id="capture-help"></p>
      <button id="capture-use" class="primary" hidden>Use in Studio</button>
    </div>
    <p>One photo estimates unseen areas. Exports include your likeness and may retain the original clothing texture.</p>
  </div>
</div>`

export function photoMode(pause: (enabled: boolean) => void, save: (blob: Blob, name: string) => void) {
  const button = document.createElement('button')
  button.id = 'photo-start'
  button.innerHTML =
    '<svg aria-hidden="true" width="38" height="38" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M3 11Q3 9 5 9H10L12 6H20L22 9H27Q29 9 29 11V24Q29 26 27 26H5Q3 26 3 24Z"/><circle cx="16" cy="17" r="5.5"/></svg><span>Photo</span>'
  button.setAttribute('aria-label', 'Create human from photos or video')
  document.getElementById('family')!.append(button)
  const host = window.parent !== window && location.hash === '#capture' && location.protocol.startsWith('http')
  button.onclick = () => {
    const dialog = document.createElement('dialog')
    dialog.className = 'capture'
    dialog.setAttribute('aria-labelledby', 'capture-title')
    dialog.innerHTML = copy
    document.body.append(dialog)
    const get = (name: string) => dialog.querySelector<HTMLButtonElement>('#capture-' + name)!
    const field = (name: string) => dialog.querySelector<HTMLInputElement>('#capture-' + name)!
    const status = (message: string) => {
      get('status').textContent = message
    }
    const input = field('input'),
      clip = dialog.querySelector<HTMLSelectElement>('#capture-clip')!
    const garments = dialog.querySelector<HTMLSelectElement>('#capture-outfit')!
    const expression = dialog.querySelector<HTMLSelectElement>('#capture-expression')!
    const looks: Record<string, [string, string]> = {
      captured: ['Original', '#205767'],
      vest: ['Vest', '#115653'],
      jacket: ['Jacket', '#744a36'],
      jersey: ['Jersey', '#233461'],
      cape: ['Cape', '#5e2748'],
      apron: ['Apron', '#36567a']
    }
    const fabricColor = field('dye')
    const trim = field('accent')
    const wind = field('wind')
    const audio = dialog.querySelector('audio')!
    const voice = field('voice')
    const embed = field('embed')
    let wav: ArrayBuffer | undefined
    const voiceStatus = (s: string) => {
      get('voice-status').textContent = s
    }
    for (const item of humanOutfits) garments.add(new Option(looks[item][0], item))
    for (const name of humanExpressions) expression.add(new Option(name, name))
    const canvas = dialog.querySelector('canvas')!
    let renderer: WebGLRenderer | undefined,
      model: Scene | undefined,
      mixer: AnimationMixer | undefined,
      action: AnimationAction | undefined
    let fabric: ReturnType<typeof createFabric> | undefined,
      turning = false
    let angle = 0,
      close = false,
      dirty = true,
      previous = 0,
      height = 1.75,
      busy = false
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10)
    const stage = new Scene()
    const key = new DirectionalLight(0xfff9f2, 1.12)
    key.position.set(2, 3, 4)
    stage.add(key, new AmbientLight(0xf8fbff, 2.18))
    function draw(now: number) {
      const delta = Math.min(0.06, (now - previous) / 1000)
      previous = now
      if (!renderer || !model || !mixer || busy || document.hidden) return
      if (action && wav && clip.value === 'Voice') {
        action.time = Math.min(audio.currentTime, action.getClip().duration)
        mixer.update(0)
      } else if (action) mixer.update(delta)
      if (expression.value) poseHumanFace(model, expression.value, now / 1000)
      if (turning) angle += delta * 0.54
      if (fabric?.count) fabric.update(delta, wind.valueAsNumber)
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h) return
      const ratio = Math.min(2, devicePixelRatio, 1700 / Math.max(w, h))
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
        dirty = true
      }
      if (!dirty && !action && !turning && !fabric?.count && expression.value !== 'Talk') return
      const span = height * (close ? Math.max(0.297, (0.26 * h) / w) : Math.max(1.22, (0.88 * h) / w))
      const y = height * (close ? 0.91 : 0.485)
      camera.position.set(Math.sin(angle) * 4, y, Math.cos(angle) * 4)
      camera.lookAt(0, y, 0)
      camera.top = span / 2
      camera.bottom = -span / 2
      camera.right = (span * w) / h / 2
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      key.position.set(Math.sin(angle + 0.47) * 4, 3, Math.cos(angle + 0.47) * 4)
      renderer.render(stage, camera)
      dirty = false
    }
    function releaseAudio() {
      if (audio.src) {
        audio.pause()
        URL.revokeObjectURL(audio.src)
        audio.removeAttribute('src')
        audio.load()
      }
      audio.hidden = get('consent').hidden = true
      embed.checked = false
      wav = undefined
    }
    function clear() {
      releaseAudio()
      mixer?.stopAllAction()
      fabric?.dispose()
      fabric = undefined
      if (model) releaseHuman(model)
      model = undefined
      mixer = undefined
      action = undefined
      get('actions').hidden = get('play').hidden = canvas.hidden = true
      get('placeholder').hidden = false
      get('style').hidden = true
      get('source').hidden = false
      turning = false
      get('orbit').setAttribute('aria-pressed', 'false')
      renderer?.setAnimationLoop(null)
    }
    function lock(state: boolean) {
      busy = state
      for (const e of dialog.querySelectorAll<HTMLInputElement>('input,select,button')) e.disabled = state
      get('create').disabled = state || !input.files?.length
    }
    field('mask').value = installed() ? 'auto' : 'plain'
    if (!installed()) dialog.querySelector<HTMLOptionElement>('option[value=auto]')!.disabled = true
    input.onchange = () => {
      clear()
      status('')
      field('credit').value = ''
      const files = Array.from(input.files ?? [])
        .map((f) => f.name)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      get('order').textContent = files.length
        ? files.length === 1
          ? files[0]
          : files.length + ' views · ' + files[0] + ' → ' + files.at(-1)
        : ''
      lock(false)
    }
    for (const key of ['mask', 'direction', 'height', 'distance', 'hair', 'shirt']) {
      field(key).onchange = () => {
        if (model) {
          clear()
          status('Create again to apply the new settings.')
        }
      }
    }
    get('redo').onclick = () => {
      clear()
      status('')
      lock(false)
    }
    const project = field('project')
    get('open').onclick = () => project.click()
    project.onchange = async () => {
      const file = project.files?.[0]
      if (!file || busy) return
      project.value = ''
      lock(true)
      try {
        status('Opening editable GLB…')
        renderer ??= new WebGLRenderer({
          canvas,
          antialias: true,
          alpha: true
        })
        show(await reopenPhoto(file))
      } catch (e) {
        status(e instanceof Error ? e.message : 'Cannot read that photo GLB.')
      } finally {
        lock(false)
      }
    }
    function style(change = false) {
      if (!model) return
      const outfit = garments.value as HumanOutfit
      if (change) fabricColor.value = looks[outfit][1]
      fabric?.dispose()
      try {
        if (outfit !== 'captured' || model.userData.captureRig.outfit)
          dressHuman(model, outfit, fabricColor.value, trim.value)
      } catch (e) {
        status(e instanceof Error ? e.message : 'Unable to fit this outfit.')
        garments.value = model.userData.captureRig.outfit?.style ?? 'captured'
      }
      fabric = createFabric(model)
      get('editable').hidden = get('colors').hidden = garments.value === 'captured'
      get('sim').hidden = get('record').hidden = get('live').hidden = !fabric.count
      get('consent').hidden = !wav || get('live').hidden
      get('stats').textContent =
        fabric.triangles + ' collision triangles · fitted shell' + (fabric.count > 1 ? ' and drape' : '')
      get('help').textContent =
        (fabric.count
          ? 'Record cloth saves one motion (Idle at rest) for GLB viewers with animated morphs. Live HTML reacts to new motion and wind. '
          : '') +
        (garments.value === 'captured'
          ? 'Reopen the animated GLB to edit your outfit.'
          : 'The editable GLB keeps the original clothes.')
      if (change) angle = garments.value === 'cape' ? 2.55 : 0
      dirty = true
    }
    garments.onchange = () => style(true)
    fabricColor.onchange = trim.onchange = () => style()
    expression.onchange = () => {
      if (expression.value) audio.pause()
      if (model && !expression.value) {
        poseHumanFace(model, 'Neutral')
        if (action && mixer) {
          const t = action.time
          action.stop().reset().play()
          action.time = t
          mixer.update(0)
        }
      }
      dirty = true
    }
    function show(result: Scene) {
      const nextHeight = result.userData.captureRig.height
      const count = result.userData.captureRig.views
      field('credit').value = result.userData.captureRig.credit || ''
      clear()
      height = nextHeight
      model = result
      stage.add(result)
      mixer = new AnimationMixer(model)
      angle = 0
      close = false
      clip.length = 1
      for (const a of model.animations) clip.add(new Option(a.name, a.name))
      clip.value = 'Rest'
      expression.value = ''
      expression.parentElement!.hidden = model.userData.captureRig.face === 'none'
      get('speech').hidden = expression.parentElement!.hidden
      const containsVoice = model.animations.some((a) => a.name === 'Voice')
      get('remove-voice').hidden = !containsVoice
      voiceStatus(
        containsVoice
          ? 'Voice animation restored. Choose a recording to replace it.'
          : 'Choose up to 60 seconds of speech. GLB keeps the animation only.'
      )
      get('source').hidden = true
      get('style').hidden = false
      garments.value = 'captured'
      style()
      const report = model.userData.captureRig
      const review = dialog.querySelector<HTMLSelectElement>('#capture-angle')!
      const scores = report.coverage
      review.length = 0
      get('reviews').hidden = true
      if (
        count > 1 &&
        Array.isArray(scores) &&
        scores.length === count &&
        scores.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
      ) {
        const worst = scores.indexOf(Math.min(...scores))
        review.add(new Option('Inspect an angle · lowest ' + Math.round(scores[worst] * 100) + '%', ''))
        scores.forEach((score, i) =>
          review.add(
            new Option(
              'View ' +
                (i + 1) +
                ' · ' +
                Math.round((i * 360) / count) +
                '° · ' +
                Math.round(score * 100) +
                '%' +
                (i === worst ? ' · lowest' : ''),
              String(i)
            )
          )
        )
        review.onchange = () => {
          if (review.value === '') return
          turning = false
          get('orbit').setAttribute('aria-pressed', 'false')
          angle = ((report.reverse ? -1 : 1) * Math.PI * 2 * Number(review.value)) / count
          dirty = true
          review.value = ''
        }
        get('reviews').hidden = false
      }
      get('inspect').textContent =
        (report.face === 'landmarks'
          ? 'Facial landmarks detected. '
          : report.face === 'estimated'
            ? 'Face placement estimated. '
            : 'No face fitted. ') +
        (count > 1 ? 'Review weak angles. Silhouette overlap measures shape only.' : 'Unseen surfaces are estimated.')
      dirty = true
      get('zoom').textContent = 'Face view'
      get('placeholder').hidden = true
      get('actions').hidden = get('play').hidden = canvas.hidden = false
      get('use').hidden = !host
      renderer!.setAnimationLoop(draw)
      status(
        (count === 1 ? 'Single view · estimated depth' : count + ' views · silhouette reconstruction') +
          ' · ' +
          model.animations.length +
          ' motion clips'
      )
      canvas.scrollIntoView({ block: 'nearest' })
      if (matchMedia('(min-width:721px)').matches) get('save').scrollIntoView({ block: 'nearest' })
    }
    get('create').onclick = async () => {
      if (!input.files?.length || busy) return
      lock(true)
      try {
        status('Preparing local images…')
        const frames = await photos(Array.from(input.files), field('mask').value, status)
        status('Building the surface, texture and joints…')
        await new Promise((r) => setTimeout(r, 20))
        renderer ??= new WebGLRenderer({
          canvas,
          antialias: true,
          alpha: true
        })
        const nextHeight = field('height').valueAsNumber / 100
        const result = captureHuman(frames, {
          height: nextHeight,
          hair: field('hair').checked,
          cloth: field('shirt').checked,
          distance: field('distance').valueAsNumber,
          reverse: field('direction').value === 'right',
          credit: field('credit').value
        })
        show(result)
      } catch (e) {
        status(e instanceof Error ? e.message : 'Check the input files.')
      } finally {
        lock(false)
      }
    }
    get('orbit').onclick = () => {
      turning = !turning
      get('orbit').setAttribute('aria-pressed', String(turning))
    }
    get('turn').onclick = () => {
      angle += Math.PI / 4
      dirty = true
    }
    get('zoom').onclick = () => {
      close = !close
      dirty = true
      get('zoom').textContent = close ? 'Full body' : 'Face view'
    }
    function changeMotion() {
      if (clip.value !== 'Voice') audio.pause()
      else expression.value = ''
      mixer?.stopAllAction()
      const next = model?.animations.find((a) => a.name === clip.value)
      action = next ? mixer?.clipAction(next).reset().play() : undefined
      if (model && !next && !expression.value) poseHumanFace(model, 'Neutral')
      fabric?.reset()
      dirty = true
    }
    clip.onchange = changeMotion
    function followVoice() {
      if (!wav || busy) return
      if (clip.value !== 'Voice' || expression.value) {
        clip.value = 'Voice'
        changeMotion()
      }
    }
    audio.onplay = followVoice
    audio.onseeking = () => {
      followVoice()
      fabric?.reset()
    }
    function removeVoice() {
      releaseAudio()
      if (!model) return
      if (clip.value === 'Voice') {
        clip.value = 'Rest'
        changeMotion()
      }
      for (const a of model.animations) if (a.name === 'Voice') mixer?.uncacheClip(a)
      model.animations = model.animations.filter((a) => a.name !== 'Voice')
      clip.querySelector('option[value="Voice"]')?.remove()
      get('remove-voice').hidden = true
      voiceStatus('Choose up to 60 seconds of speech. GLB keeps the animation only.')
    }
    get('remove-voice').onclick = removeVoice
    voice.onchange = async () => {
      const file = voice.files?.[0]
      if (!file || !model || busy) return
      voice.value = ''
      audio.pause()
      lock(true)
      voiceStatus('Fitting speech locally…')
      try {
        const fitted = await fitVoice(model, file)
        removeVoice()
        wav = fitted.wav
        model.animations.push(fitted.clip)
        clip.add(new Option('Voice', 'Voice'))
        clip.value = 'Voice'
        changeMotion()
        audio.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))
        audio.hidden = get('remove-voice').hidden = false
        get('consent').hidden = get('live').hidden
        voiceStatus(
          'Voice · ' +
            fitted.clip.duration.toFixed(1) +
            ' s. Press play to preview. GLB saves the animation without sound.'
        )
      } catch (e) {
        voiceStatus(e instanceof Error ? e.message : 'Cannot fit this recording.')
      } finally {
        lock(false)
      }
    }
    canvas.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return
      angle = e.key === 'Home' ? 0 : angle + (e.key === 'ArrowLeft' ? -1 : 1) * 0.25
      dirty = true
      e.preventDefault()
    }
    canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
    canvas.onpointermove = (e) => {
      if (canvas.hasPointerCapture(e.pointerId)) {
        angle -= e.movementX * 0.011
        dirty = true
      }
    }
    async function exportPhoto(use: boolean, live = false, editable = false) {
      if (!model || busy) return
      lock(true)
      status('Embedding the textures and motion…')
      try {
        model.userData.captureRig.credit = field('credit').value.trim()
        if (editable) {
          fabric?.dispose()
          fabric = undefined
          dressHuman(model, 'captured')
        }
        const bytes = await exportHuman(model)
        if (live) save(livePage(bytes, embed.checked ? wav : undefined), 'Photo-avatar-live.html')
        else if (use && host) window.parent.postMessage({ type: 'workshop-photo', bytes }, location.origin, [bytes])
        else
          save(
            new Blob([bytes], { type: 'model/gltf-binary' }),
            editable || garments.value === 'captured' ? 'Photo-editable.glb' : 'Photo-avatar.glb'
          )
        status(live ? 'Live HTML exported. Open the file locally to play.' : 'Photo avatar exported.')
      } catch {
        status('Could not export the photo avatar.')
      } finally {
        if (editable) style()
        lock(false)
      }
    }
    get('record').onclick = async () => {
      if (!model || busy) return
      lock(true)
      audio.pause()
      try {
        model.userData.captureRig.credit = field('credit').value.trim()
        const chosen = model.animations.find((a) => a.name === clip.value) ?? model.animations[0]
        const bytes = await recordedGlb(
          model,
          chosen,
          wind.valueAsNumber,
          async (fraction) => {
            get('help').textContent = 'Recording ' + chosen.name + ' with cloth · ' + Math.floor(fraction * 100) + '%'
            await new Promise((resolve) => setTimeout(resolve, 0))
          },
          model.userData.captureRig.credit
        )
        save(new Blob([bytes], { type: 'model/gltf-binary' }), 'Photo-' + chosen.name + '-cloth.glb')
        get('help').textContent =
          chosen.name +
          ' recorded. Play the animation in a GLB viewer with morph support. Live HTML responds to new motion.'
      } catch (e) {
        get('help').textContent = e instanceof Error ? e.message : 'Could not record the selected motion.'
      } finally {
        lock(false)
      }
    }
    get('save').onclick = () => void exportPhoto(false)
    get('editable').onclick = () => void exportPhoto(false, false, true)
    get('live').onclick = () => void exportPhoto(false, true)
    get('use').onclick = () => void exportPhoto(true)
    get('close').onclick = () => dialog.close()
    dialog.oncancel = (e) => {
      if (busy) e.preventDefault()
    }
    dialog.onclose = () => {
      renderer?.setAnimationLoop(null)
      clear()
      renderer?.dispose()
      renderer?.forceContextLoss()
      dialog.remove()
      pause(false)
      button.focus()
      if (host) window.parent.postMessage({ type: 'workshop-close' }, location.origin)
    }
    pause(true)
    dialog.showModal()
  }
  if (location.hash === '#capture') button.click()
}
