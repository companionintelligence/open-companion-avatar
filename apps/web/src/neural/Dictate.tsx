import { Mic, Square, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Dictation } from './dictation'
import { CapabilityError } from './pocket'

export function Dictate({
  write,
  pause,
  label = 'Dictate in English'
}: {
  write: (words: string) => void
  pause?: () => void
  label?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [ears] = useState(() => new Dictation())
  const [status, setStatus] = useState('')
  const [recording, setRecording] = useState(false)
  const finish = useRef<(() => void) | undefined>(undefined)
  const generation = useRef(0)
  const close = useCallback(() => {
    ++generation.current
    ears.close()
    finish.current = undefined
    dialog.current?.close()
    setRecording(false)
    setStatus('')
  }, [ears])
  useEffect(() => {
    const hide = () => {
      if (document.hidden && dialog.current?.open) close()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', close)
    return () => {
      close()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', close)
    }
  }, [close])
  async function run() {
    const current = ++generation.current
    const update = (text: string) => {
      if (generation.current === current) setStatus(text)
    }
    let timer: number | undefined
    try {
      if (!ears.ready) {
        update('Loading dictation…')
        await ears.load((part) => update('Loading dictation · ' + Math.round(100 * part) + '%'))
      }
      if (current !== generation.current) return
      update('Waiting for microphone permission…')
      const session = await ears.record()
      finish.current = () => {
        setRecording(false)
        update('Transcribing…')
        session.end()
      }
      setRecording(true)
      timer = window.setTimeout(finish.current, 15000)
      update('Listening for up to 15 seconds…')
      const words = await session.result
      if (current !== generation.current) return
      if (!words) throw new CapabilityError('I didn’t hear any words. Close and try again.')
      write(words)
      setStatus('')
      dialog.current?.close()
    } catch (error) {
      update(
        error instanceof CapabilityError
          ? error.message
          : 'Microphone unavailable. Check permission or type your question.'
      )
      if (current === generation.current) ears.close()
    } finally {
      window.clearTimeout(timer)
      if (current === generation.current) {
        finish.current = undefined
        setRecording(false)
      }
    }
  }
  return (
    <>
      <button
        type="button"
        className="nw-dictate"
        aria-label={label}
        title={label}
        onClick={() => {
          pause?.()
          dialog.current?.showModal()
        }}
      >
        <Mic />
      </button>
      <dialog className="nw-sheet" aria-label="Voice input" ref={dialog} onCancel={close}>
        <header>
          <h2>Voice input</h2>
          <button type="button" aria-label="Cancel dictation" onClick={close}>
            <X />
          </button>
        </header>
        <p>
          Record up to 15 seconds in English. TinyASR transcribes it on this device. Review the words before sending.
        </p>
        {status && <p role="status">{status}</p>}
        {!status && (
          <button type="button" className="nw-primary" onClick={run}>
            <Mic />
            {ears.ready ? 'Record' : 'Load 34 MB and record'}
          </button>
        )}
        {recording && (
          <button type="button" className="nw-primary" onClick={() => finish.current?.()}>
            <Square />
            Finish recording
          </button>
        )}
      </dialog>
    </>
  )
}
