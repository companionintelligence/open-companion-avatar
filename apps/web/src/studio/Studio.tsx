import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Recipe } from '@ci-avatar/creator/recipes'
import { useSimpleStore } from '@hexafield/simple-store/react'
import {
  AudioLines,
  Check,
  ChevronLeft,
  CircleStop,
  Copy,
  Download,
  FolderOpen,
  Hand,
  Import,
  Library,
  PawPrint,
  PersonStanding,
  Pencil,
  UserRoundPlus,
  Play,
  ScanFace,
  ScanLine,
  Search,
  Trash2,
  Users,
  Waypoints,
  WandSparkles
} from 'lucide-react'
import {
  direct,
  animalId,
  isAnimalAvatar,
  sceneFor,
  PersonalitySettingsState,
  PERSONALITY_OPTIONS,
  StageState,
  useBack
} from '@ci-avatar/core'
import {
  AvatarState,
  commandsFor,
  StudioPerformance,
  commitRigSelection,
  designs,
  isLocalRig,
  latestModel,
  savedAvatar,
  type SavedAvatar,
  StudioRig,
  StudioPortrait,
  TURNTABLE_RIG,
  hearVoice,
  portraitOf,
  type Performance
} from '@ci-avatar/core/services/studio'
import {
  base,
  initial,
  perform,
  saved,
  start,
  store,
  download,
  parseLocalGuide,
  selectionFor,
  type LocalGuide
} from './guides'
import { bodies, looks, portablePack, readPackFile, readShelf, type Pack, type Body } from './format'
import { Checks, Workshop } from './Workshop'
import { CreateYourself } from './CreateYourself'
import { FoundryPanel } from './portrait/Panel'
import type { Overlay } from './portrait/controller'
import { awaitingPortrait } from './portrait/device'
import { WORKSHOP_RIG } from './privateModel'
import './studio.css'

const DesignEditor = lazy(() => import('@ci-avatar/core/components/studio'))

type Crop = 'full' | 'head' | 'upper'
type Props = {
  close: () => void
  stop: () => void
  speaking: boolean
  voiceMode: string
  onPreview: (p: Performance) => void
  detail: boolean
  setDetail: (detail: boolean) => void
  crop: Crop
  setCrop: (c: Crop) => void
}
const tabs = [
  ['look', 'Character', Users],
  ['voice', 'Voice', AudioLines],
  ['check', 'Audition', ScanLine],
  ['build', 'Capture', WandSparkles],
  ['library', 'Library', Library]
] as const
type Tab = (typeof tabs)[number][0]
function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="as-heading">
      <h2>{title}</h2>
      {children}
    </div>
  )
}
function sourceFor(id: Body) {
  return base(id).source
}
function printError(error: unknown) {
  return error instanceof Error ? error.message : 'Could not complete that action.'
}
const labelLight = { studio: 'Studio', warm_amber: 'Amber', cool_azure: 'Daylight', clean_white: 'White' }
const updateModel = (source: string) =>
  AvatarState.set((prev) => ({ ...prev, selectedModel: source, failedModel: null }))
const cached = () => {
  try {
    return saved()
  } catch {
    return null
  }
}
export default function Studio({
  close,
  stop,
  speaking,
  voiceMode,
  onPreview,
  crop,
  setCrop,
  detail,
  setDetail
}: Props) {
  const [before] = useState(() => ({
    avatar: AvatarState.get(),
    portrait: StudioPortrait.get().current as Overlay | undefined,
    manner: PersonalitySettingsState.get(),
    role: StudioPerformance.get().current
  }))
  const [priorControls] = useState(() => before.portrait && { ...before.portrait.controls })
  const [launchSaved] = useState(
    () => awaitingPortrait() && !before.portrait && !selectionFor(before.avatar.selectedModel)
  )
  const [draft, setDraft] = useState(() => initial(launchSaved ? sourceFor('june') : before.avatar.selectedModel, before.role))
  const [tab, go] = useState<Tab>(launchSaved ? 'build' : 'look')
  const [feedback, say] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [items, saveItems] = useState(cached)
  const [index, setIndex] = useState<number | null>(() => {
    const match = items?.findIndex((p) => JSON.stringify(p) === JSON.stringify(draft)) ?? -1
    return match >= 0 ? match : null
  })
  const [query, search] = useState('')
  const [directory, show] = useState<Pack[]>([])
  const [unavailable, setUnavailable] = useState(false)
  const [deleting, askDelete] = useState<number | null>(null)
  const [review, setReview] = useState(false)
  const [loadingHead, setLoadingHead] = useState(false)
  const [capture, mode] = useState<'portrait' | 'turn' | 'foundry'>(launchSaved ? 'foundry' : 'portrait')
  const [local, setLocal] = useState(() => selectionFor(before.avatar.selectedModel))
  const [personal] = useSimpleStore(designs)
  const [editor, edit] = useState<{ saved?: SavedAvatar; recipe?: Recipe }>()
  const [embedded, setEmbedded] = useState<Recipe>()
  const linked = draft.workshop ? savedAvatar(draft.workshop) : undefined
  const design = !local && linked ? linked : undefined
  const human = design?.design.workshop
  const privateBody = !!local && (local.startsWith('blob:') || isLocalRig(local))
  const activeUrl = useRef<string | undefined>(undefined)
  function releasePreview() {
    if (activeUrl.current) URL.revokeObjectURL(activeUrl.current.split('#')[0])
    activeUrl.current = undefined
    setEmbedded(undefined)
  }
  function tryModel(url: string, message: string, recipe?: Recipe) {
    replacePortrait()
    releasePreview()
    activeUrl.current = url
    setEmbedded(recipe)
    change('check')
    setLocal(url)
    setCrop('upper')
    notice(message)
  }
  useEffect(() => () => releasePreview(), [])
  const [avatar] = useSimpleStore(AvatarState)
  const [stage] = useSimpleStore(StageState)
  const [rig] = useSimpleStore(StudioRig)
  const [view, setView] = useState<'all' | 'neural' | 'animals' | 'outfits'>('all')
  const body = base(draft.body)
  const role = useMemo(() => {
    const next = perform(draft)
    if (local) next.character.source = local
    return next
  }, [draft, local])
  const source = local ?? role.character.source
  const [overlay] = useSimpleStore(StudioPortrait)
  const portrait = overlay.current?.source === source ? (overlay.current as Overlay) : undefined
  function replacePortrait(next?: Overlay) {
    const previous = StudioPortrait.get().current
    if (previous === next) return
    StudioPortrait.set({ current: next })
    if (previous !== before.portrait) previous?.release()
  }
  function foundry() {
    mode('foundry')
    change('build')
    setCrop('head')
  }
  const animal = animalId(source)
  const room = commandsFor(sceneFor('datacenter-1970s').stage, { ...stage, animal })
  const grab = room.show.find((item) => item.id.startsWith(stage.carrying ? 'place-' : 'grab-'))
  const point = room.show.find((item) => item.id.startsWith('show-'))
  const panel = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLButtonElement>(null)
  const job = useRef(0)
  const notice = (text: string, bad = false) => {
    say(text)
    setInvalid(bad)
    if (bad && panel.current) panel.current.scrollTop = 0
  }
  function change(tab: Tab) {
    go(tab)
    notice('')
    askDelete(null)
    search('')
    if (panel.current) panel.current.scrollTop = 0
  }
  function tryAction(action: () => void) {
    try {
      action()
    } catch (e) {
      notice(printError(e), true)
    }
  }
  function patch(p: Partial<Pack>) {
    setDraft((old) => ({ ...old, ...p }))
    notice('')
  }
  function open(p: LocalGuide, i: number | null = null, external = false) {
    const removed = p.workshop && !savedAvatar(p.workshop)
    if (removed) {
      // Keep an orphaned guide's text and voice editable. No deleted appearance
      // is used for preview or included in a subsequent pack.
      p = { ...p }
      delete p.workshop
    }
    replacePortrait()
    releasePreview()
    setDraft(p)
    setLocal(undefined)
    setIndex(i)
    setReview(external)
    change('look')
    if (removed) {
      notice('Design removed. Choose a new appearance before saving this guide.', true)
      return
    }
    notice(
      external
        ? 'Review the role, speaking direction and voice before using this pack.'
        : 'Editing ' + p.name + '.'
    )
  }
  function selectDesign(selected?: string) {
    edit(undefined)
    if (!selected && editor?.saved !== linked) {
      notice('Design removed from this browser.')
      return
    }
    replacePortrait()
    releasePreview()
    if (!selected) {
      choose(draft.body)
      return
    }
    if (isLocalRig(selected)) {
      setLocal(selected)
    } else {
      const next = savedAvatar(selected)
      if (!next) return
      setLocal(undefined)
      setDraft((old) => ({
        ...old,
        workshop: next.source,
        name: old.name === body.name || old.name === design?.design.name ? next.design.name : old.name,
        role: old.role === body.role || old.role === design?.design.role ? next.design.role : old.role
      }))
    }
    setCrop('upper')
    change('look')
    notice(
      isLocalRig(selected)
        ? 'Previewing this file in this tab.'
        : 'Design linked. Save your guide to keep its voice and role with this design.'
    )
  }
  function choose(id: Body) {
    replacePortrait()
    releasePreview()
    setLocal(undefined)
    setDraft((old) => {
      const next = { ...old }
      delete next.workshop
      return next
    })
    const seed = start(id)
    const previous = start(draft.body)
    // Selecting another model should keep authored text and deliberate voice choices.
    patch({
      body: id,
      outfit: 0,
      ...Object.fromEntries(
        (['name', 'role', 'direction', 'example', 'voice'] as const)
          .filter((k) => draft[k] === previous[k])
          .map((k) => [k, seed[k]])
      )
    })
  }
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const ctrl = new AbortController()
    void fetch('/studio/catalog.json', { cache: 'no-store', credentials: 'same-origin', signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw Error()
        const raw = await res.text()
        if (raw.length > 400000) throw Error()
        show(readShelf(JSON.parse(raw)))
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setUnavailable(true)
      })
    return () => ctrl.abort()
  }, [])
  useEffect(() => {
    onPreview(role)
  }, [role, onPreview])
  useEffect(() => {
    PersonalitySettingsState.set({ selected: draft.manner })
  }, [draft.manner])
  useEffect(() => {
    updateModel(source)
  }, [source])
  useEffect(
    () => () => {
      job.current++
    },
    []
  )
  function leave(apply: boolean) {
    tryAction(() => {
      const chosen = apply ? perform(parseLocalGuide(draft)) : undefined
      if (local && chosen) {
        if (privateBody && rig.source !== local)
          throw Error('Wait for the local model to load before continuing.')
        chosen.character.source = local
      }
      if (apply && avatar.failedModel) throw Error('The preview could not load. Choose another guide.')
      if (apply && review) {
        change('look')
        throw Error('Check the settings below before using this guide.')
      }
      if (apply && portrait && portrait.getStatus() !== 'Attached')
        throw Error('Wait for the head to attach, or remove it before continuing.')
      const next = apply ? portrait : before.portrait
      if (!apply && next && priorControls) Object.assign(next.controls, priorControls)
      if (next) Object.assign(next.controls, { pose: 'Live', viseme: undefined })
      replacePortrait(next)
      if (next !== before.portrait) before.portrait?.release()
      job.current++
      stop()
      direct({ do: apply && privateBody ? 'home' : 'stop' })
      if (apply) {
        if (activeUrl.current === source) activeUrl.current = undefined
        if (before.avatar.selectedModel.startsWith('blob:') && before.avatar.selectedModel !== source)
          URL.revokeObjectURL(before.avatar.selectedModel.split('#')[0])
        StudioPerformance.set({ current: chosen })
        commitRigSelection(source)
        updateModel(source)
      } else {
        const original = latestModel(before.avatar.selectedModel, sourceFor('june'))
        AvatarState.set({ ...before.avatar, selectedModel: original })
        PersonalitySettingsState.set(before.manner)
      }
      close()
    })
  }
  useBack(true, () => leave(false))
  function save(copy = false) {
    tryAction(() => {
      if (review) throw Error('Review this pack in Character before saving it.')
      if (!items) throw Error('Storage is unavailable. Export a pack instead.')
      if (local || portrait) throw Error('Remove the local model before saving a guide. Keep the original files.')
      const p = parseLocalGuide(draft)
      const next = items.slice()
      const slot = copy || index === null ? next.length : index
      next[slot] = p
      saveItems(store(next, items))
      setIndex(slot)
      setDraft(p)
      change('library')
      notice('Saved ' + p.name + ' in this browser.')
    })
  }
  const remove = (i: number) =>
    tryAction(() => {
      if (!items) return
      saveItems(
        store(
          items.filter((_, j) => i !== j),
          items
        )
      )
      if (index !== null && index >= i) setIndex(index === i ? null : index - 1)
      askDelete(null)
      notice('Removed from this library.')
    })
  const packFile = async (p: Pack) => {
    try {
      if (!(await download('guide.companion.json', portablePack(p)))) notice('Export cancelled.')
    } catch (e) {
      notice(printError(e), true)
    }
  }
  const importFile = async (file: File) => {
    try {
      if (file.size > 8192) throw Error('Choose a Studio pack under 8 KB.')
      open(readPackFile(await file.text()), null, true)
    } catch (e) {
      notice(printError(e), true)
    }
  }
  const play = async () => {
    const ticket = ++job.current
    if (speaking) {
      stop()
      notice('')
      return
    }
    notice('Preparing a voice sample…')
    try {
      const ok = await hearVoice('Maybe Pam will bring five blue bowls. How many do we need?')
      if (ticket === job.current)
        notice(ok ? 'Sample played.' : 'No sound. Check the voice engine in Settings.', !ok)
    } catch {
      if (ticket === job.current) notice('Could not play this voice.', true)
    }
  }
  const renderList = (list: LocalGuide[], own: boolean) => {
    const filtered = list
      .map((p, i) => ({ p, i }))
      .filter(({ p }) =>
        [p.name, p.role, base(p.body).name].join(' ').toLowerCase().includes(query.toLowerCase().trim())
      )
    return filtered.length ? (
      filtered.map(({ p, i }) => (
        <div key={i} className="as-row">
          <button onClick={() => open(p, own ? i : null, !own)}>
            {p.workshop && !savedAvatar(p.workshop) ? (
              <UserRoundPlus size={18} />
            ) : (
              <img alt="" src={portraitOf(perform(p).character.source)} />
            )}
            <span>
              <strong>{p.name}</strong>
              <small>{p.workshop && !savedAvatar(p.workshop) ? 'Design removed' : p.role}</small>
            </span>
          </button>
          {own && (
            <>
              {!p.workshop && (
                <button title="Export" aria-label={'Export ' + p.name} onClick={() => packFile(p)}>
                  <Download size={17} />
                </button>
              )}
              {deleting === i ? (
                <button onClick={() => remove(i)}>Remove?</button>
              ) : (
                <button aria-label={'Remove ' + p.name} onClick={() => askDelete(i)}>
                  <Trash2 size={17} />
                </button>
              )}
            </>
          )}
        </div>
      ))
    ) : (
      <p>
        {query
          ? 'No matching guides.'
          : own
            ? 'Save your first guide here.'
            : unavailable
              ? 'Catalog unavailable. Your library still works.'
              : 'No published characters yet.'}
      </p>
    )
  }
  return (
    <section className="as-editor" data-studio="" aria-label="Companion Avatar Studio">
      {editor && (
        <Suspense fallback={<p role="status">Opening Workshop…</p>}>
          <DesignEditor embedded {...editor} onClose={() => edit(undefined)} onUse={selectDesign} />
        </Suspense>
      )}
      <header className="as-top">
        <button
          ref={title}
          className="as-back"
          onClick={() => leave(false)}
          aria-label="Close Studio without applying"
        >
          <ChevronLeft size={20} />
        </button>
        <h1>Avatar Studio</h1>
        <button id="studio-save" disabled={!!local || !!portrait} onClick={() => save()}>
          <FolderOpen size={16} />
          Save
        </button>
        <button id="studio-use" className="as-primary" disabled={loadingHead} onClick={() => leave(true)}>
          {portrait ? 'Use portrait' : privateBody ? 'Use model' : local ? 'Use portrait' : 'Use guide'}{' '}
          <Check size={16} />
        </button>
      </header>
      <div className="as-overlay">
        <div className="as-caption">
          <span>{privateBody ? 'Local model' : local ? 'Local portrait' : draft.name || body.name}</span>
          <small>{local || portrait ? 'Local portrait' : draft.role}</small>
        </div>
        <div className="as-camera" aria-label="Framing">
          {(
            [
              ['head', 'Face', ScanFace],
              ['upper', 'Portrait', Users],
              ['full', 'Full body', animal ? PawPrint : PersonStanding]
            ] as const
          ).map(([k, label, Icon]) => (
            <button key={k} aria-pressed={crop === k} onClick={() => setCrop(k)}>
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="as-panel">
        <nav aria-label="Studio tools">
          {tabs.map(([k, t, Icon]) => (
            <button key={k} data-tab={k} aria-pressed={tab === k} onClick={() => change(k)}>
              <Icon size={19} />
              {t}
            </button>
          ))}
        </nav>
        <div ref={panel} className="as-form">
          {feedback && (
            <div role={invalid ? 'alert' : 'status'} className="as-notice">
              {feedback}
            </div>
          )}
          {avatar.failedModel && (
            <div role="alert">The selected asset failed to load. This is a stand-in.</div>
          )}
          {tab === 'look' && (
            <>
              <div className="as-actions">
                <button className="as-next" data-workshop="" onClick={() => edit({})}>
                  <UserRoundPlus size={18} /> Create avatar
                </button>
                {(design || embedded) && (
                  <button data-edit-design="" onClick={() => edit({ saved: design, recipe: embedded })}>
                    <Pencil size={16} /> {embedded ? 'Edit a copy' : 'Edit design'}
                  </button>
                )}
              </div>
              {embedded && (
                <p>Editing rebuilds the embedded design. Imported animation stays in the original GLB.</p>
              )}
              <button
                className="as-next"
                onClick={() => {
                  mode('turn')
                  change('build')
                }}
              >
                <ScanFace size={18} />
                Create yourself
              </button>
              <button data-foundry-open="" className="as-next" onClick={foundry}>
                <ScanLine size={18} />
                Fit a 3D head
              </button>
              <Header title="Your guide">
                <button onClick={() => open(start('june'))}>New guide</button>
              </Header>
              <div className="as-fields">
                <label>
                  Name
                  <input
                    id="studio-name"
                    autoComplete="off"
                    maxLength={36}
                    value={draft.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                </label>
                <label>
                  Role
                  <input
                    maxLength={72}
                    value={draft.role}
                    onChange={(e) => patch({ role: e.target.value })}
                  />
                </label>
              </div>
              {review && (
                <div className="as-review">
                  <strong>Pack preview</strong>
                  <p>{draft.direction}</p>
                  <p>“{draft.example}”</p>
                  <p>
                    {base(draft.voice).name} · {draft.manner}
                  </p>
                  <button
                    onClick={() => {
                      setReview(false)
                      notice('Ready to use this guide.')
                    }}
                  >
                    I reviewed these settings
                  </button>
                </div>
              )}
              {local && (
                <button
                  onClick={() => {
                    replacePortrait()
                    setLocal(undefined)
                    releasePreview()
                  }}
                >
                  Return to library model
                </button>
              )}
              {!!personal.length && (
                <details open={!!design}>
                  <summary>My designs · {personal.length}</summary>
                  {personal.map((item) => (
                    <div className="as-row" key={item.source}>
                      <button
                        data-design=""
                        aria-pressed={item === design}
                        onClick={() => selectDesign(item.source)}
                      >
                        {item.portrait && <img alt="" src={item.portrait} />}
                        <span>
                          {item.design.name}
                          <small>{item.design.role}</small>
                        </span>
                        {item === design && <Check size={14} />}
                      </button>
                      <button aria-label={'Edit ' + item.design.name} onClick={() => edit({ saved: item })}>
                        <Pencil size={16} />
                      </button>
                    </div>
                  ))}
                </details>
              )}
              <div className="as-section">
                <strong>Appearance</strong>
                <select
                  aria-label="Filter appearances"
                  value={view}
                  onChange={(e) => setView(e.target.value as typeof view)}
                >
                  <option value="all">All guides</option>
                  <option value="neural">Neural heads</option>
                  <option value="animals">Animals</option>
                  <option value="outfits">With outfits</option>
                </select>
              </div>
              <div className="as-portraits">
                {bodies
                  .filter((id) => {
                    if (view === 'animals') return isAnimalAvatar(sourceFor(id))
                    if (view === 'neural') return id.startsWith('neural-')
                    if (view === 'outfits') return !!base(id).outfits
                    return true
                  })
                  .map((id) => (
                    <button
                      key={id}
                      data-body={id}
                      aria-pressed={!local && !design && draft.body === id}
                      onClick={() => choose(id)}
                    >
                      <img src={portraitOf(sourceFor(id))} alt="" />
                      <span>{base(id).name}</span>
                      {!local && !design && draft.body === id && <Check size={13} />}
                    </button>
                  ))}
              </div>
              {!local && !design && body.outfits && (
                <label>
                  Outfit
                  <select value={draft.outfit} onChange={(e) => patch({ outfit: Number(e.target.value) })}>
                    {body.outfits.map((o, i) => (
                      <option key={i} value={i}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <strong>Lighting</strong>
              <div className="as-lights">
                {looks.map((l) => (
                  <button
                    key={l}
                    data-light={l}
                    aria-pressed={draft.light === l}
                    onClick={() => patch({ light: l })}
                  >
                    <i />
                    {labelLight[l]}
                  </button>
                ))}
              </div>
              <button className="as-next" onClick={() => change('voice')}>
                <AudioLines size={18} />
                Voice and behavior
              </button>
            </>
          )}
          {tab === 'voice' && (
            <>
              <Header title="Voice & behavior" />
              <label>
                Voice preset
                <select value={draft.voice} onChange={(e) => patch({ voice: e.target.value as Body })}>
                  {bodies.map((k) => (
                    <option value={k} key={k}>
                      {base(k).name} · {base(k).voice.accent} · {base(k).voice.kokoro}
                    </option>
                  ))}
                </select>
              </label>
              <button className="as-next" onClick={play}>
                {speaking ? <CircleStop size={17} /> : <Play size={17} />}
                {speaking ? 'Stop' : 'Hear a sample'}
              </button>
              <p>
                Engine · {voiceMode}. Device voices use the closest available match. The sample uses a fixed
                line.
              </p>
              <label>
                Movement and tone
                <select
                  value={draft.manner}
                  onChange={(e) => patch({ manner: e.target.value as Pack['manner'] })}
                >
                  {PERSONALITY_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} · {m.description}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Speaking direction
                <textarea
                  maxLength={240}
                  rows={3}
                  value={draft.direction}
                  onChange={(e) => patch({ direction: e.target.value })}
                />
              </label>
              <label>
                Example for the library
                <textarea
                  rows={2}
                  maxLength={240}
                  value={draft.example}
                  onChange={(e) => patch({ example: e.target.value })}
                />
              </label>
              <p>
                When you use this guide, the name, role and direction go to your configured conversation
                model. Scripted tours keep their own lines.
              </p>
            </>
          )}
          {tab === 'check' && (
            <>
              <Header title="Audition">
                <button
                  aria-pressed={detail}
                  onClick={() => setDetail(!detail)}
                  title="Higher preview resolution for hair and fabric. Animation may slow down."
                >
                  Fine detail
                </button>
              </Header>
              <div className="as-actions">
                {animal ? (
                  <>
                    <button disabled={!stage.ready} onClick={() => direct({ do: 'face' })}>
                      Look at me
                    </button>
                    <button
                      disabled={!stage.ready}
                      onClick={() => direct({ do: 'turn', side: 'left', degrees: 50 })}
                    >
                      Turn
                    </button>
                  </>
                ) : (
                  <>
                    <button onClick={() => direct({ do: 'perform', move: 'wave' })} disabled={!stage.ready}>
                      <Hand size={17} />
                      Wave
                    </button>
                    <button
                      onClick={() => {
                        setCrop('full')
                        direct({ do: 'stroll' })
                      }}
                      disabled={!stage.ready}
                    >
                      <Waypoints size={17} />
                      Walk
                    </button>
                  </>
                )}
                <button
                  onClick={() => {
                    stop()
                    direct({ do: 'stop' })
                  }}
                >
                  <CircleStop size={17} />
                  Stop
                </button>
              </div>
              <div className="as-trials">
                {animal ? (
                  [...room.gestures, ...room.walk.filter(({ id }) => id === 'come')].map((move) => (
                    <button
                      key={move.id}
                      disabled={!stage.ready || stage.animal !== animal}
                      onClick={() => {
                        setCrop('full')
                        direct(move.actions)
                      }}
                    >
                      {move.label}
                    </button>
                  ))
                ) : (
                  <>
                    <button disabled={!stage.ready} onClick={() => direct({ do: 'face' })}>
                      Look at me
                    </button>
                    <button disabled={!stage.ready} onClick={() => direct({ do: 'feel', feeling: 'happy' })}>
                      Smile
                    </button>
                    <button
                      disabled={!stage.ready}
                      onClick={() => direct({ do: 'feel', feeling: 'surprised' })}
                    >
                      Surprise
                    </button>
                    <button
                      disabled={!stage.ready}
                      onClick={() => direct({ do: 'turn', side: 'left', degrees: 50 })}
                    >
                      Turn
                    </button>
                    <button
                      disabled={!stage.ready || !point}
                      title={point?.say}
                      onClick={() => {
                        setCrop('full')
                        if (point) direct(point.actions)
                      }}
                    >
                      Point
                    </button>
                    <button
                      disabled={!stage.ready || !grab}
                      title={grab?.say}
                      onClick={() => {
                        setCrop('full')
                        if (grab) direct(grab.actions)
                      }}
                    >
                      {stage.carrying ? 'Place' : 'Grab'}
                    </button>
                  </>
                )}
              </div>
              <p className="as-status" data-busy={stage.busy} role="status">
                {stage.ready ? stage.text || 'Ready for movement' : 'Preparing the scene…'}
              </p>
              <button className="as-next" onClick={play}>
                <Play size={17} />
                {speaking ? 'Stop sample' : 'Test mouth movement'}
              </button>
              <Checks source={source} rig={rig} foundry={!!portrait} />
            </>
          )}
          {tab === 'build' && (
            <>
              <div className="as-actions tt-modes">
                <button aria-pressed={capture === 'portrait'} onClick={() => mode('portrait')}>
                  Portrait files
                </button>
                <button aria-pressed={capture === 'turn'} onClick={() => mode('turn')}>
                  <ScanFace size={16} />
                  Create yourself
                </button>
                <button aria-pressed={capture === 'foundry'} onClick={foundry}>
                  Foundry
                </button>
              </div>
              {capture === 'foundry' ? (
                <FoundryPanel
                  key={source}
                  source={source}
                  overlay={portrait}
                  restore={launchSaved && draft.body === 'june' && !local && !design}
                  canPin={draft.body === 'june' && !local && !design}
                  supported={
                    local
                      ? local.endsWith(TURNTABLE_RIG) || local.endsWith(WORKSHOP_RIG)
                      : design
                        ? !!human?.portrait && !human.seated
                        : draft.body === 'june'
                  }
                  useJune={() => choose('june')}
                  onBusy={setLoadingHead}
                  setOverlay={replacePortrait}
                  play={play}
                  speaking={speaking}
                  wave={() => {
                    setCrop('upper')
                    direct({ do: 'perform', move: 'wave' })
                  }}
                />
              ) : capture === 'turn' ? (
                <CreateYourself audition={tryModel} />
              ) : (
                <Workshop
                  onSelect={(selected) => {
                    replacePortrait()
                    setCrop('upper')
                    releasePreview()
                    setLocal(selected)
                  }}
                />
              )}
            </>
          )}
          {tab === 'library' && (
            <>
              <Header title="Guide library">
                <button disabled={!!local || !!portrait} onClick={() => save(true)}>
                  <Copy size={16} />
                  Save a copy
                </button>
              </Header>
              <div className="as-actions">
                <button disabled={!!local || !!portrait || !!design} onClick={() => packFile(draft)}>
                  <Download size={16} />
                  Export pack
                </button>
                <label className="as-upload">
                  <Import size={16} />
                  Import pack
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void importFile(f)
                    }}
                  />
                </label>
              </div>
              {design && (
                <p>Designs stay in this browser. Use Edit design to export the avatar separately.</p>
              )}
              <label className="as-search">
                <Search size={17} />
                <input
                  type="search"
                  aria-label="Search library"
                  value={query}
                  placeholder="Find a guide or role"
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <strong>This browser</strong>
              {items ? (
                renderList(items, true)
              ) : (
                <p role="alert">Cannot read saved guides. Export your work before leaving.</p>
              )}
              <strong>Marketplace collection</strong>
              {renderList(directory, false)}
              <details>
                <summary>Publish a guide</summary>
                <p>
                  Export the pack and give it to your Marketplace operator for review. Published packs appear
                  here for everyone on that instance. The pack includes guide settings, built-in asset
                  references, fingerprints and usage notes. Review the text before sharing.
                </p>
              </details>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
