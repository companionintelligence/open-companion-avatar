import { people, isCreature, usesOwnMotion, type VrmAccess } from '@ci-avatar/creator/recipes'
import { standaloneCloth } from './standaloneCloth'
import { ScanPerformance } from './ScanPerformance'
import { ReviewAngles } from './ReviewAngles'
import { ClothEngines } from './ClothEngines'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Shuffle,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useModal } from '../common/useModal'
import { rememberRig } from './sessionRig'
import type { inspectRig } from './importRig'
import { Scan360 } from './Scan360'
import { PhotoFit } from './PhotoFit'
import { GenerateMotion } from './GenerateMotion'
import type { TakeReview } from './takeReview'
import type { Performance } from './motionInference'
import { WorkshopPicker, WorkshopExport, type WorkshopFile } from './Workshop'
import { Controls } from './Controls'
import { Reference } from './Reference'
import {
  fromRecipe,
  importDesign,
  panels,
  shuffle,
  start,
  validName,
  type Design,
  type Panel,
} from './design'
import { deleteAvatar, saveAvatar, type SavedAvatar } from './library'
import { createPreview, type Pose } from './preview'
import './studio.css'

type Props = {
  saved?: SavedAvatar
  recipe?: Parameters<typeof fromRecipe>[0]
  embedded?: boolean
  onClose: () => void
  onUse: (source?: string) => void
}

function download(file: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export default function Studio({ saved, recipe, embedded, onClose, onUse }: Props) {
  const dialog = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const modelInput = useRef<HTMLInputElement>(null)
  const clipInput = useRef<HTMLInputElement>(null)
  const [rig, setRig] = useState<Awaited<ReturnType<typeof inspectRig>>>()
  const name = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLDivElement>(null)
  const preview = useRef<ReturnType<typeof createPreview>>(undefined)
  const [review, setReview] = useState<TakeReview>()
  const [panel, setPanel] = useState<Panel>('Profile')
  const [photo, setPhoto] = useState('')
  const [history, setHistory] = useState({
    entries: [saved?.design ?? fromRecipe(recipe ?? people[0].recipe)],
    at: 0,
  })
  const design = history.entries[history.at]
  const customMotion = !rig && usesOwnMotion(design.workshop)
  const creature = !rig && isCreature(design.workshop?.family)
  const [pose, setPose] = useState<Pose>(() => ({
    view: 'Face',
    action: 'Idle',
    expression: 'Neutral',
    yaw: 0,
    paused: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  }))
  const [fitting, setFitting] = useState(false)
  const [speaking, speak] = useState(false)
  const [baking, setBaking] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [remove, confirm] = useState(false)
  const [error, fail] = useState('')
  const [notice, report] = useState({
    message: 'Fitting avatar…',
    error: false,
  })
  useModal(dialog, onClose)

  useEffect(() => {
    try {
      const stage = createPreview(
        canvas.current!,
        (message, error = false) => report({ message, error }),
        () => {
          setPose((p) => {
            if (!p.remaining) return p
            const [action, ...rest] = p.remaining
            return {
              ...p,
              action: action ?? 'Idle',
              remaining: action ? rest : undefined,
            }
          })
        },
        setReview,
      )
      preview.current = stage
      return () => {
        stage.dispose()
        preview.current = undefined
      }
    } catch {
      report({
        message: '3D preview needs WebGL 2. You can still edit and download the design.',
        error: true,
      })
    }
  }, [])
  useEffect(() => {
    void preview.current?.update(design, exporting ? { ...pose, paused: true } : pose)
  }, [design, pose, exporting])
  useEffect(() => {
    preview.current?.stopVoice()
    speak(false)
  }, [design.voice, panel])
  const poseAs = (patch: Partial<Pose>) => {
    if ((patch.action || (patch.expression && !rig?.scan)) && speaking) {
      preview.current?.stopVoice()
      speak(false)
    }
    setPose((p) => ({
      ...p,
      take: patch.action ? patch.take : p.take,
      generated: patch.action ? patch.generated : p.generated,
      remaining: patch.action ? patch.remaining : p.remaining,
      ...patch,
    }))
  }
  const choosePanel = (next: Panel) => {
    setPanel(next)
    if (form.current) form.current.scrollTop = 0
    poseAs({
      view: next === 'Outfit' || next === 'Profile' ? 'Body' : 'Face',
      action: 'Idle',
      expression: 'Neutral',
      yaw: 0,
    })
  }
  // A drag or a run of typing is one undo step, even when it emits dozens of input events.
  const group = useRef<{ field: string; last: number }>(undefined)
  const edit = (change: Partial<Design>, continuous = false) => {
    fail('')
    const field =
      continuous && change.workshop
        ? 'workshop.' +
          (Object.keys(change.workshop) as (keyof typeof change.workshop)[]).find(
            (key) => change.workshop?.[key] !== design.workshop?.[key],
          )
        : Object.keys(change)[0]
    const last = performance.now()
    const merge = continuous && group.current?.field === field && last - group.current.last < 750
    group.current = continuous ? { field, last } : undefined
    setHistory(({ entries, at }) => {
      const keep = entries.slice(Math.max(0, at - 79), merge ? at : at + 1)
      return {
        entries: [...keep, { ...entries[at], ...change }],
        at: keep.length,
      }
    })
  }
  const shift = (by: number) => {
    fail('')
    group.current = undefined
    setHistory((h) => ({ ...h, at: h.at + by }))
  }
  const checked = () => {
    if (validName(design.name)) return { ...design, name: design.name.trim() }
    choosePanel('Profile')
    requestAnimationFrame(() => name.current?.focus())
    fail('Choose a name with letters or numbers, up to 32 characters.')
  }
  const save = (copy: boolean) => {
    const clean = checked()
    if (!clean) return
    try {
      const source = saveAvatar(
        clean,
        preview.current?.portrait(),
        copy ? undefined : saved?.source,
      )
      onUse(source)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save on this device.')
    }
  }
  const openModel = async (file: File) => {
    fail('')
    setFitting(true)
    try {
      const { inspectRig } = await import('./importRig')
      const imported = await inspectRig(file)
      if (!dialog.current) return
      if (imported.workshop && usesOwnMotion(imported.workshop)) {
        edit(fromRecipe(imported.workshop, design))
        setPhoto('')
        choosePanel('Profile')
        poseAs({ yaw: 38 })
        return
      }
      setRig(imported)
      choosePanel('Motion')
      poseAs({
        rig: file,
        faceTake: undefined,
        coverage: false,
        splats: true,
        gaze: 0,
        take: imported.hasTake ? 'embedded' : undefined,
        action: 'Idle',
        view: 'Body',
        paused: false,
      })
    } catch (e) {
      fail(
        e instanceof Error && !(e instanceof SyntaxError)
          ? e.message
          : 'Choose a self-contained Avatar studio GLB.',
      )
    } finally {
      setFitting(false)
    }
  }
  const returnToDesign = () => {
    fail('')
    setRig(undefined)
    choosePanel('Profile')
    poseAs({
      rig: undefined,
      coverage: false,
      faceTake: undefined,
      gaze: 0,
      view: 'Body',
      action: 'Idle',
    })
  }
  const downloadWorkshop = async (format: WorkshopFile, author = '', access?: VrmAccess) => {
    const recipe = design.workshop
    if (!recipe || exporting) return
    fail('')
    setExporting(true)
    try {
      // Pretty-printing triangle arrays can push a valid 128 KiB pack past the offline recipe limit.
      const data =
        format === 'json'
          ? JSON.stringify(recipe, null, recipe.pack ? undefined : 2)
          : format === 'vrm'
            ? await (await import('@ci-avatar/creator/vrm')).exportVrm(recipe, author, access)
            : await (
                await import('@ci-avatar/creator')
              ).exportGlb(recipe, format === 'live' ? 'portable' : true)
      if (dialog.current)
        download(
          new Blob([data], {
            type: format === 'json' ? 'application/json' : 'model/gltf-binary',
          }),
          recipe.family + (format === 'live' ? '-live.glb' : '.' + format),
        )
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not export this character.')
    } finally {
      setExporting(false)
    }
  }
  const downloadModel = async (
    motion?: Performance | File | 'cloth' | 'face',
    format: 'live' | 'baked' | 'compact' | 'html' = 'live',
  ) => {
    const portable = format === 'compact' ? 'compact' : format !== 'baked'
    const clean = rig ? { ...design, name: 'Avatar' } : checked()
    if (!clean || exporting) return
    fail('')
    setExporting(true)
    setBaking(0)
    try {
      const { exportModel, exportTake } = await import('./exportModel')
      const progress = (fraction: number) => {
        if (!dialog.current) throw new Error('Editor closed')
        setBaking(fraction)
      }
      let model: Blob
      if (motion === 'face') {
        if (!rig || !pose.faceTake) return
        model = await exportTake(rig.file, undefined, progress, portable, pose.faceTake)
      } else if (rig && !motion) model = rig.file
      else if (rig && motion && motion !== 'cloth')
        model = await exportTake(rig.file, motion, progress, portable, pose.faceTake)
      else if (motion instanceof File) return
      else model = await exportModel(clean, motion, progress, portable)
      const file = format === 'html' ? await standaloneCloth(model) : model
      if (dialog.current) {
        let suffix = '.glb'
        if (format === 'compact') suffix = motion === 'face' ? '-face-compact.glb' : '-compact.glb'
        else if (motion === 'face') suffix = '-face.glb'
        else if (format === 'html') suffix = '-live.html'
        else if (motion && portable) suffix = '-live.glb'
        else if (motion) suffix = motion === 'cloth' ? '-cloth.glb' : '-motion.glb'
        download(file, clean.name + suffix)
      }
    } catch (error) {
      fail(
        motion instanceof File
          ? error instanceof RangeError
            ? error.message
            : 'Could not record this motion. Choose a compatible animated GLB.'
          : format === 'html'
            ? 'Could not package the offline page. Try Download live GLB.'
            : 'Could not build the 3D model. Try downloading the design instead.',
      )
    } finally {
      setExporting(false)
    }
  }
  const hear = () => {
    fail('')
    if (speaking) {
      preview.current?.stopVoice()
      speak(false)
    } else if (preview.current) {
      poseAs({
        view: 'Face',
        expression: rig?.scan ? pose.expression : 'Neutral',
        action: 'Talk',
        yaw: 0,
      })
      speak(true)
      preview.current.hear(design.voice, (error) => {
        speak(false)
        if (error) fail('Could not play the voice sample.')
      })
    } else fail('The voice preview needs the 3D view.')
  }
  const drag = useRef<{ x: number; yaw: number }>(undefined)
  return createPortal(
    <div
      className="studio-shade"
      onKeyDown={(e) => {
        // A portal still bubbles to the gallery's keyboard handler.
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          if (remove) confirm(false)
          else onClose()
        }
      }}
    >
      <div
        ref={dialog}
        className="avatar-studio"
        role="dialog"
        aria-modal="true"
        aria-label={embedded ? 'Avatar Workshop' : 'Avatar studio'}
        tabIndex={-1}
      >
        <header>
          <h2>{embedded ? 'Avatar Workshop' : 'Avatar studio'}</h2>
          {rig ? (
            <button type="button" onClick={returnToDesign} disabled={exporting}>
              <ChevronLeft />
              Back to design
            </button>
          ) : (
            <>
              <button
                type="button"
                aria-label="Undo"
                title="Undo"
                disabled={fitting || !history.at}
                onClick={() => shift(-1)}
              >
                <Undo2 />
              </button>
              <button
                type="button"
                aria-label="Redo"
                title="Redo"
                disabled={fitting || history.at === history.entries.length - 1}
                onClick={() => shift(1)}
              >
                <Redo2 />
              </button>
              <button
                type="button"
                aria-label="Reset design"
                title="Reset design"
                disabled={fitting}
                onClick={() =>
                  edit(
                    saved?.design ??
                      (recipe
                        ? fromRecipe(recipe)
                        : design.workshop?.portrait
                          ? fromRecipe(people[0].recipe)
                          : start),
                  )
                }
              >
                <RotateCcw />
              </button>
              <button
                type="button"
                aria-label="Shuffle appearance"
                title="Shuffle appearance"
                disabled={fitting}
                onClick={() => edit(shuffle(design))}
              >
                <Shuffle />
                <span>Shuffle</span>
              </button>
            </>
          )}
          <button type="button" aria-label="Close studio" onClick={onClose}>
            <X />
          </button>
        </header>
        <div className="studio-work">
          <div className="studio-booth" data-view={pose.view}>
            <canvas
              ref={canvas}
              aria-label="Avatar preview. Drag to turn or use the rotation buttons."
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { x: e.clientX, yaw: pose.yaw }
              }}
              onPointerMove={(e) => {
                if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
                  poseAs({
                    yaw: drag.current.yaw + (drag.current.x - e.clientX) * 0.65,
                  })
              }}
              onLostPointerCapture={() => {
                drag.current = undefined
              }}
            />
            <div className="studio-view">
              {(rig?.scan || (panel === 'Motion' && pose.generated)
                ? (['Face', 'Body', 'Left hand', 'Right hand'] as const)
                : (['Face', 'Body'] as const)
              ).map((view) => (
                <button
                  type="button"
                  aria-label={view + ' view'}
                  key={view}
                  aria-pressed={pose.view === view}
                  onClick={() =>
                    poseAs({
                      view,
                      yaw: view === 'Left hand' ? 35 : view === 'Right hand' ? -35 : pose.yaw,
                    })
                  }
                >
                  {view}
                </button>
              ))}
            </div>
            {!rig && photo && pose.view === 'Face' && (
              <img className="studio-pin" src={photo} alt="" />
            )}
            {notice.message && (
              <span className="studio-status" role={notice.error ? 'alert' : 'status'}>
                {notice.message}
              </span>
            )}
            <div className="studio-orbit">
              <button
                type="button"
                aria-label="Turn left"
                onClick={() => poseAs({ yaw: pose.yaw - 45 })}
              >
                <ChevronLeft />
              </button>
              <button type="button" aria-label="Front view" onClick={() => poseAs({ yaw: 0 })}>
                Front
              </button>
              <button
                type="button"
                aria-label="Turn right"
                onClick={() => poseAs({ yaw: pose.yaw + 45 })}
              >
                <ChevronRight />
              </button>
              <button
                type="button"
                aria-label={pose.paused ? 'Play motion' : 'Pause motion'}
                onClick={() => poseAs({ paused: !pose.paused })}
              >
                {pose.paused ? <Play /> : <Pause />}
              </button>
            </div>
          </div>
          <div className="studio-edit">
            {rig ? (
              <div className="studio-rig-name">Motion · {rig.file.name}</div>
            ) : (
              <div className="studio-panels" role="group" aria-label="Customize" inert={fitting}>
                {panels.map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={panel === key}
                    onClick={() => choosePanel(key)}
                  >
                    {creature && key === 'Hair'
                      ? 'Mane'
                      : creature && key === 'Outfit'
                        ? 'Colors'
                        : key}
                  </button>
                ))}
              </div>
            )}
            <div className="studio-scroll" ref={form}>
              {rig && (
                <section className="studio-tool" aria-label="Imported rig">
                  {rig.workshop && (
                    <>
                      <button
                        className="studio-hear"
                        type="button"
                        onClick={() => {
                          if (!rig.workshop) return
                          returnToDesign()
                          edit(fromRecipe(rig.workshop, design))
                          setPhoto('')
                        }}
                      >
                        Edit Workshop character
                      </button>
                      <p>
                        Rebuilds the character from the embedded recipe. Imported animation and
                        external edits stay in the original file.
                      </p>
                    </>
                  )}
                  {rig.scan && (
                    <>
                      <strong>360° scan · {rig.scan.views} views</strong>
                      <p>
                        {rig.scan.closeups > 1
                          ? rig.scan.closeups + ' face close-ups matched. '
                          : rig.scan.closeup
                            ? 'Face close-up applied. '
                            : ''}
                        {rig.scan.faceViews > 1
                          ? 'Face depth from ' + rig.scan.faceViews + ' angles.'
                          : rig.scan.facialDepth
                            ? 'Includes measured facial depth.'
                            : 'Face detail comes from the photos.'}{' '}
                        {rig.scan.hands === 2
                          ? 'Both hands have jointed fingers. '
                          : rig.scan.hands === 1
                            ? 'One hand has jointed fingers. '
                            : 'Finger detail could not be resolved. '}
                        {rig.scan.strands
                          ? rig.scan.strands.toLocaleString() + ' individual hair strands. '
                          : rig.scan.hair
                            ? 'Added hair detail from multiple views. '
                            : ''}
                        {rig.scan.detailViews
                          ? 'High-resolution detail from ' + rig.scan.detailViews + ' views. '
                          : ''}
                        Save the GLB to reopen this scan after closing the tab.
                      </p>
                      <ScanPerformance
                        scan={rig.scan}
                        pose={pose}
                        play={poseAs}
                        download={() => void downloadModel('face')}
                        compact={rig.live ? () => void downloadModel('face', 'compact') : undefined}
                        exporting={exporting}
                      />
                      {rig.scan.viewChecks && (
                        <ReviewAngles
                          checks={rig.scan.viewChecks}
                          inspect={(yaw) => poseAs({ view: 'Body', yaw, paused: true })}
                        />
                      )}
                    </>
                  )}
                  <div className="studio-choices">
                    {rig.scan && (
                      <>
                        <button type="button" onClick={() => download(rig.file, rig.file.name)}>
                          <Download />
                          Download scan GLB
                        </button>
                        {rig.live && (
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => void downloadModel(undefined, 'html')}
                          >
                            <Download /> Download scan HTML
                          </button>
                        )}
                      </>
                    )}
                    {rig.hasTake && (
                      <button
                        type="button"
                        aria-pressed={pose.take === 'embedded'}
                        onClick={() =>
                          poseAs({
                            action: 'Idle',
                            take: 'embedded',
                            paused: false,
                            view: 'Body',
                          })
                        }
                      >
                        Play embedded motion
                      </button>
                    )}
                    <button type="button" onClick={() => clipInput.current?.click()}>
                      <Upload />
                      Load animation GLB
                    </button>
                    <input
                      ref={clipInput}
                      hidden
                      type="file"
                      accept=".glb,model/gltf-binary"
                      aria-label="Animation GLB"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file)
                          poseAs({
                            action: 'Idle',
                            take: file,
                            paused: false,
                            view: 'Body',
                          })
                      }}
                    />
                  </div>
                  <p>
                    {rig.live
                      ? 'Cloth follows each move with self-collision within each garment and contact between garments.'
                      : 'This file has cloth turned off.'}{' '}
                    Choose another motion, generate one below or try a built-in move. This avatar
                    stays in this tab.
                  </p>
                  {rig.live && <ClothEngines />}
                  {pose.take instanceof File && (
                    <>
                      <p className="studio-filename">Animation · {pose.take.name}</p>
                      {rig.live && (
                        <>
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => {
                              if (pose.take instanceof File) void downloadModel(pose.take, 'baked')
                            }}
                          >
                            <Download /> Record animation and cloth to GLB
                          </button>
                          <button
                            type="button"
                            disabled={exporting}
                            onClick={() => {
                              if (pose.take instanceof File) void downloadModel(pose.take, 'compact')
                            }}
                          >
                            <Download /> Record compact GLB
                          </button>
                          <p>
                            Record the first compatible clip, up to two minutes. Both files replay
                            folds with animated morph targets. Compact uses up to eight shapes per
                            garment. Record again for a different motion.
                          </p>
                        </>
                      )}
                    </>
                  )}
                </section>
              )}
              {panel === 'Profile' && (
                <div inert={fitting || exporting}>
                  <WorkshopPicker
                    open={openModel}
                    current={design.workshop}
                    select={(recipe) => {
                      edit(
                        recipe
                          ? fromRecipe(recipe, design)
                          : {
                              workshop: undefined,
                              ...(creature || design.workshop?.portrait
                                ? { fabric: 'Cotton' as const }
                                : {}),
                            },
                      )
                      setPhoto('')
                      choosePanel('Profile')
                      if (recipe?.portrait) poseAs({ view: 'Face', yaw: -13 })
                      if (isCreature(recipe?.family)) poseAs({ yaw: 38 })
                    }}
                  />
                </div>
              )}
              {panel === 'Profile' && !design.workshop && (
                <PhotoFit
                  design={design}
                  busy={fitting}
                  setBusy={setFitting}
                  inspect={(yaw) => poseAs({ view: 'Body', yaw })}
                  apply={(d) => {
                    edit(d)
                    poseAs({
                      action: 'Idle',
                      view: d.fit?.body ? 'Body' : 'Face',
                      expression: 'Neutral',
                      yaw: 0,
                    })
                  }}
                />
              )}
              {panel === 'Profile' && !design.workshop && (
                <Scan360 busy={fitting} setBusy={setFitting} open={openModel} />
              )}
              {panel === 'Profile' && (
                <section className="studio-tool" aria-label="Open avatar">
                  <input
                    ref={modelInput}
                    hidden
                    type="file"
                    accept=".glb,model/gltf-binary"
                    aria-label="Avatar GLB"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) void openModel(file)
                    }}
                  />
                  <button
                    type="button"
                    className="studio-hear"
                    disabled={fitting || exporting}
                    onClick={() => modelInput.current?.click()}
                  >
                    <Upload />
                    Open Studio GLB
                  </button>
                  <p>
                    Open humanoids for motion and cloth. Seated and four-legged Workshop files
                    rebuild from their recipe without imported animation.
                  </p>
                </section>
              )}
              {!customMotion && (
                <GenerateMotion
                  review={review}
                  inspect={({ view, at }) => {
                    preview.current?.seek(at)
                    poseAs({
                      paused: true,
                      view,
                      yaw: view === 'Body' ? 0 : view === 'Left hand' ? 35 : -35,
                    })
                  }}
                  scanHands={rig?.scan?.hands}
                  live={rig ? rig.live : design.fabric !== 'Off'}
                  visible={panel === 'Motion'}
                  play={poseAs}
                  active={pose.generated}
                  download={downloadModel}
                  exporting={exporting}
                />
              )}
              <div inert={fitting}>
                <Controls
                  {...{ panel, design, edit, pose, poseAs, speaking, hear }}
                  nameField={name}
                />
                {panel === 'Outfit' && !customMotion && design.fabric !== 'Off' && (
                  <section className="studio-tool" aria-label="Cloth export">
                    <button
                      type="button"
                      className="studio-hear"
                      disabled={exporting}
                      onClick={() => void downloadModel('cloth', 'baked')}
                    >
                      <Download />
                      Download cloth test GLB
                    </button>
                    <button
                      type="button"
                      className="studio-hear"
                      disabled={exporting}
                      onClick={() => void downloadModel('cloth', 'compact')}
                    >
                      <Download /> Download compact cloth test GLB
                    </button>
                    <button
                      type="button"
                      className="studio-hear"
                      disabled={exporting}
                      onClick={() => void downloadModel('cloth', 'live')}
                    >
                      <Download /> Download live GLB
                    </button>
                    <button
                      type="button"
                      className="studio-hear"
                      disabled={exporting}
                      onClick={() => void downloadModel('cloth', 'html')}
                    >
                      <Download /> Download live HTML
                    </button>
                    <p>
                      The cloth test records four seconds of folds with self-collision. Choose
                      compact for up to eight shapes per garment. Both recordings need animated
                      morph targets. Live GLB needs a compatible solver for new motion. Live HTML
                      runs the simulation offline.
                    </p>
                  </section>
                )}
                {panel === 'Profile' && design.workshop && (
                  <WorkshopExport
                    human={!!design.workshop.portrait}
                    seated={design.workshop.seated}
                    family={design.workshop.family}
                    busy={exporting}
                    save={downloadWorkshop}
                  />
                )}
                {!rig && !design.workshop && (
                  <Reference edit={edit} photo={photo} setPhoto={setPhoto} />
                )}
              </div>
              <p>
                {(rig ? rig.workshop : design.workshop) ? (
                  'Workshop builds models locally. Human models use CC0 MakeHuman data. Third-party clips keep their own terms.'
                ) : rig?.scan ? (
                  'This GLB contains your likeness and captured clothing. Keep it private unless you choose to share it.'
                ) : (
                  <>
                    {!rig &&
                      'The 3D model is a rigged GLB in its rest pose. Use Motion for an animated export. '}
                    For noncommercial use. Models adapted from Ready Player Me · CC BY-NC 4.0. A
                    photo fit includes your likeness. Manual references stay out of both files.
                  </>
                )}
              </p>
              {!rig && saved && (
                <button type="button" className="studio-delete" onClick={() => confirm(true)}>
                  <Trash2 />
                  Delete avatar
                </button>
              )}
            </div>
          </div>
        </div>
        {error ? (
          <p className="studio-error" role="alert">
            {error}
          </p>
        ) : (
          exporting && (
            <p className="studio-progress" role="status">
              {baking > 0 && baking < 1
                ? 'Baking clothing… ' + Math.round(baking * 100) + '%'
                : 'Preparing your GLB…'}{' '}
              Keep the studio open.
            </p>
          )
        )}
        <footer inert={fitting}>
          {rig ? (
            <>
              <span>Imported GLB · This tab only</span>
              <div className="studio-space" />
              <button
                type="button"
                className="studio-save"
                disabled={exporting || !!notice.message}
                onClick={() => onUse(rememberRig(rig.file, rig.face))}
              >
                <Check /> Use in this tab
              </button>
            </>
          ) : remove && saved ? (
            <>
              <span>Delete {saved.design.name} from this device?</span>
              <button type="button" onClick={() => confirm(false)}>
                Keep
              </button>
              <button
                type="button"
                className="studio-delete"
                onClick={() => {
                  try {
                    deleteAvatar(saved.source)
                    onUse()
                  } catch {
                    fail('Could not delete this avatar.')
                    confirm(false)
                  }
                }}
              >
                Delete
              </button>
            </>
          ) : (
            <>
              <input
                type="file"
                hidden
                ref={input}
                accept="application/json,.json"
                aria-label="Design file"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  try {
                    edit(await importDesign(file))
                    choosePanel('Profile')
                  } catch {
                    fail('Choose an Avatar studio design file (.json) up to 4 MB.')
                  }
                }}
              />
              <button
                type="button"
                aria-label="Import design"
                title="Import design"
                onClick={() => input.current?.click()}
              >
                <Upload />
                <span>Import</span>
              </button>
              <button
                type="button"
                aria-label="Download design"
                title="Download design"
                onClick={() => {
                  const data = checked()
                  if (data)
                    download(
                      new Blob([JSON.stringify(data, null, 2)], {
                        type: 'application/json',
                      }),
                      data.name + '.companion.json',
                    )
                }}
              >
                <Download />
                <span>Design</span>
              </button>
              <button
                type="button"
                aria-label="Download 3D model"
                title={
                  design.workshop
                    ? 'Download Studio GLB in its rest pose'
                    : 'Download 3D model (.glb) · CC BY-NC 4.0'
                }
                onClick={() => void downloadModel()}
                disabled={exporting}
              >
                <Box />
                <span>3D model</span>
              </button>
              <div className="studio-space" />
              {saved && (
                <button
                  type="button"
                  disabled={!!notice.message && !notice.error}
                  onClick={() => save(true)}
                >
                  Save copy
                </button>
              )}
              <button
                type="button"
                className="studio-save"
                disabled={!!notice.message && !notice.error}
                onClick={() => save(false)}
              >
                <Check />
                {saved ? 'Save changes' : embedded ? 'Save to Studio' : 'Save & use'}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  )
}
