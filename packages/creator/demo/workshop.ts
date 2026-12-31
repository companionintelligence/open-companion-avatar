import {
  starter,
  originals,
  people,
  cuts,
  shoeStyle,
  brows,
  ensembles,
  complexionNames,
  sculpt,
  varyPortrait,
  type Portrait,
  applyMakeup,
  makeupLooks,
  earrings,
  clips,
  pigments,
  faceDials,
  isRecipe,
  randomRecipe,
  families,
  permissions,
  type VrmAccess,
  outfits,
  collarNames,
  hairstyles,
  materials,
  facialHairStyles,
  withPack,
  packsFor,
  stackFor,
  creditForPacks,
  importPacks,
  editPack,
  samePack,
  outfitPack,
  examplePacks,
  type WorkshopPack,
  type PackPart,
  isPack,
  hasWings,
  newCharacter,
  isCreature,
  usesOwnMotion,
  exportGlb,
  bindVoiceClip,
  createAvatar,
  disposeAvatar,
  animationClips,
  recordedGlb,
  type Recipe,
  type Expression,
  type Pose,
} from '../src/index'

import { launchLab } from './lab'
import { livePage } from './livePage'
import { decodeVoice } from './voice'
import { photoMode } from './photoMode'
import { viewport } from './viewport'
import { icon } from './icons'

const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
  document.getElementById(id) as T
const input = (id: string) => get<HTMLInputElement>(id)
const dialog = document.querySelector('dialog')!
for (const node of document.querySelectorAll<HTMLElement>('[data-icon]'))
  node.prepend(icon(node.dataset.icon!))

let noticeTimeout = 0
function notice(text: string, persist = false) {
  get('notice').textContent = text
  window.clearTimeout(noticeTimeout)
  if (!persist) noticeTimeout = window.setTimeout(() => (get('notice').textContent = ''), 4000)
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
}
function saveJson(value: unknown, name: string) {
  // Keep large mesh packs within the same byte limit on re-import.
  const formatted = JSON.stringify(value, null, 2)
  const json =
    new TextEncoder().encode(formatted).length <= 131072 ? formatted : JSON.stringify(value)
  download(new Blob([json], { type: 'application/json' }), name)
}
let recipe = ['#capture', '#customize'].includes(location.hash)
  ? newCharacter('fox')
  : people[0].recipe
// Preserve the starting design across edits, including undo and redo. Several
// different characters use the same complexion.
const startingDesign = new WeakMap<Recipe, Recipe>(people.map(({ recipe }) => [recipe, recipe]))
const past: Recipe[] = [],
  future: Recipe[] = []
let pendingControl = ''
let drawRequested = false
let view: ReturnType<typeof viewport> | undefined
const listeners: (() => void)[] = []
function update() {
  get('pack-error').textContent = ''
  if (view) get('notice').textContent = ''
  for (const fn of listeners) fn()
  get('undo').disabled = !past.length
  get('redo').disabled = !future.length
  if (drawRequested) return
  drawRequested = true
  requestAnimationFrame(() => {
    drawRequested = false
    view?.rebuild(recipe)
  })
}
// Coalesce events from one slider drag or native colour picker.
function change(next: Recipe, control = '') {
  if (!control || control !== pendingControl) {
    past.push(recipe)
    if (past.length > 100) past.shift()
    future.length = 0
  }
  if (next.portrait && !startingDesign.has(next)) {
    startingDesign.set(next, startingDesign.get(recipe) ?? next)
  }
  pendingControl = control
  recipe = next
  update()
}
function move(from: Recipe[], to: Recipe[]) {
  const item = from.pop()
  if (!item) return
  pendingControl = ''
  to.push(recipe)
  recipe = item
  update()
}
get('undo').onclick = () => move(past, future)
get('redo').onclick = () => move(future, past)
window.addEventListener('keydown', (event) => {
  if (
    dialog.open ||
    document.getElementById('characterLab') ||
    event.target instanceof HTMLInputElement ||
    (!event.metaKey && !event.ctrlKey)
  )
    return
  if (event.key.toLowerCase() === 'z') {
    event.preventDefault()
    get(event.shiftKey ? 'redo' : 'undo').click()
  }
})
get('shuffle').onclick = () => change(recipe.portrait ? varyPortrait(recipe) : randomRecipe())
get('restore').onclick = () =>
  change(recipe.portrait ? (startingDesign.get(recipe) ?? recipe) : newCharacter(recipe.family))
get('save').onclick = () => saveJson(recipe, recipe.family + '.avatar.json')
get('open').onclick = () => input('file').click()
input('file').onchange = async () => {
  const file = input('file').files?.[0]
  if (!file) return
  input('file').value = ''
  try {
    if (file.size > 2 * 1024 ** 2) throw new Error()
    const next: unknown = JSON.parse(await file.text())
    if (!isRecipe(next) || (!next.portrait?.identity && file.size > 160 * 1024)) throw new Error()
    if (next.portrait) startingDesign.set(next, next)
    change(next)
    collection(next.portrait ? 'humans' : 'bases')
    notice('Recipe opened')
  } catch {
    notice('Choose an Avatar Workshop recipe saved as JSON.')
  }
}
function choose(parent: string, name: string, selected: () => boolean, select: () => void) {
  const button = document.createElement('button')
  button.setAttribute('aria-label', name)
  button.onclick = select
  get(parent).append(button)
  listeners.push(() => button.setAttribute('aria-pressed', String(selected())))
  return button
}
function title(value: string) {
  return value[0].toUpperCase() + value.slice(1)
}
const tints = [
  '#e2eaf7',
  '#f1e2f3',
  '#fbe7ce',
  '#ecdddf',
  '#fde3c0',
  '#d9ebec',
  '#dae3f1',
  '#f9e9bf',
  '#bce1d8',
  '#ffdfbd',
  '#ffcbb5',
]
const catalogImages: Record<string, string> = JSON.parse(get('catalog-images').textContent!)
const thumbnails = families.map((family, i) => {
  const name = title(family)
  const button = choose(
    'family',
    name,
    () => !recipe.portrait && recipe.family === family,
    () => {
      if (recipe.portrait || recipe.family !== family) change(newCharacter(family))
    },
  )
  const label = document.createElement('span')
  label.textContent = name
  const image = new Image()
  image.alt = ''
  button.style.setProperty('--tint', tints[i])
  button.append(image, label)
  return { design: starter(family), image }
})
const collections = { humans: 'people', bases: 'family', picks: 'originals' }
function collection(key: keyof typeof collections) {
  for (const [tab, items] of Object.entries(collections)) {
    get(items).hidden = tab !== key
    get(tab).setAttribute('aria-pressed', String(tab === key))
  }
}
for (const key of Object.keys(collections) as (keyof typeof collections)[])
  get(key).onclick = () => collection(key)
collection(recipe.portrait ? 'humans' : 'bases')
function humanEdit(delta: Partial<Portrait>, control = '') {
  if (recipe.portrait) change({ ...recipe, portrait: { ...recipe.portrait, ...delta } }, control)
}
function portraitCard(button: HTMLButtonElement, name: string, id: string) {
  const image = new Image()
  image.alt = ''
  image.src = catalogImages[id]
  const caption = document.createElement('span')
  caption.textContent = name
  button.append(image, caption)
}
for (const { name, recipe: design } of people) {
  const button = choose(
    'people',
    name,
    () => JSON.stringify(recipe) === JSON.stringify(design),
    () => {
      change(design)
      get('portrait').setAttribute('aria-pressed', 'true')
      view?.cameraMode('portrait')
    },
  )
  portraitCard(button, name, 'human-' + name.toLowerCase())
}
for (const style of ['dress', 'casual'] as const) {
  choose(
    'footwear',
    title(style),
    () => !!recipe.portrait && shoeStyle(recipe.portrait) === style,
    () => humanEdit({ footwear: style }),
  ).textContent = title(style)
}
for (const cut of cuts) {
  const name = title(cut)
  portraitCard(
    choose(
      'cuts',
      name,
      () => recipe.portrait?.cut === cut,
      () => humanEdit({ cut }),
    ),
    name,
    'cut-' + cut,
  )
}
for (const brow of brows)
  choose(
    'brows',
    title(brow),
    () => recipe.portrait?.brow === brow,
    () => humanEdit({ brow }),
  ).append(title(brow))
for (const complexion of complexionNames) {
  const name = title(complexion)
  choose(
    'skins',
    name,
    () => recipe.portrait?.complexion === complexion,
    () => humanEdit({ complexion }),
  ).append(name)
}
for (const look of Object.keys(ensembles) as Portrait['look'][]) {
  choose(
    'looks',
    ensembles[look],
    () => recipe.portrait?.look === look,
    () => {
      humanEdit({ look })
      get('reset').click()
    },
  ).append(ensembles[look])
}
for (const k of Object.keys(sculpt) as (keyof typeof sculpt)[]) {
  const label = document.createElement('label'),
    control = document.createElement('input'),
    value = document.createElement('span')
  control.type = 'range'
  control.min = '-100'
  control.max = '100'
  control.setAttribute('aria-label', sculpt[k])
  control.oninput = () => humanEdit({ [k]: control.valueAsNumber }, k)
  control.onchange = control.onblur = () => {
    pendingControl = ''
  }
  label.append(sculpt[k], value, control)
  get('sculpt').append(label)
  listeners.push(() => {
    value.textContent = control.value = String(recipe.portrait?.[k] ?? 0)
  })
}
const portraits = originals.map(({ name, recipe: design }, i) => {
  const button = choose(
    'originals',
    name,
    () => JSON.stringify(recipe) === JSON.stringify(design),
    () => change({ ...design }),
  )
  const image = new Image()
  image.alt = ''
  const label = document.createElement('span')
  label.textContent = name
  button.style.setProperty('--tint', tints[(i + 2) % tints.length])
  button.append(image, label)
  image.src = catalogImages['originals-' + name.toLowerCase()]
  return { design, image }
})
for (const outfit of outfits) {
  const name = outfit === 'flight' ? 'Flight suit' : title(outfit)
  const option = choose(
    'outfit',
    name,
    () => recipe.outfit === outfit,
    () => change({ ...recipe, outfit }),
  )
  option.append(icon(outfit), name)
}
const collars = outfits.map((outfit) => {
  const label = collarNames[outfit]
  const button = choose(
    'collar',
    label,
    () => recipe.outfit === outfit,
    () => change({ ...recipe, outfit }),
  )
  const image = new Image()
  image.alt = ''
  button.append(image, label)
  return { design: { ...starter('wolf'), outfit }, image, collar: true }
})
for (const material of materials) {
  const button = choose(
    'material',
    title(material),
    () => (recipe.material ?? 'woven') === material,
    () => change({ ...recipe, material }),
  )
  const sample = document.createElement('i')
  sample.className = material
  button.append(sample, title(material))
}
const swatches = hairstyles.map((hair) => {
  const name = hair === 'wrap' ? 'Head wrap' : title(hair)
  const button = choose(
    'hair',
    name,
    () => recipe.hair === hair,
    () => change({ ...recipe, hair }),
  )
  const image = new Image()
  image.alt = ''
  button.append(image, name)
  image.src = catalogImages['hair-' + hair]
  return { design: { ...starter('person'), hair }, image }
})
for (const [key, group, options] of [
  ['earrings', 'earrings', earrings],
  ['clip', 'clips-group', clips],
] as const) {
  for (const id of options) {
    const label = id === 'none' ? (key === 'clip' ? 'No clip' : 'No earrings') : title(id)
    choose(
      group,
      label,
      () => (recipe[key] ?? 'none') === id,
      () => change({ ...recipe, [key]: id }),
    ).append(label)
  }
}
for (const [i, look] of makeupLooks.entries()) {
  const button = choose(
    'makeup',
    look.name,
    () => {
      const next = applyMakeup(recipe, i)
      return (['lipstick', 'shadow', 'blush', 'eyeliner'] as const).every(
        (k) => recipe[k] === next[k],
      )
    },
    () => change(applyMakeup(recipe, i)),
  )
  const pad = document.createElement('span')
  for (const color of Object.values(look.settings)) {
    if (typeof color !== 'string') continue
    const dot = document.createElement('i')
    dot.style.backgroundColor = color
    pad.append(dot)
  }
  button.append(pad, look.name)
}
for (const key of Object.keys(pigments) as (keyof typeof pigments)[]) {
  const wrapper = document.createElement('div')
  const label = document.createElement('label')
  const paint = document.createElement('input')
  paint.type = 'color'
  paint.oninput = () => change({ ...recipe, [key]: paint.value }, key)
  paint.onchange = paint.onblur = () => {
    pendingControl = ''
  }
  label.append(paint, key === 'jewelry' ? 'Metal' : title(key))
  const clear = document.createElement('button')
  clear.setAttribute('aria-label', 'Reset ' + key)
  clear.onclick = () => {
    const next = { ...recipe }
    delete next[key]
    change(next)
  }
  listeners.push(() => {
    paint.value = recipe[key] ?? pigments[key]
    clear.disabled = !recipe[key]
    clear.textContent = recipe[key] ? 'Reset' : key === 'jewelry' ? 'Gold' : 'Off'
  })
  wrapper.append(label, clear)
  get(key === 'jewelry' ? 'metal' : 'pigments').append(wrapper)
}
for (const facialHair of facialHairStyles) {
  choose(
    'facial-hair',
    title(facialHair),
    () => (recipe.facialHair ?? 'none') === facialHair,
    () => change({ ...recipe, facialHair }),
  ).append(title(facialHair))
}
for (const key of ['glasses', 'freckles', 'seated', 'eyeliner', 'noseRing'] as const) {
  input(key).onchange = () => change({ ...recipe, [key]: input(key).checked })
  listeners.push(() => {
    input(key).checked = recipe[key] ?? false
  })
}
function showPackError(error: unknown) {
  get('pack-error').textContent =
    error instanceof Error ? error.message : 'Choose a Workshop pack saved as JSON.'
}
const samples = examplePacks.map((pack) => {
  const selected = () => packsFor(recipe).findIndex((item) => samePack(item, pack))
  const button = choose(
    'samples',
    pack.name,
    () => selected() >= 0 && !recipe.disabledPacks?.includes(selected()),
    () => {
      try {
        const index = selected()
        change(index < 0 ? withPack(recipe, pack) : editPack(recipe, index, 'toggle'))
      } catch (error) {
        showPackError(error)
      }
    },
  )
  const image = new Image()
  image.alt = ''
  button.append(image, pack.name)
  return { design: withPack(starter('fox'), pack), image }
})
get('browse-packs').onclick = () => {
  get('packs-tab').focus()
  get('packs-tab').click()
}
get('import-pack').onclick = () => input('pack-file').click()
input('pack-file').onchange = async () => {
  const file = input('pack-file').files?.[0]
  if (!file) return
  input('pack-file').value = ''
  const before = recipe
  try {
    const next = await importPacks(before, file)
    if (before !== recipe) throw new Error('Your design changed. Open the pack again.')
    change(next)
    notice('Packs updated')
  } catch (error) {
    showPackError(error)
  }
}
const savePack = (pack: WorkshopPack) => saveJson(pack, pack.name + '.pack.json')
get('save-stack').onclick = () => saveJson(stackFor(recipe), 'workshop.packs.json')

// Store every part edit in the recipe so undo, exports and reopened files agree.
const editorSource = 'Avatar Workshop accessory editor'
const maker = get<HTMLSelectElement>('pack-type')
const makerDetails = get<HTMLDetailsElement>('make-pack')
let editing: WorkshopPack | undefined
function canEdit(p: WorkshopPack) {
  return (
    p.source === editorSource &&
    p.parts.length === 1 &&
    p.parts[0].shape !== 'mesh' &&
    p.parts[0].color.startsWith('#')
  )
}
function makerText() {
  if (!recipe.pack && maker.options[0].disabled) maker.value = 'outfit'
  maker.options[0].disabled = !!recipe.pack
  if (recipe.pack) maker.value = 'accessory'
  const outfit = maker.value === 'outfit'
  get('make-submit').textContent = outfit ? 'Download outfit pack' : 'Add accessory'
  get('maker-help').textContent = outfit
    ? 'Share the current outfit, material and colors without personal traits.'
    : 'Start with a pin. Adjust its shape, placement and color on the character.'
}
maker.onchange = makerText
const fieldUpdates: ((part: PackPart) => void)[] = []
function startPart(pack: WorkshopPack) {
  editing = pack
  makerDetails.open = false
  get('part-editor').hidden = false
  get('part-title').textContent = pack.name
  for (const refresh of fieldUpdates) refresh(pack.parts[0])
  get('part-title').focus()
  get('part-editor').scrollIntoView({ block: 'start' })
}
get('finish-part').onclick = () => {
  const index = packsFor(recipe).findIndex((p) => p === editing)
  editing = undefined
  get('part-editor').hidden = true
  get('enabled-' + index)?.focus()
}
get('download-part').onclick = () => {
  if (editing) savePack(editing)
}
get<HTMLFormElement>('pack-form').onsubmit = (event) => {
  event.preventDefault()
  const name = input('outfit-name').value.trim(),
    author = input('outfit-by').value.trim()
  const license = get<HTMLSelectElement>('outfit-license').value
  get('author-error').textContent = ''
  try {
    if (maker.value === 'outfit') {
      savePack(outfitPack(recipe, name, author, license))
      notice('Outfit pack saved')
      return
    }
    const pack = {
      version: 1,
      rig: 'workshop-biped',
      name,
      author,
      license,
      source: editorSource,
      parts: [
        {
          slot: 'chest',
          shape: 'orb',
          offset: [-0.08, 0.02, 0.012],
          size: [0.064, 0.064, 0.038],
          rotate: [0, 0, 0],
          material: 'metal',
          color: recipe.accent,
        },
      ],
    }
    if (!isPack(pack))
      throw new Error('Choose a license and enter a name and credit without links.')
    const next = withPack(recipe, pack)
    change(next)
    startPart(packsFor(next).find((p) => samePack(p, pack))!)
  } catch (error) {
    get('author-error').textContent =
      error instanceof Error ? error.message : 'Check the pack details.'
  }
}
function adjust(patch: Partial<PackPart>, key = '') {
  if (!editing) return
  const pack = { ...editing, parts: [{ ...editing.parts[0], ...patch }] }
  const [first, ...more] = packsFor(recipe).map((p) => (p === editing ? pack : p))
  const next = {
    ...recipe,
    pack: first,
    ...(more.length ? { layers: more } : {}),
  }
  if (!isRecipe(next)) {
    notice('Pack limit reached. Remove another pack to continue.')
    for (const refresh of fieldUpdates) refresh(editing.parts[0])
    return
  }
  editing = pack
  change(next, key)
}
function partField(
  name: string,
  control: HTMLElement,
  refresh: (part: PackPart) => void,
  readout?: HTMLElement,
) {
  const label = document.createElement('label')
  label.append(name)
  if (readout) label.append(readout)
  control.setAttribute('aria-label', name)
  label.append(control)
  get('part-fields').append(label)
  fieldUpdates.push(refresh)
}
const anchors: Record<PackPart['slot'], PackPart['offset']> = {
  chest: [-0.08, 0.02, 0.012],
  back: [0, 0.015, -0.04],
  waist: [0, 0, 0.148],
  neck: [0, 0, 0.11],
  head: [0, 0.217, 0.12],
  leftHand: [0.09, 0, 0.015],
  rightHand: [-0.09, 0, 0.015],
  torso: [0, 0, 0.157],
}
for (const [key, name, options] of [
  ['shape', 'Part shape', ['orb', 'box', 'cone', 'cylinder', 'ring']],
  ['slot', 'Attachment', Object.keys(anchors)],
  ['material', 'Part finish', materials],
] as const) {
  const control = document.createElement('select')
  for (const option of options)
    control.add(new Option(title(option).replace('Hand', ' hand'), option))
  partField(name, control, (part) => {
    control.value = part[key] ?? recipe.material ?? 'woven'
  })
  control.onchange = () =>
    adjust({
      [key]: control.value,
      ...(key === 'slot' ? { offset: anchors[control.value as PackPart['slot']] } : {}),
    })
}
const tint = inputForPart('color')
partField('Part tint', tint, (part) => {
  tint.value = part.color
})
tint.oninput = () => adjust({ color: tint.value }, 'part-color')
function inputForPart(type: string) {
  const control = document.createElement('input')
  control.type = type
  control.onchange = control.onblur = () => {
    pendingControl = ''
  }
  return control
}
for (const [key, name, min, max, factor] of [
  ['size', 'Size', 1, 1500, 1000],
  ['offset', 'Offset', -800, 800, 1000],
  ['rotate', 'Rotation', -360, 360, 1],
] as const) {
  const heading = document.createElement('h3')
  heading.textContent = name + (factor === 1 ? ' · degrees' : ' · mm')
  get('part-fields').append(heading)
  for (const [index, axis] of ['X', 'Y', 'Z'].entries()) {
    const control = inputForPart('range')
    control.min = String(min)
    control.max = String(max)
    const value = document.createElement('span')
    partField(
      name + ' ' + axis,
      control,
      (part) => {
        value.textContent = control.value = String(Math.round(part[key][index] * factor))
      },
      value,
    )
    control.oninput = () => {
      if (!editing) return
      const triple = [...editing.parts[0][key]]
      triple[index] = control.valueAsNumber / factor
      adjust({ [key]: triple }, 'part-' + key + axis)
    }
  }
}

function packRow(pack: WorkshopPack, i: number, n: number) {
  const row = document.createElement('li')
  const name = document.createElement('strong')
  name.textContent = pack.name
  if (i === 0) name.id = 'pack-name'
  const check = document.createElement('input')
  check.type = 'checkbox'
  check.id = 'enabled-' + i
  check.setAttribute('role', 'switch')
  check.checked = !recipe.disabledPacks?.includes(i)
  check.onchange = () => {
    change(editPack(recipe, i, 'toggle'))
    input(check.id).focus()
  }
  const label = document.createElement('label')
  label.append(name, check)
  const toggle = document.createElement('div')
  toggle.className = 'traits'
  toggle.append(label)
  const credit = document.createElement('p')
  credit.textContent = [pack.author, pack.source, pack.license].join(' · ')
  if (i === 0) credit.id = 'credits'
  const actions = document.createElement('div')
  actions.className = 'pack-actions'
  function command(text: string, run: () => void) {
    const button = document.createElement('button')
    button.textContent = text
    button.onclick = run
    actions.append(button)
    return button
  }
  if (n > 1)
    for (const dir of ['up', 'down'] as const) {
      const destination = i + (dir === 'up' ? -1 : 1)
      const move = command('', () => {
        change(editPack(recipe, i, dir))
        input('enabled-' + destination).focus()
        notice(pack.name + ' moved to position ' + (destination + 1))
      })
      move.disabled = destination < 0 || destination >= n
      move.className = 'move'
      move.title = 'Move ' + pack.name + ' ' + dir
      move.setAttribute('aria-label', move.title)
      move.append(icon(dir === 'up' ? 'left' : 'right'))
    }
  if (canEdit(pack)) command('Edit', () => startPart(pack)).disabled = !check.checked
  command('Save pack', () => savePack(pack))
  command('Remove', () => {
    change(editPack(recipe, i, 'remove'))
    const focus = get('enabled-' + Math.min(i, n - 2)) ?? get('import-pack')
    focus.focus()
    notice(pack.name + ' removed')
  })
  row.append(toggle, credit, actions)
  return row
}
let lastPacks: WorkshopPack[] = []
let lastDisabled: Recipe['disabledPacks']
listeners.push(() => {
  const packs = packsFor(recipe)
  const index = packs.findIndex((p) => p === editing)
  if (index < 0 || recipe.disabledPacks?.includes(index)) editing = undefined
  get('part-editor').hidden = !editing
  if (editing) for (const refresh of fieldUpdates) refresh(editing.parts[0])
  makerText()
  get('pack-summary').hidden = !packs.length
  get('save-stack').hidden = packs.length < 2
  get('stack-title').textContent = 'Packs · ' + packs.length
  get('pack-label').textContent = packs.length
    ? packs.map((p) => p.name).join(' · ')
    : 'Browse packs or open one from your device'
  get('pack-credit').textContent = creditForPacks(recipe)
  if (
    lastDisabled === recipe.disabledPacks &&
    lastPacks.length === packs.length &&
    lastPacks.every((p, i) => p === packs[i])
  )
    return
  lastPacks = packs
  lastDisabled = recipe.disabledPacks
  get('stack').replaceChildren(...packs.map((p, i) => packRow(p, i, packs.length)))
})

const measures = {
  height: ['Height', 'body-shape'],
  build: ['Build', 'body-shape'],
  shoulders: ['Shoulders', 'body-shape'],
  hips: ['Hips', 'body-shape'],
  headSize: ['Head size', 'head-shape'],
  eyeSize: ['Eye size', 'head-shape'],
  earSize: ['Ear size', 'head-shape'],
  age: ['Age', 'face-shape'],
  faceWidth: ['Face width', 'face-shape'],
  jaw: [faceDials.jaw, 'face-shape'],
  noseSize: [faceDials.noseSize, 'face-shape'],
  eyeTilt: [faceDials.eyeTilt, 'face-shape'],
  lipSize: [faceDials.lipSize, 'face-shape'],
  browArch: [faceDials.browArch, 'face-shape'],
  clothMotion: ['Clothing motion', 'cloth-motion'],
  hairMotion: ['Hair motion', 'hair-motion'],
}
const paints = {
  skin: ['Skin or fur', 'Coat', 'Plumage'],
  iris: ['Eyes', 'Eyes', 'Eyes'],
  hairColor: ['Hair or wrap', 'Mane', 'Crest'],
  top: ['Top', 'Collar', 'Wings'],
  bottom: ['Bottom', 'Medallion', 'Wing tips'],
  shoes: ['Shoes', 'Socks', 'Talons'],
  accent: ['Accent', 'Trim', 'Trim'],
}
function field(key: keyof typeof measures | keyof typeof paints, label: string, group: string) {
  const slider = group !== 'paints'
  const wrapper = document.createElement('label')
  const control = document.createElement('input')
  control.setAttribute('aria-label', label)
  control.type = slider ? 'range' : 'color'
  control.id = 'control-' + key
  const value = document.createElement('span')
  const motion = key === 'hairMotion' || key === 'clothMotion'
  if (slider) {
    control.min = motion ? '0' : '-100'
    control.max = '100'
    wrapper.append(label, value, control)
  } else {
    wrapper.append(control, value)
  }
  control.oninput = () =>
    change({ ...recipe, [key]: slider ? control.valueAsNumber : control.value }, key)
  control.onchange = control.onblur = () => {
    pendingControl = ''
  }
  listeners.push(() => {
    const current = recipe[key] ?? (key === 'hairMotion' ? 65 : 0)
    control.value = String(current)
    if (slider) {
      if (key === 'age') control.min = recipe.portrait ? '0' : '-100'
      value.textContent = motion ? current + '%' : (Number(current) > 0 ? '+' : '') + current
      wrapper.hidden = (key === 'hips' || key === 'shoulders') && isCreature(recipe.family)
    } else {
      const name =
        paints[key as keyof typeof paints][
          hasWings(recipe.family) ? 2 : isCreature(recipe.family) ? 1 : 0
        ]
      const real = recipe.portrait
      wrapper.hidden = !!real && ['skin', 'bottom', 'accent'].includes(key)
      const text =
        real && key === 'top' ? 'Outfit tint' : real && key === 'hairColor' ? 'Hair' : name
      value.textContent = text
      control.setAttribute('aria-label', text)
    }
  })
  get(group).append(wrapper)
}
for (const key of Object.keys(measures) as (keyof typeof measures)[])
  field(key, measures[key][0], measures[key][1])
for (const key of Object.keys(paints) as (keyof typeof paints)[])
  field(key, paints[key][0], 'paints')
for (const skin of [
  '#42241f',
  '#673822',
  '#925235',
  '#bb784e',
  '#c89166',
  '#dc9c77',
  '#edbc98',
  '#f6d1ad',
]) {
  const button = choose(
    'skin',
    'Skin tone ' + skin,
    () => recipe.skin.toLowerCase() === skin,
    () => change({ ...recipe, skin }),
  )
  button.style.setProperty('--tint', skin)
  button.append(document.createElement('i'))
}
const palettes = {
  Lagoon: ['#237678', '#233752', '#ffbc47'],
  Berry: ['#874d78', '#412e54', '#f6c7b2'],
  Sunset: ['#ec9252', '#4a364e', '#feeea0'],
  Alpine: ['#a9c5ca', '#1f4d52', '#faf0dc'],
}
for (const [name, [top, bottom, accent]] of Object.entries(palettes)) {
  const button = choose(
    'palettes',
    name,
    () => recipe.top === top && recipe.bottom === bottom && recipe.accent === accent,
    () => change({ ...recipe, top, bottom, accent }),
  )
  button.title = name
  for (const color of [top, bottom, accent]) {
    const swatch = document.createElement('i')
    swatch.style.background = color
    button.append(swatch)
  }
}
const tabs = [...document.querySelectorAll<HTMLButtonElement>('#tabs button')]
function showTab(tab: HTMLButtonElement) {
  tabs.forEach((button) => {
    button.setAttribute('aria-selected', String(button === tab))
    button.tabIndex = button === tab ? 0 : -1
    get(button.getAttribute('aria-controls')!).hidden = button !== tab
  })
}
tabs.forEach((tab) => {
  tab.onclick = () => {
    showTab(tab)
    if (recipe.portrait) {
      if (
        ['head-tab', 'details-tab', 'colors-tab'].includes(tab.id) &&
        get('portrait').getAttribute('aria-pressed') !== 'true'
      )
        get('portrait').click()
      if (tab.id === 'shape-tab') get('reset').click()
    }
    if (matchMedia('(max-width:760px)').matches) {
      // Keep the tab labels and the new panel just below the sticky preview.
      const preview = matchMedia('(max-height:570px)').matches ? 0 : get('viewer').offsetHeight
      window.scrollBy(0, get('tabs').getBoundingClientRect().top - preview - 5)
    }
  }
  tab.onkeydown = (e) => {
    if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    const available = tabs.filter((button) => !button.hidden)
    const index = available.indexOf(tab)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? available.length - 1
          : (index + available.length + (e.key === 'ArrowLeft' ? -1 : 1)) % available.length
    available[next].focus()
    available[next].click()
  }
})
const pose = get<HTMLSelectElement>('pose')
const expression = get<HTMLSelectElement>('expression')
const fly = pose.querySelector<HTMLOptionElement>('[value="fly"]')!
const rest = pose.querySelector<HTMLOptionElement>('[value="rest"]')!
const wave = pose.querySelector<HTMLOptionElement>('[value="wave"]')!
const walk = pose.querySelector<HTMLOptionElement>('[value="walk"]')!
function previewPose() {
  get('wings').setAttribute('aria-pressed', String(pose.value === 'fly'))
  view?.pose(pose.value as Pose, expression.value as Expression)
}
get('wings').onclick = () => {
  pose.value = pose.value === 'fly' ? 'idle' : 'fly'
  previewPose()
}
listeners.push(() => {
  const { family, hair } = recipe
  const creature = isCreature(family)
  const human = family === 'person' || family === 'elf'
  const griffin = hasWings(family)
  const hasHair = recipe.portrait
    ? recipe.portrait.cut !== 'none'
    : hair !== 'none' && hair !== 'wrap'
  get('live-export').hidden =
    creature || (!recipe.portrait && !recipe.clothMotion && (recipe.hairMotion === 0 || !hasHair))
  get('live-info').textContent = recipe.portrait
    ? 'Recorded folds for playback and live clothing in supported apps. Hair springs need VRMC_springBone.'
    : 'Motion clips with spring-driven hair and hems. Requires a viewer with VRMC_springBone support.'
  for (const id of ['wardrobe', 'head-tab', 'details-tab', 'packs-tab', 'mobility'])
    get(id).hidden = creature
  get('cloth-record').hidden =
    get('cloth-html').hidden =
    get('voice-label').hidden =
      creature || !recipe.clothMotion
  if (recipe.portrait) {
    get('cloth-html').hidden = get('voice-label').hidden = false
  }
  get('vrm').hidden = usesOwnMotion(recipe)
  get('format-note').hidden = !get('vrm').hidden
  get('regalia').hidden = !creature
  get('wings').hidden = !griffin
  const detailed = !!recipe.portrait
  get('face-start').hidden = get('lab-open').hidden = !detailed
  if (detailed) get('cloth-record').hidden = false
  for (const id of ['ensembles', 'human-head', 'complexions']) get(id).hidden = !detailed
  for (const id of ['packs-tab', 'mobility', 'wardrobe', 'hair', 'hair-accessories', 'clips-group'])
    get(id).hidden = creature || detailed
  for (const id of ['palette-heading', 'palettes']) get(id).hidden = detailed
  if (tabs.some((button) => button.hidden && button.tabIndex === 0)) showTab(get('style-tab'))
  for (const id of ['facial', 'freckles-label', 'cosmetics', 'tones']) get(id).hidden = !human
  if (detailed) get('tones').hidden = true
  get('hair-motion').hidden = !hasHair
  get('palette-heading').textContent = creature ? 'Color palettes' : 'Outfit palettes'
  rest.textContent = usesOwnMotion(recipe) ? 'Rest' : 'T-pose'
  wave.textContent = creature ? 'Greet' : 'Wave'
  walk.textContent = recipe.seated ? 'Roll' : 'Walk'
  const motions = ['Idle', wave.textContent.toLowerCase(), walk.textContent.toLowerCase()]
  get('clips').textContent =
    motions.join(', ') + (griffin ? ', talk and fly clips' : ' and talk clips')
  if (griffin && !fly.isConnected) pose.insertBefore(fly, rest)
  if (!griffin && fly.isConnected) {
    if (fly.selected) {
      pose.value = 'idle'
      previewPose()
    }
    fly.remove()
  }
})
const canvas = document.querySelector('canvas')!
try {
  view = viewport(canvas, get('stage'), get('floor'), recipe)
  if (recipe.portrait) {
    get('portrait').setAttribute('aria-pressed', 'true')
    expression.value = 'neutral'
  }
  // Render one portrait per frame. A lost graphics context invalidates
  // in-progress thumbnails, so restore any pending work after recovery.
  const cards =
    location.hash === '#capture'
      ? []
      : [
          ...thumbnails,
          ...samples,
          ...collars,
          ...[...portraits, ...swatches].filter((card) => !card.image.getAttribute('src')),
        ]
  for (const { image } of cards) {
    const name = image
      .parentElement!.getAttribute('aria-label')!
      .toLowerCase()
      .replace(/[^a-z]+/g, '-')
    if (catalogImages['card-' + name]) image.src = catalogImages['card-' + name]
  }
  const pending = cards.filter(({ image }) => !image.getAttribute('src'))
  function next() {
    if (!view || canvas.getContext('webgl2')?.isContextLost()) return
    const card = pending[0]
    if (!card) return
    const data = view.thumbnail(card.design, 'collar' in card)
    if (!canvas.getContext('webgl2')?.isContextLost()) {
      card.image.src = data
      pending.shift()
      requestAnimationFrame(next)
    }
  }
  canvas.addEventListener('webglcontextlost', () => pending.splice(0, pending.length, ...cards))
  canvas.addEventListener('webglcontextrestored', () => {
    update()
    requestAnimationFrame(next)
  })
  requestAnimationFrame(() => requestAnimationFrame(next))
} catch (error) {
  console.error(error)
  notice('The live preview needs WebGL 2. Recipes and 3D exports are still available.', true)
  get('png').disabled = true
  get('wings').disabled = true
  for (const control of document.querySelectorAll<HTMLInputElement>('#viewer :is(select,button)')) {
    if (!control.closest('#history') && control.id !== 'shuffle') control.disabled = true
  }
}
function playLabel() {
  get('play').replaceChildren(icon(view?.playing ? 'pause' : 'play'))
  const label = view?.playing ? 'Pause motion' : 'Play motion'
  get('play').setAttribute('aria-label', label)
  get('play').title = label
}
get('play').onclick = () => {
  if (view) view.playing = !view.playing
  playLabel()
}
pose.onchange = expression.onchange = previewPose
get('left').onclick = () => view?.rotate(0.45)
get('right').onclick = () => view?.rotate(-0.45)
get('closer').onclick = () => view?.magnify(1.2)
get('further').onclick = () => view?.magnify(1 / 1.2)
get('portrait').onclick = get('reset').onclick = (event: MouseEvent) => {
  const portrait =
    event.currentTarget === get('portrait') &&
    get('portrait').getAttribute('aria-pressed') !== 'true'
  get('portrait').setAttribute('aria-pressed', String(portrait))
  view?.cameraMode(portrait ? 'portrait' : 'front')
}
playLabel()
update()
const voiceFile = input('voice-file'),
  player = get<HTMLAudioElement>('voice-audio')
const embed = input('voice-embed')
let voice: Awaited<ReturnType<typeof decodeVoice>> | undefined
function clearVoice() {
  player.pause()
  if (player.src) URL.revokeObjectURL(player.src)
  player.removeAttribute('src')
  player.load()
  voice = undefined
  embed.checked = false
  player.hidden = get('voice-clear').hidden = get('voice-save').hidden = true
  get('voice-info').textContent = ''
  view?.speech()
}
get('voice-clear').onclick = clearVoice
voiceFile.onchange = async () => {
  const file = voiceFile.files?.[0]
  voiceFile.value = ''
  if (!file) return
  clearVoice()
  voiceFile.disabled = get('export').disabled = true
  get('voice-info').textContent = 'Fitting speech locally…'
  try {
    voice = await decodeVoice(file)
    player.src = URL.createObjectURL(new Blob([voice.wav], { type: 'audio/wav' }))
    player.hidden = get('voice-clear').hidden = get('voice-save').hidden = false
    get('voice-info').textContent =
      'Play or scrub to preview the mouth shapes. Remove voice to resume expressions.'
    view?.speech(voice.timing, player)
  } catch (e) {
    get('voice-info').textContent = e instanceof Error ? e.message : 'Choose a local audio file.'
  } finally {
    voiceFile.disabled = get('export').disabled = false
  }
}
player.onseeked = player.onpause = () => {
  if (voice) view?.speech(voice.timing, player)
}
get('lab-open').onclick = () => openLab(false)
get('face-start').onclick = () => openLab(true)
function openLab(startFace: boolean) {
  player.pause()
  const wasPlaying = view?.playing
  if (view) view.playing = false
  launchLab(
    recipe,
    (next) => {
      change(next)
      if (!get('original-save').hidden) get('original-save').click()
    },
    download,
    () => {
      if (view && wasPlaying) view.playing = true
    },
    startFace,
  )
}
if (
  window.parent !== window &&
  location.hash === '#customize' &&
  /^https?:\/\//.test(location.origin)
) {
  window.addEventListener('message', function fromStudio(event) {
    if (
      event.source !== window.parent ||
      event.origin !== location.origin ||
      event.data?.type !== 'edit-original' ||
      !isRecipe(event.data.recipe)
    )
      return
    window.removeEventListener('message', fromStudio)
    if (event.data.recipe.portrait) startingDesign.set(event.data.recipe, event.data.recipe)
    change(event.data.recipe)
    if (recipe.portrait) collection('humans')
    get('original-save').hidden = false
    get('original-save').onclick = () =>
      window.parent.postMessage({ type: 'save-original', recipe }, location.origin)
    if (event.data.lab && recipe.portrait) {
      get(event.data.lab === 'face' ? 'face-start' : 'lab-open').click()
      return
    }
    get<HTMLDetailsElement>('speech').open = true
    get('speech').scrollIntoView({ block: 'center' })
    if (!recipe.portrait) get('portrait').click()
  })
  window.parent.postMessage({ type: 'workshop-ready' }, location.origin)
}
let wasPlaying = false
photoMode((enabled) => {
  if (!view) return
  if (enabled) player.pause()
  if (enabled) wasPlaying = view.playing
  view.playing = enabled ? false : wasPlaying
  playLabel()
}, download)

let resumeOnClose = false
get('export').onclick = () => {
  player.pause()
  // The covered preview and the export otherwise compete to simulate the same garment.
  resumeOnClose = !!view?.playing
  if (view) view.playing = false
  get('authorship').hidden = true
  get('export-status').textContent = ''
  dialog.showModal()
}
get('close').onclick = () => {
  if (!busy) dialog.close()
}
get('vrm').onclick = () => {
  get('authorship').hidden = false
  input('author').focus()
}
const access = get<HTMLSelectElement>('permissions')
for (const [key, label] of Object.entries(permissions)) access.add(new Option(label, key))
const explain = () => {
  get('usage').textContent =
    access.value === 'personal'
      ? 'No redistribution or modifications.'
      : 'Allows others to modify and redistribute this character.'
}
access.onchange = explain
dialog.addEventListener('close', () => {
  if (view && resumeOnClose) view.playing = true
  resumeOnClose = false
  access.value = 'personal'
  explain()
})
explain()
input('author').onkeydown = (e) => {
  if (e.key === 'Enter') get('vrm-save').click()
}
let busy = false
async function save(kind: 'rig' | 'live' | 'html' | 'record' | 'animated' | 'vrm' | 'png') {
  if (busy) return
  const author = input('author').value.trim()
  if (kind === 'vrm' && !author) {
    get('export-status').textContent = 'Enter a creator name to include in the file.'
    input('author').focus()
    return
  }
  busy = true
  for (const button of dialog.querySelectorAll('button')) button.disabled = true
  get('export-status').textContent = 'Preparing file…'
  const design = recipe
  try {
    if (kind === 'png') {
      if (!view) throw new Error('Preview unavailable.')
      view.rebuild(design)
      download(await view.capture(), design.family + '.png')
    } else if (kind === 'vrm') {
      const { exportVrm } = await import('../src/vrm')
      download(
        new Blob([await exportVrm(design, author, access.value as VrmAccess)], {
          type: 'model/gltf-binary',
        }),
        design.family + '.vrm',
      )
    } else if (kind === 'html') {
      const bytes = await exportGlb(design, 'live', voice?.timing)
      download(
        livePage(bytes, embed.checked ? voice?.wav : undefined),
        design.family + '-live.html',
      )
      embed.checked = false
    } else if (kind === 'record') {
      const source = createAvatar(design)
      try {
        source.animations = animationClips(source)
        const request = pose.value === 'walk' && design.seated ? 'Roll' : title(pose.value)
        const selected = voice
          ? bindVoiceClip(source, voice.timing, source.animations[0])
          : (source.animations.find((c) => c.name === request) ?? source.animations[0])
        const bytes = await recordedGlb(
          source,
          selected,
          4,
          async (fraction) => {
            get('export-status').textContent =
              'Recording ' + selected.name + ' · ' + Math.floor(100 * fraction) + '%'
            await new Promise((resolve) => setTimeout(resolve, 0))
          },
          creditForPacks(design),
        )
        download(
          new Blob([bytes], { type: 'model/gltf-binary' }),
          design.family + '-' + selected.name + '-cloth.glb',
        )
      } finally {
        disposeAvatar(source)
      }
    } else {
      const bytes = await exportGlb(
        design,
        kind === 'live' ? 'portable' : kind === 'animated',
        voice?.timing,
      )
      download(
        new Blob([bytes], { type: 'model/gltf-binary' }),
        design.family + '-' + kind + '.glb',
      )
    }
    dialog.close()
  } catch (error) {
    console.error(error)
    get('export-status').textContent =
      'Could not export this design. Try saving the recipe and reopening it.'
  } finally {
    busy = false
    for (const button of dialog.querySelectorAll('button'))
      button.disabled = button.id === 'png' && !view
  }
}
dialog.oncancel = (e) => {
  if (busy) e.preventDefault()
}
get('cloth-html').onclick = () => void save('html')
get('cloth-record').onclick = () => void save('record')
get('live-export').onclick = () => void save('live')
get('rig').onclick = () => void save('rig')
get('animated').onclick = () => void save('animated')
get('vrm-save').onclick = () => void save('vrm')
get('png').onclick = () => void save('png')
