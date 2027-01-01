import { useEffect, useRef, useState } from 'react'
import { Camera, Check, ChevronDown, Phone, Sparkles, Trash2, X } from 'lucide-react'
import type { CallActor, CallPreferences } from './session'
import {
  callFeatures,
  cast,
  flashActors,
  forgetProfile,
  names,
  portraitJPEG,
  preset,
  preview,
  savedCast,
  saveProfile,
  styles,
  validName,
  voices,
  type Guest,
  type Profile,
} from './callProfiles'

export function CallPicker({
  current,
  choose,
  cancel,
}: {
  current: Profile
  choose: (profile: Profile) => void
  cancel: () => void
}) {
  const [manifest] = useState(callFeatures)
  const [features, setFeatures] = useState(manifest)
  const [library, setLibrary] = useState(() => savedCast(features))
  const [draft, setDraft] = useState(current)
  const [save, setSave] = useState(!!current.id)
  const [personal, setPersonal] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const options = useRef<HTMLDivElement>(null)
  const { prefs, actor } = draft
  const flash = features.flash?.[0]
  const allowFlash = !prefs.photo && features.flash?.includes(actor)
  const allowBody = actor !== 'mara' && features.body
  const renderer = prefs.flash ? 'flash' : prefs.body ? 'body' : 'portrait'
  const voice = prefs.voice ?? actor

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    // The render worker may have finished loading since the page opened.
    // An older host can return HTML here. Keep its embedded capabilities.
    const request = new AbortController()
    void fetch('/call?features=1', { cache: 'no-store', redirect: 'error', signal: request.signal })
      .then(async (response) => {
        if (!response.ok) return
        const available = flashActors((await response.json()).flash)
        if (!available || request.signal.aborted) return
        const next = { ...manifest, flash: available }
        setFeatures(next)
        setLibrary(savedCast(next))
        setDraft((previous) =>
          previous.prefs.flash && !available.includes(previous.actor)
            ? { ...previous, prefs: { ...previous.prefs, flash: undefined } }
            : previous,
        )
      })
      .catch(() => {})
    return () => {
      request.abort()
      el.close()
    }
  }, [manifest])

  function select(profile: Profile) {
    setDraft(profile)
    setSave(!!profile.id)
    setError('')
    setPersonal(false)
    setConsent(false)
    setDeleting(false)
  }

  function edit(changes: CallPreferences) {
    setDraft({ ...draft, prefs: { ...prefs, ...changes } })
    setError('')
  }

  async function photo(source: File | Guest) {
    setBusy(true)
    setError('')
    try {
      const guest = 'photo' in source ? source : undefined
      let blob: Blob
      if ('photo' in source) {
        const result = await fetch(source.photo, { redirect: 'error', credentials: 'omit' })
        if (!result.ok) throw Error('That portrait isn’t available. Try another one.')
        blob = await result.blob()
      } else blob = source
      const photo = await portraitJPEG(blob)
      select({
        actor: 'mara',
        prefs: { photo, displayName: guest?.name ?? '', voice: guest?.voice, style: guest?.style },
      })
      setPersonal(!guest)
      requestAnimationFrame(() => options.current?.scrollIntoView?.({ block: 'start' }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t read this portrait.')
    } finally {
      setBusy(false)
    }
  }

  function apply() {
    if (busy || (personal && !consent)) return
    const name = (prefs.displayName ?? names[actor]).trim()
    if (!validName(name)) {
      setError(
        'Start the name with a letter or number. You can also use spaces, dashes, apostrophes and periods.',
      )
      return
    }
    const profile: Profile = {
      actor,
      prefs: {
        ...prefs,
        voice: features.voices ? prefs.voice : undefined,
        flash: allowFlash ? prefs.flash : undefined,
        displayName: name === names[actor] && !prefs.photo ? undefined : name,
        memory: prefs.memory?.trim() || undefined,
      },
    }
    if (!save) return choose(profile)
    try {
      choose(saveProfile({ ...profile, id: draft.id }))
    } catch {
      setError('Couldn’t save here. Free up browser storage or turn off saving.')
    }
  }

  function forget(ids: string[]) {
    try {
      ids.forEach(forgetProfile)
      setLibrary(savedCast(features))
      if (current.id && ids.includes(current.id)) return choose(preset(current.actor))
      select(preset(actor))
    } catch {
      setError('This browser couldn’t remove the saved data.')
    }
  }

  return (
    <dialog className="pc-sheet" aria-labelledby="pc-title" ref={dialog} onCancel={cancel}>
      <div className="pc-top">
        <h2 id="pc-title">Choose your avatar</h2>
        <button onClick={cancel} aria-label="Close picker">
          <X size={20} />
        </button>
      </div>
      <div className="pc-scroll">
        <div className="pc-grid">
          {cast.map((key) => (
            <button
              key={key}
              disabled={busy}
              onClick={() => select(preset(key))}
              aria-pressed={key === actor && !prefs.photo && !draft.id}
            >
              <Portrait profile={preset(key)} />
              {names[key]}
            </button>
          ))}
        </div>

        {library.list.length > 0 && (
          <section>
            <h3>Saved here</h3>
            <div className="pc-grid">
              {library.list.map((item) => (
                <button
                  key={item.id}
                  disabled={busy}
                  onClick={() => select(item)}
                  aria-pressed={draft.id === item.id}
                >
                  <Portrait profile={item} />
                  <span>{item.prefs.displayName || names[item.actor]}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {!!library.skipped.length && (
          <details>
            <summary>Unavailable saved avatars ({library.skipped.length})</summary>
            <p>This host can’t open some saved avatars. You can still remove their local data.</p>
            <button className="pc-delete" onClick={() => forget(library.skipped)}>
              Remove unavailable avatars
            </button>
          </details>
        )}
        {!!features.cast?.length && (
          <details className="pc-gallery">
            <summary>
              <span aria-hidden="true">
                {features.cast.slice(0, 4).map((entry) => (
                  <img key={entry.photo} src={entry.photo} alt="" loading="lazy" />
                ))}
              </span>
              {features.cast.length} more {features.cast.length === 1 ? 'face' : 'faces'}
              <ChevronDown size={18} />
            </summary>
            <div className="pc-grid">
              {features.cast.map((entry) => (
                <button key={entry.photo} disabled={busy} onClick={() => void photo(entry)}>
                  <img alt="" src={entry.photo} loading="lazy" />
                  <span>{entry.name}</span>
                </button>
              ))}
            </div>
          </details>
        )}

        {flash && !allowFlash && (
          <button
            className="pc-addon"
            disabled={busy}
            onClick={() => select({ actor: flash, prefs: { flash: true } })}
          >
            <Sparkles size={17} />
            FlashHead with {names[flash]}
          </button>
        )}

        {features.photos && (
          <>
            <input
              ref={file}
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              onChange={(event) => {
                const selected = event.target.files?.[0]
                event.target.value = ''
                if (selected) void photo(selected)
              }}
            />
            <button disabled={busy} className="pc-addon pc-add" onClick={() => file.current?.click()}>
              <Camera size={18} />
              {busy ? 'Preparing…' : 'Use a photo'}
            </button>
          </>
        )}

        <div className="pc-profile" ref={options}>
          <Portrait profile={draft} />
          <label>
            Name
            <input
              type="text"
              autoComplete="off"
              maxLength={32}
              value={prefs.displayName ?? names[actor]}
              onChange={(e) => edit({ displayName: e.target.value })}
              placeholder="Avatar name"
            />
          </label>
        </div>
        {personal && (
          <label className="pc-check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>
              This is my face or I have permission to animate it. Send this portrait to my private host when I
              call.
            </span>
          </label>
        )}
        {(allowFlash || allowBody) && (
          <div>
            <h3>Appearance</h3>
            <div className="pc-mode">
              <button
                aria-pressed={renderer === 'portrait'}
                onClick={() => edit({ flash: undefined, body: undefined })}
              >
                Portrait
              </button>
              {allowBody && (
                <button
                  aria-pressed={renderer === 'body'}
                  onClick={() => edit({ body: true, flash: undefined })}
                >
                  Full body
                </button>
              )}
              {allowFlash && (
                <button
                  aria-pressed={renderer === 'flash'}
                  onClick={() => edit({ flash: true, body: undefined })}
                >
                  FlashHead
                </button>
              )}
            </div>
            {prefs.flash && <p>If FlashHead falls behind, the standard portrait takes over.</p>}
          </div>
        )}

        <div className="pc-fields">
          <label>
            Voice
            <select
              disabled={!features.voices && !features.clones?.length}
              value={prefs.clone ? 'clone:' + prefs.clone : features.voices ? voice : ''}
              onChange={(e) => {
                const key = e.target.value
                if (key.startsWith('clone:')) edit({ voice: undefined, clone: key.slice(6) })
                else edit({ voice: key ? (key as CallActor) : undefined, clone: undefined })
              }}
            >
              {features.voices ? (
                cast.map((key) => (
                  <option key={key} value={key}>
                    {voices[key]}
                  </option>
                ))
              ) : (
                <option value="">Host default</option>
              )}
              {!!features.clones?.length && (
                <optgroup label="Private voices">
                  {features.clones.map((clone) => (
                    <option key={clone} value={'clone:' + clone}>
                      {clone}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            Personality
            <select
              value={prefs.style ?? ''}
              onChange={(e) => edit({ style: (e.target.value as CallPreferences['style']) || undefined })}
            >
              <option value="">Natural</option>
              {Object.entries(styles).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Memory <small>Optional</small>
          <textarea
            rows={2}
            maxLength={480}
            autoComplete="off"
            value={prefs.memory ?? ''}
            onChange={(e) => edit({ memory: e.target.value })}
            placeholder="What should this avatar remember?"
          />
        </label>
        <p>Your private host receives these notes on this call. Conversations aren’t saved here.</p>
        <label className="pc-check">
          <input
            type="checkbox"
            disabled={library.blocked}
            checked={save}
            onChange={(e) => setSave(e.target.checked)}
          />
          <span>
            {draft.id ? 'Update saved avatar' : 'Save this avatar on this device'}
            <small>
              {library.blocked
                ? 'Browser storage is unavailable.'
                : draft.id && !save
                  ? 'Your saved version will stay unchanged.'
                  : 'Anyone using this browser could see the photo, settings and notes.'}
            </small>
          </span>
        </label>
        {draft.id && (
          <button className="pc-delete" onClick={() => (deleting ? forget([draft.id!]) : setDeleting(true))}>
            <Trash2 size={16} />
            {deleting ? 'Confirm removal from this device' : 'Remove saved avatar'}
          </button>
        )}
        <p className="pc-credits">
          <a href="/credits/pocket-notices.txt" target="_blank" rel="noreferrer">
            Pocket Avatar by Steve Darlow
          </a>
          {' · '}
          <a href="/credits/gsplat-talkinghead.txt" target="_blank" rel="noreferrer">
            Gaussian heads by Navod Peiris
          </a>
        </p>
      </div>
      <div className="pc-apply">
        {error && <p role="alert">{error}</p>}
        <button className="pc-primary" disabled={busy || (personal && !consent)} onClick={apply}>
          <Phone size={18} />
          {save ? 'Save and call' : 'Start call'}
        </button>
      </div>
    </dialog>
  )
}

export function Portrait({ profile }: { profile: Profile }) {
  const src = preview(profile)
  return (
    <span className="pc-thumb" aria-hidden="true">
      {src ? <img src={src} alt="" /> : names[profile.actor][0]}
      <Check size={12} strokeWidth={3.5} />
    </span>
  )
}
