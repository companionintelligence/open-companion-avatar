import { exportGlb, ensembles, type Recipe } from '../src/index'
import {
  capturePerformance,
  expressionCheck,
  clip,
  duration,
  type FaceRecording,
  type Layers,
} from './recordFace'
import { fitPortrait, fromReference, type Evidence } from './portraitInput'
import { fitTurn } from './videoFit'
import { fitBuild } from '../src/portraitBuild'
import { installed, photos } from './photographs'
import { hostFile } from './hostFile'
import type { Take } from '../src/performanceModel'
import {
  storage,
  readLibrary,
  sample,
  footwear,
  filterItems,
  useItem,
  addItem,
  assetCharacter,
  inferScene,
  type Library,
  type Kind,
  type Layout,
  type Character,
} from './labData'
import { reference, analyse } from './labReference'
import { labScene } from './labScene'
import { panels, markup } from './labView'
import { livePage } from './livePage'
import { decodeVoice, timedWave } from './voice'

type Panel = (typeof panels)[number]
type Download = (blob: Blob, name: string) => void
const database = storage()
let zh = false
let draft: { character: Character; id?: string } | undefined
const t = (en: string, cn: string) => (zh ? cn : en)
const defaultPrompt = 'Walk forward then wave with the right hand and smile'
function thumbnail(canvas: HTMLCanvasElement) {
  const shot = document.createElement('canvas')
  const s = Math.min(1, 360 / Math.max(canvas.width, canvas.height))
  shot.width = Math.round(canvas.width * s)
  shot.height = Math.round(canvas.height * s)
  shot.getContext('2d')!.drawImage(canvas, 0, 0, shot.width, shot.height)
  return shot.toDataURL('image/jpeg', 0.9)
}

export function launchLab(
  recipe: Recipe,
  apply: (r: Recipe) => void,
  download: Download,
  close: () => void,
  startFace = false,
) {
  if (!recipe.portrait) return
  const scene = labScene()
  const dialog = document.createElement('dialog')
  dialog.id = 'characterLab'
  dialog.setAttribute('aria-labelledby', 'lab-title')
  document.body.append(dialog)
  const get = <T extends HTMLElement = HTMLButtonElement>(key: string) =>
    dialog.querySelector('#lab-' + key) as T
  const field = (key: string) => get<HTMLInputElement>(key)
  const message = (text: string) => (get('status').textContent = text)
  const resume =
    draft && JSON.stringify(recipe) === JSON.stringify(draft.character.recipe) ? draft : undefined
  let c = resume?.character ?? sample(structuredClone(recipe)),
    id = resume?.id
  let library: Library = { version: 1, items: [] }
  let controller: AbortController | undefined
  const check = expressionCheck()
  const audio = new Audio()
  audio.loop = true
  let audioURL = ''
  let voice: Awaited<ReturnType<typeof decodeVoice>> | undefined
  let layers: Layers | undefined
  let faceLayer = 'prompt'
  let includeSpeech = 'silent'
  let wind = 0.2
  let previewFace: FaceRecording | undefined
  let recording: FaceRecording | undefined,
    manual = false
  let evidence: (Evidence & { second?: number })[] = []
  let beforeFit: Recipe | undefined
  let buildUndo: Pick<Recipe, 'build' | 'hips' | 'shoulders'> | undefined
  let previousFit: { recipe: Recipe; evidence: typeof evidence } | undefined
  const current = () =>
    panel === 'motion' ? layers : panel === 'face' && !manual ? previewFace : undefined
  let panel: Panel = startFace ? 'face' : 'profile',
    kind: Kind = 'hair',
    layout: Layout = 'classic'
  let dragging = false
  let busy = false,
    active = false,
    face = true,
    spin = false,
    playing = false,
    sheet = false
  let frame = 0,
    then = 0,
    time = 0,
    worker: Worker | undefined,
    take: Take | undefined
  let prompt = defaultPrompt,
    seconds = '4',
    seed = '42'
  function releaseAudio() {
    audio.pause()
    if (!audioURL) return
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(audioURL)
    audioURL = ''
  }
  function assembleLayers() {
    const facial = faceLayer === 'capture' ? recording : faceLayer === 'check' ? check : undefined
    layers =
      take || facial || voice ? { body: take, face: facial, voice: voice?.timing } : undefined
    time = 0
    playing = false
    releaseAudio()
    if (voice && layers) {
      const bytes = timedWave(voice, duration(layers))
      audio.src = audioURL = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))
    }
  }
  const speed = () => +field('speed').value
  const stage = () => get<HTMLCanvasElement>('canvas')
  const title = () =>
    c.name
      .trim()
      .replace(/[^\p{L}\p{N} _-]+/gu, '')
      .slice(0, 48) || 'Character'
  function reportViews() {
    const group = get('evidence')
    group.replaceChildren()
    if (!evidence.length) return
    const views = document.createElement('div')
    views.className = 'labAngles'
    const guide = document.createElement('p')
    group.append(views, guide)
    const angles: number[] = []
    for (const e of evidence) {
      const name =
        e.second === undefined ? t('Photo ', '照片 ') + (e.index + 1) : e.second.toFixed(2) + ' s'
      if (e.reason || e.angle === undefined) {
        const skip = document.createElement('div')
        skip.textContent = name + ' · ' + e.reason
        group.append(skip)
        continue
      }
      const angle = e.angle
      angles.push(angle)
      const turn = document.createElement('button')
      turn.type = 'button'
      turn.textContent = name + ' · ' + Math.round(angle) + '°'
      turn.title = e.count.toLocaleString() + t(' skin samples', ' 皮肤采样')
      turn.onclick = () => {
        spin = playing = false
        face = true
        c.shot.angle = angle
        model()
        message(turn.textContent + ' · ' + turn.title)
      }
      views.append(turn)
    }
    guide.textContent = t('Select a view to inspect its angle.', '选择一个视角查看。')
    if (!angles.some((a) => a < -25) || !angles.some((a) => a > 25))
      guide.textContent += t(
        ' For more side detail, turn about 35° each way.',
        ' 若要增加侧面细节，请向左右各转头约 35 度。',
      )
  }
  function controls() {
    const selected = current()
    const preview = !!selected && !sheet
    const fit = c.recipe.portrait?.identity
    get('clearFit').hidden = !fit
    get('undoFit').hidden = !previousFit
    get('undoBuild').hidden = !buildUndo
    const { build, hips, shoulders } = c.recipe
    get('measures').textContent =
      t('Build · hips · shoulders', '体型 · 臀部 · 肩宽') +
      '   ' +
      [build, hips ?? 0, shoulders ?? 0].join(' / ')
    get<HTMLSelectElement>('surface').options[2].disabled = !fit
    if (!fit && field('surface').value === 'coverage') field('surface').value = 'skin'
    get('legend').hidden = field('surface').value !== 'coverage'
    get('fitRefs').hidden = !c.refs.length
    get('fitted').textContent = fit
      ? t('Face fitted  ·  ', '面部已拟合  ·  ') +
        fit.views +
        t(fit.views === 1 ? ' view' : ' views', ' 个角度')
      : t('Personalize this face', '个性化面部')
    const stored = recording ?? previewFace
    get('faceGlb').disabled = get('faceLive').disabled = get('resume').disabled = !stored
    get('compose').disabled = !stored
    get<HTMLSelectElement>('faceLayer').options[1].disabled = !recording
    field('faceLayer').value = faceLayer
    get('removeSpeech').disabled = !voice
    get('audioOptions').hidden = !voice
    field('includeSpeech').value = includeSpeech
    get('mix').textContent = layers
      ? [
          take ? t('Motion', '动作') : t('Idle', '待机'),
          layers.face &&
            (layers.face.observed ? t('Tracked face', '面部追踪') : t('Expressions', '表情')),
          voice && t('Speech', '语音'),
        ]
          .filter(Boolean)
          .join(' + ') +
        ' · ' +
        duration(layers).toFixed(2) +
        ' s'
      : ''
    if (!playing || panel !== 'motion' || !voice) audio.pause()
    get('recorded').textContent = stored
      ? (stored.observed
          ? stored.observed + ' / ' + stored.samples.length + t(' frames tracked', ' 帧已追踪')
          : t('Expression check', '测试表情')) +
        '  ·  ' +
        duration(stored).toFixed(2) +
        ' s'
      : ''
    for (const name of ['play', 'time']) get(name).hidden = !preview
    for (const name of ['spin', 'focus', 'speed', 'zoom']) get(name).hidden = sheet
    get('model').hidden = !sheet
    get('stage').classList.toggle('isSheet', sheet)
    get('play').textContent = playing ? t('Pause', '暂停') : t('Play', '播放')
    get('focus').textContent = face ? t('Full body', '全身') : t('Face', '面部')
    get('spin').textContent = spin ? t('Stop', '停止') : t('Orbit', '旋转')
    field('time').max = String(selected ? duration(selected) : 0)
    field('time').value = String(time)
    get('bake').disabled = get('live').disabled = !layers
    get('generate').disabled = !document.getElementById('motion-pack')
    get('take').textContent = take
      ? take.words.join(' → ') + ' · ' + take.frames / 20 + ' s · ' + take.seed
      : get('generate').disabled
        ? t('Motion model absent from this build.', '当前版本未安装动作模型。')
        : t(
            'Three local takes scored for motion and contact.',
            '本地生成三组，按动作与脚部接触评分。',
          )
  }
  function rotate(delta: number) {
    c.shot.angle = ((((c.shot.angle + delta) % 360) + 540) % 360) - 180
  }
  function paint() {
    if (!active || sheet || !dialog.open) return
    const canvas = stage(),
      rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const ratio = Math.min(
      devicePixelRatio,
      (playing || spin ? 820 : 1280) / Math.max(rect.width, rect.height),
    )
    const w = Math.round(rect.width * ratio),
      h = Math.round(rect.height * ratio)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    scene.pose(
      c,
      'body',
      current(),
      time,
      panel === 'motion' || panel === 'face' ? wind * 20 : 0,
      panel === 'face' && !current() ? poseValues() : undefined,
    )
    scene.draw(
      canvas,
      c,
      c.shot.angle,
      +field('zoom').value,
      face,
      panel === 'face' ? field('surface').value : 'skin',
      playing || spin || dragging,
    )
  }
  function tick(now: number) {
    frame = 0
    if (!active || busy || sheet || !dialog.open) return
    const dt = Math.min(0.1, (now - then) / 1000)
    then = now
    if (spin) rotate(36 * dt * speed())
    const selected = current()
    if (playing && selected) {
      time =
        panel === 'motion' && voice && !audio.paused
          ? Math.min(duration(selected), audio.currentTime)
          : (time + speed() * dt) % duration(selected)
      field('time').value = String(time)
    }
    paint()
    if (spin || playing) frame = requestAnimationFrame(tick)
  }
  function refresh() {
    cancelAnimationFrame(frame)
    then = performance.now()
    frame = requestAnimationFrame(tick)
  }
  function display(canvas: HTMLCanvasElement) {
    spin = playing = false
    sheet = true
    stage().width = canvas.width
    stage().height = canvas.height
    stage().getContext('2d')!.drawImage(canvas, 0, 0)
    controls()
  }
  function model() {
    sheet = false
    controls()
    refresh()
  }
  async function run(work: () => Promise<void>, msg = t('Working locally…', '正在本地处理…')) {
    if (busy || !dialog.open) return
    busy = true
    if (!audio.paused) {
      audio.pause()
      playing = false
    }
    cancelAnimationFrame(frame)
    get<HTMLFieldSetElement>('fields').disabled = true
    get('lang').disabled = get('apply').disabled = true
    message(msg)
    try {
      await new Promise((resolve) => setTimeout(resolve, 20))
      if (dialog.open) await work()
    } catch (e) {
      message(e instanceof Error ? e.message : String(e))
    } finally {
      busy = false
      if (dialog.open) {
        get<HTMLFieldSetElement>('fields').disabled = false
        get('lang').disabled = get('apply').disabled = false
        controls()
        if (!sheet) refresh()
      }
    }
  }
  const hint = () =>
    t('Drag to orbit  ·  Arrow keys rotate  ·  Local preview', '拖动或按方向键旋转 · 本地预览')
  async function update(status = hint()) {
    active = false
    sync()
    await scene.use(c)
    if (!dialog.open) {
      scene.clear()
      return
    }
    active = true
    model()
    message(status)
  }
  function tile(src: string, name: string, onSelect: () => void, onDelete: () => void) {
    const box = document.createElement('div'),
      choose = document.createElement('button'),
      del = document.createElement('button')
    box.className = 'labThumb'
    choose.className = 'labTile'
    const img = new Image()
    img.src = src
    img.alt = ''
    choose.title = name
    choose.append(img, name)
    choose.onclick = onSelect
    del.className = 'labDelete'
    del.textContent = '×'
    del.setAttribute('aria-label', t('Remove ', '删除 ') + name)
    del.onclick = onDelete
    box.append(choose, del)
    return box
  }
  function strip() {
    get('strip').replaceChildren(
      ...c.refs.map((src, i) =>
        tile(
          src,
          i ? String(i + 1) : t('Pose', '姿势'),
          () => {
            c.refs.unshift(...c.refs.splice(i, 1))
            strip()
          },
          () => {
            c.refs.splice(i, 1)
            strip()
          },
        ),
      ),
    )
    get('match').disabled = !c.refs.length
    get('refs').disabled = c.refs.length >= 6
  }
  function list() {
    const type = panel === 'assets' ? kind : panel === 'cards' ? 'print' : 'character'
    const items = filterItems(library, type, field('query').value)
    get('library').textContent =
      (type === 'character'
        ? t('Saved characters', '已存角色')
        : type === 'print'
          ? t('Recent renders', '最近出图')
          : t('Saved assets', '已存素材')) +
      '  ·  ' +
      items.length
    get('items').replaceChildren(
      ...items.map((item) =>
        tile(
          item.picture,
          item.character.name,
          () =>
            void run(async () => {
              c = useItem(c, item)
              if (item.kind === 'character' || item.kind === 'print') {
                buildUndo = beforeFit = previousFit = undefined
                evidence = []
                recording = previewFace = voice = undefined
                faceLayer = 'prompt'
                includeSpeech = 'silent'
                assembleLayers()
              }
              if (item.kind === 'character' || item.kind === 'print')
                id = item.kind === 'character' ? item.id : undefined
              if (item.kind === 'print' && item.layout) layout = item.layout
              face = item.kind === 'hair' || item.kind === 'character'
              await update()
              if (item.kind === 'print') display(scene.sheet(c, layout, zh, 0.62))
            }),
          () => {
            if (!confirm(t('Delete this entry? ', '删除此项？ ') + item.character.name)) return
            void run(async () => {
              library = await database({
                ...library,
                items: library.items.filter((x) => x !== item),
              })
              if (item.id === id) id = undefined
              list()
              message(t('Removed.', '已删除。'))
            })
          },
        ),
      ),
    )
  }
  function sync() {
    const p = c.recipe.portrait!
    const values = {
      name: c.name,
      bio: c.bio,
      tags: c.tags,
      cut: p.cut,
      look: p.look,
      foot: footwear(c.recipe),
      expression: c.shot.expression,
      pose: c.shot.pose,
      stance: c.shot.pose,
      background: c.shot.look,
      notes: c.shot.notes,
      kind,
      layout,
      prompt,
      seconds,
      seed,
      breeze: String(wind),
      wind: String(wind),
    }
    for (const [key, value] of Object.entries(values)) field(key).value = value
    for (const key of ['hairColor', 'top', 'shoes'] as const) field(key).value = c.recipe[key]
    for (const key of ['pose', 'stance'])
      get<HTMLSelectElement>(key).options[3].disabled = !c.shot.arms.length
    strip()
    list()
    reportViews()
    controls()
  }
  function show(next: Panel) {
    panel = next
    for (const key of panels) {
      get(key).setAttribute('aria-pressed', String(key === panel))
      get(key + '-panel').hidden = key !== panel
    }
    get('collection').hidden = panel === 'motion' || panel === 'face'
    time = 0
    get('fields').scrollTop = 0
    playing = spin = false
    face = panel === 'profile' || panel === 'face'
    field('zoom').value = '1'
    field('query').value = ''
    list()
    model()
    message(hint())
  }
  function add(files: File[]) {
    void run(async () => {
      if (c.refs.length + files.length > 6)
        throw Error(t('Up to six reference photos.', '最多六张参考照。'))
      c.refs.push(...(await Promise.all(files.map(reference))))
      strip()
      message(t('Photos in memory until you save this character.', '保存角色时才会保存照片。'))
    })
  }
  async function assetSheet(kind: Kind, scale: number) {
    const neutral = assetCharacter(c, kind)
    try {
      await scene.use(neutral)
      return scene.sheet(neutral, layout, zh, scale, kind)
    } finally {
      if (dialog.open) await scene.use(c)
      else scene.clear()
    }
  }
  function save(action: 'character' | 'copy' | 'asset' | 'print') {
    void run(async () => {
      const type = action === 'asset' ? kind : action === 'print' ? 'print' : 'character'
      const canvas =
        type === 'character'
          ? scene.sheet(c, 'render', zh, 0.23)
          : type === 'print'
            ? scene.sheet(c, layout, zh, 0.5)
            : await assetSheet(type, 0.5)
      const next = addItem(
        library,
        c,
        thumbnail(canvas),
        type,
        action === 'character' ? id : undefined,
        type === 'print' ? layout : undefined,
      )
      library = await database(next)
      if (type === 'character') id = library.items[0].id
      else display(canvas)
      field('query').value = ''
      list()
      message(t('Saved in this browser.', '已存至此浏览器。'))
    })
  }
  function card(action: 'show' | 'save' | 'asset') {
    void run(async () => {
      const asset = action === 'asset' ? kind : undefined
      const canvas = asset
        ? await assetSheet(asset, 1)
        : scene.sheet(c, layout, zh, action === 'show' ? 0.64 : 1)
      display(canvas)
      message((asset ?? layout) + '   ·   ' + canvas.width + ' × ' + canvas.height)
      if (action === 'show') return
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok))
      if (!blob) throw Error('PNG export failed.')
      download(blob, (asset ?? title() + '-' + layout) + '.png')
    })
  }
  function generate() {
    void run(
      async () => {
        const request = { prompt, seconds: Number(seconds), seed: Number(seed) }
        if (!prompt.trim() || !seconds || !seed)
          throw Error(t('Enter a prompt, seconds and seed.', '请填写动作、时长和种子。'))
        let pack = {}
        if (!worker) {
          const { worker: code, ...data } = JSON.parse(getMotionPack())
          if (data.model.files) {
            const parts = await Promise.all(data.model.files.map(hostFile))
            data.model = new Uint8Array(await new Blob(parts).arrayBuffer())
          }
          pack = data
          const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
          try {
            worker = new Worker(url)
          } finally {
            URL.revokeObjectURL(url)
          }
        }
        const task = worker
        playing = spin = false
        take = await new Promise<Take>((resolve, reject) => {
          function error(reason: string) {
            task.terminate()
            worker = undefined
            reject(new Error(reason))
          }
          task.onerror = (e) => error(e.message || 'Local worker failed.')
          task.onmessage = ({ data }) => {
            if (data.error) error(data.error)
            else if (data.take) resolve(data.take)
            else message(t('Generating take ', '生成动作 ') + data.pass + ' / 3')
          }
          task.postMessage({ ...pack, ...request })
        })
        if (!dialog.open) return
        assembleLayers()
        playing = !voice
        face = false
        model()
        message(
          voice
            ? t('Press Play to hear the performance.', '点击播放收听表演。')
            : t('Playing the selected take.', '正在播放所选动作。'),
        )
      },
      t('Starting local motion model…', '正在启动本地动作模型…'),
    )
  }
  function getMotionPack() {
    return document.getElementById('motion-pack')!.textContent!
  }
  function exportTake(live: boolean) {
    const selected = panel === 'face' ? (recording ?? previewFace) : layers
    if (!selected) return
    playing = false
    void run(
      async () => {
        const bytes = await exportGlb(
          c.recipe,
          live ? 'live' : true,
          undefined,
          (root) => clip(root, selected),
          wind * 20,
        )
        const wav =
          live && selected === layers && voice && includeSpeech === 'live'
            ? timedWave(voice, duration(selected))
            : undefined
        if (!dialog.open) return
        download(
          live ? livePage(bytes, wav) : new Blob([bytes], { type: 'model/gltf-binary' }),
          title() + (live ? '-live.html' : '-performance.glb'),
        )
        message(t('Export ready.', '导出完成。'))
      },
      live
        ? t('Packing interactive viewer…', '正在打包交互页面…')
        : t('Baking fitted cloth and animation…', '正在烘焙衣物和动画…'),
    )
  }
  function poseValues() {
    const v = (k: string) => Number(field(k).value)
    const gaze = v('gaze')
    return {
      eyeBlinkLeft: v('blink'),
      eyeBlinkRight: v('blink'),
      mouthSmileLeft: v('smile'),
      mouthSmileRight: v('smile'),
      browInnerUp: v('brows'),
      browOuterUpLeft: v('brows'),
      browOuterUpRight: v('brows'),
      jawOpen: v('jaw'),
      mouthPucker: v('pucker'),
      eyeLookInLeft: Math.max(0, -gaze),
      eyeLookOutRight: Math.max(0, -gaze),
      eyeLookInRight: Math.max(0, gaze),
      eyeLookOutLeft: Math.max(0, gaze),
    }
  }
  async function processMedia<T>(work: (signal: AbortSignal) => Promise<T>) {
    controller = new AbortController()
    const { signal } = controller
    get('cancel').hidden = false
    try {
      const result = await work(signal)
      signal.throwIfAborted()
      return result
    } catch (error) {
      if (signal.aborted)
        throw Error(t('Cancelled. Your design is unchanged.', '已取消，外观保持不变。'))
      throw error
    } finally {
      get('cancel').hidden = true
      controller = undefined
    }
  }
  function fitFiles(input: File[] | File) {
    if (Array.isArray(input) && !input.length) return
    void run(async () => {
      const result = await processMedia((signal) =>
        Array.isArray(input)
          ? fitPortrait(c.recipe, input, message, signal)
          : fitTurn(c.recipe, input, message, signal),
      )
      if (!dialog.open) return
      // Keep the last derived appearance for undo, without the source media.
      if (c.recipe.portrait?.identity) previousFit = { recipe: c.recipe, evidence }
      else beforeFit = c.recipe
      c.recipe = result.recipe
      field('surface').value = 'skin'
      evidence = result.evidence
      c.shot.angle = 0
      c.shot.expression = 'neutral'
      face = true
      spin = playing = false
      time = 0
      await update(
        t(
          'Fitted to your chosen body. Drag to inspect the profile.',
          '已拟合至所选身体。拖动查看侧面。',
        ),
      )
    })
  }
  function replay(take: FaceRecording) {
    previewFace = take
    if (take.observed && recording !== take) {
      recording = take
      faceLayer = 'capture'
      assembleLayers()
    }
    manual = spin = false
    playing = face = true
    field('surface').value = 'skin'
    time = 0
    model()
    message(
      recording && take !== recording
        ? t(
            'Previewing expressions. Replay and export keep your tracked take.',
            '正在预览表情。重播和导出保留原追踪表演。',
          )
        : t(
            'Playing facial performance. Export to keep this take.',
            '正在播放面部表演。请导出保留。',
          ),
    )
  }
  function mount() {
    dialog.lang = zh ? 'zh-CN' : 'en'
    dialog.innerHTML = markup(zh)
    for (const key of panels)
      get(key).onclick = () => {
        if (!busy) show(key)
      }
    get('lang').onclick = () => {
      zh = !zh
      mount()
    }
    get('exit').onclick = () => dialog.close()
    get('apply').onclick = () => {
      dialog.close()
      apply(structuredClone(c.recipe))
    }
    for (const key of ['name', 'tags', 'bio'] as const)
      field(key).oninput = () => (c[key] = field(key).value)
    get('save').onclick = () => save('character')
    get('copy').onclick = () => save('copy')
    get('query').oninput = list
    get('backup').onclick = () =>
      download(
        new Blob([JSON.stringify(library)], { type: 'application/json' }),
        'Character-library.json',
      )
    get('import').onclick = () => field('json').click()
    field('json').onchange = () => {
      const file = field('json').files?.[0]
      field('json').value = ''
      if (file)
        void run(async () => {
          if (file.size > 48 * 1024 ** 2) throw Error('Library exceeds 48 MB.')
          const imported = readLibrary(JSON.parse(await file.text()))
          const items = [
            ...imported.items.map((i) => ({ ...i, id: crypto.randomUUID() })),
            ...library.items,
          ]
          if (JSON.stringify(items).length > 48 * 1024 ** 2)
            throw Error('Merged library exceeds 48 MB.')
          library = await database(readLibrary({ version: 1, items }))
          list()
          message(t('Merged into your local library.', '已合并至本地素材库。'))
        })
    }
    get('fromPhotos').onclick = () => show('face')
    get('cancel').onclick = () => controller?.abort()
    get('fit').onclick = () => field('portraits').click()
    if (!installed()) {
      field('mask').value = 'plain'
      field('mask').disabled = true
    }
    get('bodyFit').onclick = () => field('bodyViews').click()
    field('bodyViews').onchange = () => {
      const files = Array.from(field('bodyViews').files ?? [])
      field('bodyViews').value = ''
      if (!files.length) return
      void run(async () => {
        const result = await processMedia(async (signal) => {
          const views = await photos(files, field('mask').value, (text) => {
            signal.throwIfAborted()
            message(text)
          })
          signal.throwIfAborted()
          return fitBuild(c.recipe, views)
        })
        if (!dialog.open) return
        const { build, hips, shoulders } = c.recipe
        buildUndo = { build, hips, shoulders }
        c.recipe = result.recipe
        spin = playing = face = false
        c.shot.angle = 0
        field('zoom').value = '1'
        await update(
          t('Body fitted from ', '已拟合身体 · ') +
            result.views +
            t(' views. Inspect before saving.', ' 张。请在保存前检查。'),
        )
      })
    }
    get('undoBuild').onclick = () =>
      void run(async () => {
        if (!buildUndo) return
        c.recipe = { ...c.recipe, ...buildUndo }
        buildUndo = undefined
        await update()
      })
    get('fitTurn').onclick = () => field('turn').click()
    field('turn').onchange = () => {
      const file = field('turn').files?.[0]
      field('turn').value = ''
      if (file) fitFiles(file)
    }
    field('surface').onchange = model
    get('fitRefs').onclick = () => fitFiles(c.refs.map(fromReference))
    field('portraits').onchange = () => {
      const files = Array.from(field('portraits').files ?? [])
      field('portraits').value = ''
      fitFiles(files)
    }
    function restoreFit(undo: boolean) {
      void run(async () => {
        const prior = undo ? previousFit?.recipe : beforeFit
        const identity = prior?.portrait?.identity
        if (identity) c.recipe.portrait!.identity = identity
        else delete c.recipe.portrait!.identity
        if (prior)
          for (const k of [
            'iris',
            'glasses',
            'skin',
            'lipstick',
            'blush',
            'shadow',
            'freckles',
            'eyeliner',
            'facialHair',
          ] as const) {
            if (k in prior) Object.assign(c.recipe, { [k]: prior[k] })
          }
        evidence = undo && previousFit ? previousFit.evidence : []
        previousFit = undefined
        if (!undo) beforeFit = undefined
        await update()
      })
    }
    get('clearFit').onclick = () => restoreFit(false)
    get('undoFit').onclick = () => restoreFit(true)
    const sliders = ['blink', 'smile', 'brows', 'gaze', 'jaw', 'pucker']
    function previewPose() {
      manual = true
      playing = false
      model()
      message(t('Pose preview. Export keeps the recorded take.', '表情预览。导出保留原表演。'))
    }
    for (const k of sliders) field(k).oninput = previewPose
    get('still').onclick = () => {
      for (const k of sliders) field(k).value = '0'
      previewPose()
    }
    get('resume').onclick = () => {
      const stored = recording ?? previewFace
      if (stored) replay(stored)
    }
    get('faceTest').onclick = () => replay(check)
    get('compose').onclick = () => {
      faceLayer = recording ? 'capture' : 'check'
      assembleLayers()
      show('motion')
    }
    get('trackFace').onclick = () => show('face')
    field('faceLayer').onchange = () => {
      faceLayer = field('faceLayer').value
      assembleLayers()
      model()
    }
    get('speech').onclick = () => field('audio').click()
    field('audio').onchange = () => {
      const file = field('audio').files?.[0]
      field('audio').value = ''
      if (file)
        void run(async () => {
          const result = await decodeVoice(file)
          if (!dialog.open) return
          voice = result
          includeSpeech = 'silent'
          assembleLayers()
          model()
          message(t('Press Play to hear the performance.', '点击播放收听表演。'))
        })
    }
    field('includeSpeech').onchange = () => {
      includeSpeech = field('includeSpeech').value
    }
    get('removeSpeech').onclick = () => {
      voice = undefined
      includeSpeech = 'silent'
      assembleLayers()
      model()
      message(t('Speech removed.', '已移除语音。'))
    }
    get('capture').onclick = () => field('movie').click()
    field('movie').onchange = () => {
      const file = field('movie').files?.[0]
      field('movie').value = ''
      if (file)
        void run(async () => {
          const take = await processMedia((signal) => capturePerformance(file, message, signal))
          if (dialog.open) replay(take)
        })
    }
    get('faceGlb').onclick = () => exportTake(false)
    get('faceLive').onclick = () => exportTake(true)
    field('wind').oninput = () => {
      field('breeze').value = field('wind').value
      wind = +field('wind').value
      refresh()
    }
    field('breeze').oninput = () => {
      field('wind').value = field('breeze').value
      wind = +field('wind').value
      refresh()
    }
    get('refs').onclick = () => field('images').click()
    field('images').onchange = () => {
      add(Array.from(field('images').files ?? []))
      field('images').value = ''
    }
    get('match').onclick = () =>
      void run(async () => {
        const result = await analyse(c, message)
        c = result.design
        face = false
        await update(
          t('Estimated style. Poses found ', '造型已估算，识别姿势 ') +
            result.detected +
            '/' +
            c.refs.length +
            (result.pose ? t(' · Arm pose applied', ' · 已应用手臂姿势') : ''),
        )
      })
    get('fill').onclick = () => {
      const p = c.recipe.portrait!,
        base = c.name.trim() || 'Robin'
      const used = new Set(
        library.items
          .filter((i) => i.kind === 'character' && i.id !== id)
          .map((i) => i.character.name),
      )
      c.name = base === 'New character' ? 'Robin' : base
      for (let n = 2; used.has(c.name); n++) c.name = base.slice(0, 48) + ' ' + n
      c.bio = zh
        ? '造型为' + p.cut + '，搭配' + ensembles[p.look] + '。'
        : c.name +
          ' pairs ' +
          ensembles[p.look].toLowerCase() +
          ' with ' +
          footwear(c.recipe) +
          ' shoes. ' +
          {
            crop: 'A neat, close crop',
            sweep: 'A soft side part',
            waves: 'A loose wave',
            bob: 'A chin-length bob',
            coils: 'Tight curls',
            bun: 'A swept-back bun',
            none: 'A clean shave',
          }[p.cut] +
          ' completes the look.'
      c.tags = [p.look, p.cut, footwear(c.recipe), c.shot.pose].join(', ')
      sync()
    }
    get('head').onclick = () => field('glb').click()
    field('glb').onchange = () => {
      const file = field('glb').files?.[0]
      field('glb').value = ''
      if (file)
        void run(async () => {
          const study = await scene.study(file)
          display(study.canvas)
          message(
            t('SnapHead reference  ·  ', 'SnapHead 参考  ·  ') +
              study.vertices.toLocaleString() +
              t(' vertices · ', ' 顶点 · ') +
              study.triangles.toLocaleString() +
              t(' triangles · static', ' 三角形 · 静态'),
          )
        })
    }
    for (const key of [
      'cut',
      'look',
      'foot',
      'hairColor',
      'top',
      'shoes',
      'expression',
      'pose',
      'stance',
      'notes',
      'background',
    ] as const) {
      field(key).onchange = () => {
        const v = field(key).value
        const p = c.recipe.portrait!
        switch (key) {
          case 'cut':
            p.cut = v as typeof p.cut
            break
          case 'look':
            p.look = v as typeof p.look
            break
          case 'foot':
            p.footwear = v as typeof p.footwear
            break
          case 'expression':
            c.shot.expression = v as typeof c.shot.expression
            break
          case 'stance':
          case 'pose':
            c.shot.pose = v as typeof c.shot.pose
            break
          case 'notes':
            c.shot.notes = v
            c.shot.look = inferScene(v.toLowerCase()) ?? c.shot.look
            break
          case 'background':
            c.shot.look = v as typeof c.shot.look
            break
          default:
            c.recipe[key] = v
        }
        face = ['cut', 'hairColor', 'expression'].includes(key)
        void run(() => update())
      }
    }
    field('kind').onchange = () => {
      kind = field('kind').value as Kind
      list()
      model()
    }
    get('saveItem').onclick = () => save('asset')
    get('assetPng').onclick = () => card('asset')
    field('layout').onchange = () => {
      layout = field('layout').value as Layout
      card('show')
    }
    get('print').onclick = () => save('print')
    get('proof').onclick = () => card('show')
    get('png').onclick = () => card('save')
    field('prompt').oninput = () => (prompt = field('prompt').value)
    field('seconds').oninput = () => (seconds = field('seconds').value)
    field('seed').oninput = () => (seed = field('seed').value)
    get('generate').onclick = generate
    get('again').onclick = () => {
      seed = field('seed').value = String(
        crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff,
      )
      if (!get('generate').disabled) generate()
    }
    field('speed').onchange = () => {
      audio.playbackRate = speed()
    }
    get('play').onclick = () => {
      playing = !playing
      if (playing && panel === 'motion' && voice) {
        audio.currentTime = time
        audio.playbackRate = speed()
        void audio.play().catch(() => {
          if (dialog.open && playing && panel === 'motion' && voice)
            message(t('Audio unavailable. Previewing motion only.', '音频不可用，仅预览动作。'))
        })
      }
      model()
    }
    get('bake').onclick = () => exportTake(false)
    get('live').onclick = () => exportTake(true)
    get('model').onclick = () => {
      model()
      message(hint())
    }
    get('spin').onclick = () => {
      spin = !spin
      model()
    }
    get('focus').onclick = () => {
      face = !face
      field('zoom').value = '1'
      model()
    }
    field('zoom').oninput = refresh
    field('time').oninput = () => {
      time = +field('time').value
      playing = false
      model()
    }
    const canvas = stage()
    let x = 0
    canvas.onpointerdown = (e) => {
      x = e.clientX
      canvas.setPointerCapture(e.pointerId)
      dragging = true
    }
    canvas.onlostpointercapture = () => {
      dragging = false
      refresh()
    }
    canvas.onpointermove = (e) => {
      if (sheet || !canvas.hasPointerCapture(e.pointerId)) return
      rotate((x - e.clientX) * 0.48)
      x = e.clientX
      refresh()
    }
    canvas.onkeydown = (e) => {
      if (sheet || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
      rotate(e.key === 'ArrowLeft' ? -8 : 8)
      refresh()
      e.preventDefault()
    }
    sync()
    show(panel)
  }
  dialog.onpaste = (e) => {
    if ((panel !== 'profile' && panel !== 'face') || busy) return
    const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
      f.type.startsWith('image/'),
    )
    if (files.length) {
      e.preventDefault()
      if (panel === 'face') fitFiles(files)
      else add(files)
    }
  }
  const observer = new ResizeObserver(refresh)
  dialog.onclose = () => {
    draft = { character: c, id }
    controller?.abort()
    releaseAudio()
    worker?.terminate()
    observer.disconnect()
    cancelAnimationFrame(frame)
    scene.dispose()
    dialog.remove()
    close()
  }
  mount()
  dialog.showModal()
  observer.observe(dialog)
  void run(async () => {
    let status = hint()
    try {
      library = await database()
    } catch {
      status = t('Local storage unavailable. You can still export.', '无法使用本地存储，仍可导出。')
    }
    await update(status)
  })
}
