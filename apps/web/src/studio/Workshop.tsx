import { useEffect, useState, useRef } from 'react'
import { animalId, type AnimalId, detectFacialTier } from '@ci-avatar/core'
import { headRequests, importHeads, localHeads } from '@ci-avatar/core/services/studio'
import { Download, FileScan, Import } from 'lucide-react'
import type { Job } from './prepare'
import { CANNOT_SAVE } from '../lib/saveFile'
import { canExportStudioFile, download, downloadFile } from './guides'
import { inspect, issues, pawCount } from './inspect'

const message = (error: unknown) => (error instanceof Error ? error.message : 'Cannot read these files.')
type Rig = { source: string; slots: string[]; tier: string; channels: number; shapes: number; direct?: number }
function speechSummary(shapes: number, direct = 0) {
  if (!shapes) return 'No speech controls detected. Add visemes or an expression map for lip movement.'
  const count = shapes === direct ? 'speech shapes mapped' : 'speech cues supported'
  return `${shapes} of 15 ${count}. ${direct} direct · ${shapes - direct} approximated.`
}
function describeAnimal(slots: string[], id?: AnimalId) {
  const label = id === 'maine-coon' || id === 'labrador-retriever' ? 'paws' : 'feet'
  const jaw = slots.includes('jaw') ? 'Jaw joint detected.' : 'No jaw joint detected.'
  return `Animal rig · ${pawCount(slots)} of 4 ${label} mapped. ${jaw}`
}
function describe(slots: string[]) {
  const missing = issues(slots)
  return (
    slots.length +
    ' upper-body slots. ' +
    (missing.length
      ? 'Check bindings for ' + missing.join(', ') + '.'
      : 'Head, torso, arms and hands detected.')
  )
}
function motions(head: Awaited<ReturnType<typeof importHeads>>[number]) {
  const n = head.data.count,
    w = n * 3
  let active = 0
  for (let i = 0; i < head.deltas.length; i += w)
    if (head.deltas.subarray(i, i + w).some((v) => v !== 0)) active++
  return n.toLocaleString() + ' splats · ' + active + ' active motion channels'
}
export function Checks({ source, rig, foundry }: { source: string; rig: Rig; foundry?: boolean }) {
  const [report, show] = useState('')
  const [file, set] = useState('')
  const match = source === rig.source
  const animal = animalId(source)
  useEffect(() => {
    show('')
    const files = headRequests.get(source)
    if (!files) return
    const ctrl = new AbortController()
    void Promise.all(
      files.map(async (url, i) => {
        const res = await fetch(url, { signal: ctrl.signal })
        if (!res.ok) throw Error()
        return new File([await res.blob()], i ? 'head.face' : 'head.splat')
      })
    )
      .then(importHeads)
      .then(([head]) => {
        if (!ctrl.signal.aborted) show(motions(head))
      })
      .catch(() => {
        if (!ctrl.signal.aborted) show('Cannot verify the motion pair.')
      })
    return () => ctrl.abort()
  }, [source])
  async function check(blob: File) {
    set('Reading file header…')
    try {
      const { names, slots, vrm, shapes, direct, quadruped } = await inspect(blob)
      if (quadruped) {
        set(describeAnimal(slots))
        return
      }
      set(
        describe(slots) +
          ' Face · ' +
          detectFacialTier(names, { isVRM: vrm }) +
          ' · ' +
          names.length +
          ' declared channels. ' +
          speechSummary(shapes, direct)
      )
    } catch (e) {
      set(message(e))
    }
  }
  return (
    <>
      <div className="as-review" aria-live="polite">
        <strong>Live rig</strong>
        <p>
          {match ? (animal ? describeAnimal(rig.slots, animal) : describe(rig.slots)) : 'Waiting for the body to load…'}
        </p>
        {headRequests.has(source) && <p>{report || 'Checking portrait motion…'}</p>}
        {match && foundry && (
          <>
            <p>Foundry V4 · Blink, smile, jaw and gaze</p>
            <p>15 speech cues move the lips and jaw. A compatible tongue mesh adds tongue motion.</p>
          </>
        )}
        {match && !animal && !foundry && !headRequests.has(source) && (
          <>
            <p>Face · {rig.tier} · {rig.channels} channels</p>
            <p>{speechSummary(rig.shapes, rig.direct)}</p>
          </>
        )}
        {match && !animal && !!issues(rig.slots).length && (
          <p>Map missing joints to humanoid bones in the source model, then re-export.</p>
        )}
      </div>
      <strong>Check another model</strong>
      <p>
        Inspect the embedded skeleton and expression names locally. Confirm motion and fit in the viewer
        separately.
      </p>
      <label className="as-upload">
        <FileScan size={18} />
        Inspect GLB or VRM
        <input
          type="file"
          accept=".glb,.vrm"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void check(f)
          }}
        />
      </label>
      {file && <p role="status">{file}</p>}
    </>
  )
}
const input = {
  photo: 'Use portrait.jpg or portrait.png. Center the head in a square crop, eyes 43% down, lips 67% down.',
  scan: 'Use scan.ply with a cropped head facing +Z, Y up. Supply RGB points or Gaussian splats.',
  lam: 'Use head.zip containing a packed LAM head and its expression data.'
}
export function Workshop({ onSelect }: { onSelect: (s: string) => void }) {
  const [source, choose] = useState<keyof typeof input>('photo')
  const [consent, allow] = useState(false)
  const [light, balance] = useState(55)
  const [tint, match] = useState(false)
  const [neck, color] = useState('#be9075')
  const [result, show] = useState('')
  const [error, fail] = useState(false)
  const [building, wait] = useState(false)
  const canExport = canExportStudioFile()
  const active = useRef<Worker | null>(null)
  useEffect(
    () => () => {
      active.current?.terminate()
    },
    []
  )
  const job: Job = {
    version: 1,
    name: 'guide',
    source,
    consent,
    lighting: light / 100,
    ...(tint ? { neck } : {})
  }
  function bundle(file: File) {
    if (!consent || active.current) return
    const end = (error?: string) => {
      active.current?.terminate()
      active.current = null
      wait(false)
      fail(!!error)
      show(error || 'Unpack portrait-job.zip into a private folder and run the worker there.')
    }
    try {
      const worker = new Worker(new URL('./prepare.worker.ts', import.meta.url), { type: 'module' })
      active.current = worker
      wait(true)
      fail(false)
      show('Packaging locally…')
      worker.onmessage = async (event) => {
        if (event.data.error) return end(event.data.error)
        try {
          const saved = await downloadFile('portrait-job.zip', event.data.file)
          end(saved ? undefined : 'Export cancelled.')
        } catch (e) {
          end(message(e))
        }
      }
      worker.onerror = () => end('Try downloading only the settings and add the source manually.')
      worker.postMessage({ file, job })
    } catch {
      end('This browser cannot package a source. Use the settings download.')
    }
  }
  async function settings() {
    try {
      const saved = await download('job.json', job)
      fail(false)
      show(saved ? '' : 'Export cancelled.')
    } catch (e) {
      fail(true)
      show(message(e))
    }
  }
  async function load(files: File[]) {
    try {
      if (files.length !== 2) throw Error('Select one matching .splat and .face pair.')
      const heads = await importHeads(files)
      if (localHeads.get().length >= 8)
        throw Error('This session already has eight portraits. Start a fresh session to load more.')
      localHeads.set([...localHeads.get(), ...heads])
      onSelect(heads[0].source)
      fail(false)
      show(motions(heads[0]))
    } catch (e) {
      fail(true)
      show(message(e))
    }
  }
  return (
    <>
      <h2>Build a portrait</h2>
      {!canExport && <p>{CANNOT_SAVE}</p>}
      <div className="as-actions">
        {(['photo', 'scan', 'lam'] as const).map((s, i) => (
          <button
            key={s}
            aria-pressed={s === source}
            onClick={() => {
              choose(s)
              allow(false)
            }}
          >
            {['Photo', 'Scan', 'LAM'][i]}
          </button>
        ))}
      </div>
      <p>
        {input[source]}{' '}
        {source !== 'lam' &&
          'The worker estimates facial motion. ' +
            (source === 'photo' ? 'A single photo creates a curved frontal portrait.' : '')}
      </p>
      <label>
        Balance lighting · {light}%
        <input type="range" min="0" max="100" value={light} onChange={(e) => balance(+e.target.value)} />
      </label>
      <label className="as-option">
        <input type="checkbox" checked={tint} onChange={(e) => match(e.target.checked)} />
        Match the neckline to a body color
      </label>
      {tint && (
        <label>
          Neck color
          <input type="color" value={neck} onChange={(e) => color(e.target.value)} />
        </label>
      )}
      <label className="as-option">
        <input type="checkbox" checked={consent} onChange={(e) => allow(e.target.checked)} />I have permission
        to process this likeness and source.
      </label>
      <label className="as-upload" aria-disabled={!canExport || !consent || building}>
        <Download size={17} />
        Choose source &amp; save job ZIP
        <input
          type="file"
          disabled={!canExport || !consent || building}
          accept={source === 'photo' ? '.jpg,.jpeg,.png' : source === 'scan' ? '.ply' : '.zip'}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) bundle(f)
          }}
        />
      </label>
      <p>
        The ZIP includes your original file and its metadata. Keep it private. Open the folder locally to run
        the worker.
      </p>
      <button className="as-next" disabled={!canExport || !consent || building} onClick={settings}>
        <Download size={17} />
        Download worker settings
      </button>
      <details>
        <summary>Run the offline worker</summary>
        <p>
          Put job.json and the source in INPUT_DIR. With the worker dependencies installed, run this from the
          project folder.
        </p>
        <code>python3 -IB scripts/gsplat/studio_worker.py build INPUT_DIR OUTPUT_DIR</code>
        <p>
          Check report.json in OUTPUT_DIR. Select guide.splat and guide.face together below. Your portrait stays
          on this device.
        </p>
      </details>
      <label className="as-upload">
        <Import size={17} />
        Preview a finished pair
        <input
          type="file"
          multiple
          accept=".face,.splat"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (files.length) void load(files)
          }}
        />
      </label>
      {result && <p role={error ? 'alert' : 'status'}>{result}</p>}
    </>
  )
}
