import {
  hasWings,
  isCreature,
  examplePacks,
  packsFor,
  editPack,
  samePack,
  stackFor,
  importPacks,
  outfitPack,
  withPack,
  permissions,
  type VrmAccess,
  families,
  originals,
  people,
  isRecipe,
  newCharacter,
  type Family,
  type Recipe,
} from '@ci-avatar/creator/recipes'
import { Camera, Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { downloadOrigin } from '../../services/downloads'

const portraits: Record<Family, string> = {
  person: new URL('./portraits/person.webp', import.meta.url).href,
  elf: new URL('./portraits/elf.webp', import.meta.url).href,
  fox: new URL('./portraits/fox.webp', import.meta.url).href,
  rabbit: new URL('./portraits/rabbit.webp', import.meta.url).href,
  bear: new URL('./portraits/bear.webp', import.meta.url).href,
  dragon: new URL('./portraits/dragon.webp', import.meta.url).href,
  stag: new URL('./portraits/stag.webp', import.meta.url).href,
  cat: new URL('./portraits/cat.webp', import.meta.url).href,
  wolf: new URL('./portraits/wolf.webp', import.meta.url).href,
  griffin: new URL('./portraits/griffin.webp', import.meta.url).href,
  robot: new URL('./portraits/robot.webp', import.meta.url).href,
}

const editorFile = '/assets/studio-v1/avatar-workshop.html'
function pagesParts() {
  return document.querySelector<HTMLMetaElement>('meta[name="workshop-parts"]')?.content
}

// Pages has a per-file limit. Each part is content-addressed and verified
// by the browser against the manifest delivered with this version of the app.
async function pagesEditor(parts: string, signal?: AbortSignal) {
  const buffers = await Promise.all(
    parts.split(' ').map(async (hash) => {
      if (!/^[A-Za-z0-9+/]{43}=$/.test(hash)) throw Error('Bad Workshop manifest')
      const key = hash.slice(0, -1).replaceAll('+', '-').replaceAll('/', '_')
      const response = await fetch('/assets/studio-v1/workshop-' + key + '.bin', {
        signal,
        mode: 'same-origin',
        redirect: 'error',
        integrity: 'sha256-' + hash,
      })
      if (!response.ok) throw Error('Missing Workshop component')
      return response.blob()
    }),
  )
  return new Blob(buffers, { type: 'text/html;charset=utf-8' })
}

/** What the phone app's editor does not carry a second copy of (scripts/phone-files.mjs). */
const hostFiles = [
  'vision_wasm_internal.wasm',
  'pose_landmarker_lite.task',
  'face_landmarker.task',
  'motion-0.bin',
  'motion-1.bin',
]
async function handOver(file: unknown, port?: MessagePort) {
  if (!port) return
  try {
    if (!hostFiles.includes(file as string)) throw Error('Not a Workshop file')
    const response = await fetch('/assets/studio-v1/' + file, { mode: 'same-origin' })
    if (!response.ok) throw Error('Missing ' + file)
    const bytes = await response.arrayBuffer()
    port.postMessage(bytes, [bytes])
  } catch {
    port.postMessage(null)
  }
}

function EditorDownload() {
  const website = downloadOrigin()
  return website ? (
    <a href={website + '/?studio=1'} target="_blank" rel="noopener noreferrer">
      Get the offline editor on the website
    </a>
  ) : (
    <EditorFile />
  )
}

function EditorFile() {
  const [message, setMessage] = useState('')
  const parts = pagesParts()
  const busy = useRef(false)
  return (
    <>
      <a
        href={parts ? '#download-workshop' : editorFile}
        download="Avatar-Workshop.html"
        onClick={async (event) => {
          if (!parts) return
          event.preventDefault()
          if (busy.current) return
          busy.current = true
          setMessage('Preparing the offline editor…')
          try {
            const link = document.createElement('a')
            link.download = 'Avatar-Workshop.html'
            link.href = URL.createObjectURL(await pagesEditor(parts))
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 30000)
            setMessage('')
          } catch {
            setMessage('Could not download the whole editor. Reload the page and try again.')
          } finally {
            busy.current = false
          }
        }}
      >
        Download offline editor
      </a>
      {message && <span role="status">{message}</span>}
    </>
  )
}

function CaptureWindow({
  open,
  close,
  design,
  lab,
  apply,
}: {
  open: (file: File) => void
  close: () => void
  design?: Recipe
  lab: boolean | 'face'
  apply: (recipe: Recipe) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const parts = pagesParts()
  const [src, setSrc] = useState<string | undefined>(parts ? undefined : editorFile)
  useEffect(() => {
    if (!parts) return
    const controller = new AbortController()
    let url: string | undefined
    void pagesEditor(parts, controller.signal)
      .then((html) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(html)
        setSrc(url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setSrc('')
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [parts])
  useEffect(() => {
    dialog.current?.showModal()
    function receive(e: MessageEvent) {
      if (
        !frame.current ||
        e.source !== frame.current.contentWindow ||
        e.origin !== location.origin
      )
        return
      if (e.data?.type === 'workshop-close') close()
      if (e.data?.type === 'workshop-file') void handOver(e.data.file, e.ports[0])
      if (design) {
        if (e.data?.type === 'workshop-ready')
          frame.current.contentWindow?.postMessage(
            { type: 'edit-original', recipe: design, lab },
            location.origin,
          )
        if (e.data?.type === 'save-original' && isRecipe(e.data.recipe)) {
          apply(e.data.recipe)
          close()
        }
        return
      }
      if (
        e.data?.type === 'workshop-photo' &&
        e.data.bytes instanceof ArrayBuffer &&
        e.data.bytes.byteLength <= 96 * 1024 ** 2
      ) {
        close()
        open(
          new File([e.data.bytes], 'Photo-avatar.glb', {
            type: 'model/gltf-binary',
          }),
        )
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [open, close, design, apply, lab])
  return (
    <dialog
      ref={dialog}
      aria-label={design ? 'Original character workshop' : 'Photo human creator'}
      className="studio-photo-modal"
      onCancel={close}
    >
      {src ? (
        <iframe
          ref={frame}
          src={src + '#' + (design ? 'customize' : 'capture')}
          title={design ? 'Local original character' : 'Local photo human'}
        />
      ) : (
        <p role="status">
          {src === undefined
            ? 'Opening the offline editor…'
            : 'Could not load Workshop. Return to Studio and reload the page.'}
        </p>
      )}
      <button type="button" className="studio-hear" onClick={close}>
        Return to Studio
      </button>
    </dialog>
  )
}
export function WorkshopPicker({
  current,
  select,
  open,
}: {
  current?: Recipe
  select: (recipe?: Recipe) => void
  open: (file: File) => void
}) {
  const [capture, show] = useState<'photo' | 'original' | 'lab' | 'face'>()
  const [collection, setCollection] = useState(current?.portrait ? 'humans' : 'families')
  return (
    <section className="studio-tool" aria-label="Avatar Workshop">
      <strong>Avatar Workshop</strong>
      {current?.portrait && (
        <button type="button" className="studio-hear" onClick={() => show('lab')}>
          Character lab
        </button>
      )}
      {current?.portrait && (
        <button type="button" className="studio-hear" onClick={() => show('face')}>
          Fit face from photos or video
        </button>
      )}
      <p>Choose a starting look. Edit the face, hair and outfit, or create from local photos.</p>
      <div className="studio-choices" role="group" aria-label="Character collection">
        <button
          type="button"
          aria-pressed={collection === 'humans'}
          onClick={() => setCollection('humans')}
        >
          Humans
        </button>
        <button
          type="button"
          aria-pressed={collection === 'families'}
          onClick={() => setCollection('families')}
        >
          Families &amp; photo
        </button>
        <button
          type="button"
          aria-pressed={collection === 'originals'}
          onClick={() => setCollection('originals')}
        >
          Originals
        </button>
      </div>
      {collection === 'humans' ? (
        <div
          className="studio-bases studio-workshop studio-humans"
          role="group"
          aria-label="Human characters"
        >
          {people.map(({ name, recipe }) => (
            <button
              type="button"
              key={name}
              aria-pressed={JSON.stringify(current) === JSON.stringify(recipe)}
              onClick={() => select({ ...recipe })}
            >
              <img
                width={360}
                height={360}
                alt=""
                src={
                  new URL(
                    `../../../../creator/demo/portraits/human-${name.toLowerCase()}.webp`,
                    import.meta.url,
                  ).href
                }
              />
              <span>{name}</span>
            </button>
          ))}
        </div>
      ) : collection === 'originals' ? (
        <div className="studio-bases studio-workshop" role="group" aria-label="Original characters">
          {originals.map(({ name, recipe }) => (
            <button
              key={name}
              type="button"
              aria-pressed={JSON.stringify(current) === JSON.stringify(recipe)}
              onClick={() => select({ ...recipe })}
            >
              <img
                width={320}
                height={224}
                alt=""
                src={
                  new URL(
                    `../../../../creator/demo/portraits/originals-${name.toLowerCase()}.webp`,
                    import.meta.url,
                  ).href
                }
              />
              <span>{name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="studio-bases studio-workshop">
          {families.map((family) => (
            <button
              type="button"
              key={family}
              aria-label={'Create ' + family + ' avatar'}
              aria-pressed={!current?.portrait && current?.family === family}
              onClick={() => {
                if (current?.portrait || current?.family !== family) select(newCharacter(family))
              }}
            >
              <img width={280} height={204} alt="" src={portraits[family]} />
              <span>{family[0].toUpperCase() + family.slice(1)}</span>
            </button>
          ))}
          <button
            type="button"
            aria-label="Create human from photos or video"
            onClick={() => show('photo')}
          >
            <Camera aria-hidden="true" />
            <span>Photo</span>
          </button>
        </div>
      )}
      {capture && (
        <CaptureWindow
          open={open}
          close={() => show(undefined)}
          design={capture === 'photo' ? undefined : current}
          lab={capture === 'face' ? 'face' : capture === 'lab'}
          apply={select}
        />
      )}
      <div className="studio-links">
        <EditorDownload />
        <a href="/assets/studio-v1/LICENSE-workshop.txt" download="LICENSE-workshop.txt">
          MIT license
        </a>
      </div>
      {current && (
        <div>
          <button type="button" className="studio-hear" onClick={() => show('original')}>
            {current.portrait ? 'Open full human editor' : 'Voice and cloth workshop'}
          </button>
          <button type="button" className="studio-hear" onClick={() => select()}>
            Use library characters or photos
          </button>
        </div>
      )}
    </section>
  )
}

export function PackShelf({ recipe, apply }: { recipe: Recipe; apply: (r: Recipe) => void }) {
  const [error, fail] = useState('')
  const [loading, busy] = useState(false)
  const list = useRef<HTMLFieldSetElement>(null)
  const packs = packsFor(recipe)
  function download(value: unknown, filename: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }))
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  const report = (e: unknown) => fail(e instanceof Error ? e.message : 'Choose a Workshop pack.')
  function change(make: () => Recipe) {
    try {
      apply(make())
      fail('')
    } catch (e) {
      report(e)
    }
  }
  function move(index: number, action: 'up' | 'down' | 'remove') {
    change(() => editPack(recipe, index, action))
    const target =
      action === 'up'
        ? index - 1
        : action === 'down'
          ? index + 1
          : Math.min(index, packs.length - 2)
    requestAnimationFrame(() => {
      const controls = list.current?.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
      const next =
        controls?.[target] ?? list.current?.querySelector<HTMLInputElement>('input[type=file]')
      next?.focus()
    })
  }
  return (
    <fieldset ref={list} disabled={loading}>
      <legend>Community packs</legend>
      <p>
        Combine up to eight packs within 128 KiB. The last enabled outfit sets the colors. Opening a
        stack replaces the current one.
      </p>
      <div className="studio-choices" style={{ marginBlock: 10 }}>
        {examplePacks.map((item) => {
          const index = packs.findIndex((pack) => samePack(pack, item))
          return (
            <button
              key={item.name}
              type="button"
              aria-pressed={index >= 0 && !recipe.disabledPacks?.includes(index)}
              onClick={() =>
                change(() =>
                  index < 0 ? withPack(recipe, item) : editPack(recipe, index, 'toggle'),
                )
              }
            >
              {item.name}
            </button>
          )
        })}
      </div>
      <label>
        Open pack JSON
        <input
          type="file"
          style={{ display: 'block', maxWidth: '100%', marginTop: 6 }}
          accept=".json,application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            busy(true)
            try {
              const next = await importPacks(recipe, file)
              if (list.current) change(() => next)
            } catch (e) {
              report(e)
            } finally {
              busy(false)
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {packs.map((pack, index) => (
        <fieldset
          key={index}
          style={{
            marginTop: 16,
            padding: 10,
            border: '1px solid #34525a',
            borderRadius: 10,
            overflowWrap: 'anywhere',
          }}
        >
          <legend>
            {index + 1}. {pack.name}
          </legend>
          <label className="studio-check">
            <input
              type="checkbox"
              aria-label={'Enable ' + pack.name}
              checked={!recipe.disabledPacks?.includes(index)}
              onChange={() => change(() => editPack(recipe, index, 'toggle'))}
            />
            Enabled
          </label>
          <p>
            {pack.author} · {pack.license} · {pack.source}
          </p>
          <div className="studio-choices" style={{ marginTop: 6 }}>
            {packs.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={!index}
                  aria-label={'Move ' + pack.name + ' up'}
                  onClick={() => move(index, 'up')}
                >
                  ↑ Up
                </button>
                <button
                  type="button"
                  disabled={index === packs.length - 1}
                  aria-label={'Move ' + pack.name + ' down'}
                  onClick={() => move(index, 'down')}
                >
                  ↓ Down
                </button>
              </>
            )}
            <button type="button" onClick={() => download(pack, pack.name + '.pack.json')}>
              Save pack
            </button>
            <button type="button" onClick={() => move(index, 'remove')}>
              Remove pack
            </button>
          </div>
        </fieldset>
      ))}
      {packs.length > 1 && (
        <button
          type="button"
          className="studio-hear"
          onClick={() => download(stackFor(recipe), 'workshop.packs.json')}
        >
          <Download />
          Save stack
        </button>
      )}
      {!packs.length && (
        <details style={{ marginTop: 12 }}>
          <summary>Create an outfit pack</summary>
          <p>Share your outfit, finish and colors without personal traits.</p>
          <form
            style={{ display: 'grid', gap: 10, marginTop: 10 }}
            onSubmit={(event) => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              try {
                const draft = outfitPack(
                  recipe,
                  String(data.get('name')),
                  String(data.get('author')),
                  String(data.get('license')),
                )
                download(draft, draft.name + '.pack.json')
                fail('')
              } catch (e) {
                report(e)
              }
            }}
          >
            <label>
              Pack name
              <input type="text" name="name" required maxLength={100} />
            </label>
            <label>
              Creator credit
              <input type="text" name="author" required maxLength={100} />
            </label>
            <label>
              License
              <select name="license" required defaultValue="">
                <option value="">Choose a license</option>
                <option>CC0-1.0</option>
                <option>CC-BY-4.0</option>
                <option>MIT</option>
              </select>
            </label>
            <button className="studio-hear" type="submit">
              <Download /> Download outfit pack
            </button>
          </form>
        </details>
      )}
    </fieldset>
  )
}

export type WorkshopFile = 'json' | 'glb' | 'vrm' | 'live'

export function WorkshopExport({
  family,
  human,
  seated,
  busy,
  save,
}: {
  family: Family
  human?: boolean
  seated?: boolean
  busy: boolean
  save: (format: WorkshopFile, author?: string, access?: VrmAccess) => void
}) {
  const [access, setAccess] = useState<VrmAccess>('personal')
  const [author, setAuthor] = useState('')
  return (
    <section className="studio-tool studio-exports" aria-label="Workshop exports">
      <strong>Workshop files</strong>
      <p>
        Take the editable recipe to the offline editor, or save a GLB with Idle, Wave,{' '}
        {seated ? 'Roll' : 'Walk'}, Talk
        {hasWings(family) ? ' and Fly' : ''}. Animated GLB records movement.{' '}
        {human
          ? 'Live GLB includes compact fold animation and a cloth rig for compatible apps. Animated GLB records more detail. For interactive wind in a browser, export Live HTML from Character lab.'
          : 'Live GLB lets VRMC_springBone viewers drive hair and hems with new motion. Set their strength under Hair and Outfit.'}
      </p>
      <div className="studio-choices">
        <button type="button" disabled={busy} onClick={() => save('json')}>
          <Download />
          Recipe JSON
        </button>
        <button type="button" disabled={busy} onClick={() => save('glb')}>
          <Download />
          Animated GLB
        </button>
        {!isCreature(family) && (
          <button type="button" disabled={busy} onClick={() => save('live')}>
            <Download />
            Live GLB
          </button>
        )}
      </div>
      {isCreature(family) || seated ? (
        <p>Use GLB to keep this rig and its posture. VRM export requires a standing humanoid.</p>
      ) : (
        <details>
          <summary>Export VRM 1.0</summary>
          <p>
            Humanoid in a T-pose with facial expressions. The file includes your author name and
            permission settings.
          </p>
          <label>
            VRM author
            <input
              type="text"
              maxLength={80}
              autoComplete="off"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Name or alias"
            />
          </label>
          <label>
            VRM permissions
            <select value={access} onChange={(e) => setAccess(e.target.value as VrmAccess)}>
              {Object.entries(permissions).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p>
            {access === 'personal'
              ? 'No redistribution or modifications.'
              : 'Allows others to modify and redistribute this character.'}
          </p>
          <button
            className="studio-hear"
            type="button"
            disabled={busy || !author.trim()}
            onClick={() => save('vrm', author, access)}
          >
            <Download />
            Download VRM
          </button>
        </details>
      )}
    </section>
  )
}
