import { useLayoutEffect, useRef, useState } from 'react'
import { MessagesSquare, Sparkles, Trash2, X } from 'lucide-react'
import { LocusChat, conversationOwner, savedNotebook, useBack } from '@ci-avatar/core'
import type { Guide } from './useLocusConversation'

export function LocusConversation({ guide, host, title }: { guide: Guide; host: string; title: string }) {
  const [open, setOpen] = useState(false)
  const [remember, setRemember] = useState(false)
  const [problem, setProblem] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const { id, key, model, session, change } = guide
  const close = () => setOpen(false)
  useBack(open, close, true)
  useLayoutEffect(() => {
    if (!open) return
    dialog.current?.showModal()
    const refresh = (event: StorageEvent) => {
      if (event.key !== null && event.key !== key) return
      setRemember(false)
      setProblem('Your saved story changed in another tab. Review it before continuing.')
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [open, key])
  const saved = open ? savedNotebook(key) : undefined
  const hasStory = saved && (saved.recent.length || saved.view || saved.signal || saved.notes.length)
  const forget = () => {
    try {
      localStorage.removeItem(key)
      change()
      close()
    } catch {
      setProblem('Couldn’t clear this browser’s storage. Check your site data settings.')
    }
  }
  return <>
    <button type="button" aria-haspopup="dialog" data-on={!!session} onClick={() => {
      setProblem('')
      setRemember(false)
      setOpen(true)
    }}>
      <Sparkles aria-hidden /> {session ? 'AI on' : 'Live AI'}
    </button>
    {open && <dialog ref={dialog} className="locus-talk" aria-labelledby="locus-heading" onCancel={close}>
      <div className="locus-heading">
        <MessagesSquare aria-hidden />
        <h2 id="locus-heading">Talk with {host}</h2>
        <button type="button" aria-label="Close" onClick={close}><X aria-hidden /></button>
      </div>
      <p>For this visit to <strong>{title}</strong>, Cloudflare Workers AI receives your messages, including voice transcripts, the scene and guide, lamp state, up to six recent exchanges, four notes and story progress. AI can make mistakes.</p>
      {session ? (
        <p>{session.remember ? 'Saving your story in this browser.' : 'Using this visit only.'} Turning off AI clears the chat on screen.</p>
      ) : (
        <label>
          <input type="checkbox" checked={remember} disabled={!saved}
            onChange={event => setRemember(event.target.checked)} />
          <span>Remember our conversation
            <small>{saved ? 'Save and reuse six exchanges, up to 24 notes and story progress here. Anyone using this browser can see them.' : 'Storage is unavailable. You can still chat for this visit.'}</small>
          </span>
        </label>
      )}
      {!!hasStory && <details>
        <summary>Saved here · {saved.recent.length} {saved.recent.length === 1 ? 'exchange' : 'exchanges'}</summary>
        {saved.view && <p>You explored the view with {host}.</p>}
        {saved.signal && <p>You lit the signal together.</p>}
        {!!saved.notes.length && <>
          <b>Your notes</b>
          <ul>{saved.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
        </>}
        {saved.recent.map(({ visitor, guide: reply }, index) =>
          <p key={index}><b>You</b> {visitor}<br /><b>{host}</b> {reply}</p>)}
      </details>}
      {(session?.remember || remember) && <p>Try “Next time let’s light the signal.” When you return, ask “Where did we leave off?”</p>}
      {problem && <p role="alert">{problem}</p>}
      <div className="locus-actions">
        {session
          ? <button onClick={() => { change(); close() }}>Turn off AI</button>
          : <button onClick={() => {
            change(new LocusChat(id, model, conversationOwner(), remember && !!saved))
            close()
          }}>Start live chat</button>}
        {!!hasStory && <button onClick={forget}><Trash2 aria-hidden /> Forget conversation</button>}
        {!session && <button onClick={close}>Stay scripted</button>}
      </div>
    </dialog>}
  </>
}
