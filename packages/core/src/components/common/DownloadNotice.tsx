import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSimpleStore } from '@hexafield/simple-store/react'

import { Downloads, answerDownload, retryDownload } from '../../services/downloads'
import { sheetButtonStyle, sheetPrimaryButtonStyle } from './sheetStyles'

const size = (bytes: number) => Math.max(1, Math.round(bytes / 1e6)) + ' MB'

/** An open modal dialog makes the rest of the page inert, so the notice has to stand inside it. */
function useTopLayer(busy: boolean): Element {
  const [top, setTop] = useState<Element>(document.body)
  useEffect(() => {
    if (!busy) return
    const look = () => setTop([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body)
    look()
    const watch = new MutationObserver(look)
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
    return () => watch.disconnect()
  }, [busy])
  return top
}

/** What a phone app is fetching, whether it may, and what to do when it could not. */
export function DownloadNotice() {
  const [{ active, question, trouble }] = useSimpleStore(Downloads)
  const busy = !!question || !!trouble || active.length > 0
  const top = useTopLayer(busy)
  if (!busy) return null

  const loaded = active.reduce((sum, item) => sum + item.loaded, 0)
  const total = active.reduce((sum, item) => sum + item.total, 0)
  const labels = new Set(active.map((item) => item.label))
  const what = labels.size === 1 ? active[0].label : 'files'

  return createPortal(
    <div
      role={question || trouble ? 'alert' : 'status'}
      className="download-notice"
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top) + 5rem)',
        left: 0,
        right: 0,
        margin: '0 auto',
        width: 'min(22rem, calc(100% - 2rem))',
        boxSizing: 'border-box',
        // Over the sheets and the Studio, which may be what asked for the file, and under CrisisHelp.
        zIndex: 1450,
        padding: '0.75rem 1rem',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--card)',
        border: '0.0625rem solid var(--xr-glass-border)',
        boxShadow: 'var(--xr-elevation)',
        color: 'var(--card-foreground)',
        fontSize: '0.9rem',
        lineHeight: 1.5
      }}
    >
      {question ? (
        <>
          <p style={{ margin: 0 }}>
            Download {question.label}? It is {size(question.bytes)}, and this device keeps it. Mobile data charges may apply.
          </p>
          <Buttons yes="Download" no="Not now" answer={answerDownload} />
        </>
      ) : trouble ? (
        <>
          <p style={{ margin: 0 }}>
            {trouble.offline
              ? `You’re offline. Connect to the internet to download ${trouble.label}.`
              : `Could not download ${trouble.label}. Check the connection and try again.`}
          </p>
          <Buttons yes="Try again" no="Cancel" answer={retryDownload} />
        </>
      ) : (
        <>
          <p style={{ margin: '0 0 0.5rem', display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
            <span>Downloading {what}…</span>
            {/* Read once, and not at every step. */}
            <span aria-hidden="true">{size(total)}</span>
          </p>
          <progress aria-label={'Downloading ' + what} value={loaded} max={total} style={{ width: '100%', display: 'block' }} />
        </>
      )}
    </div>,
    top
  )
}

function Buttons({ yes, no, answer }: { yes: string; no: string; answer: (yes: boolean) => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.75rem' }}>
      <button type="button" onClick={() => answer(false)} style={sheetButtonStyle}>
        {no}
      </button>
      <button type="button" onClick={() => answer(true)} style={sheetPrimaryButtonStyle}>
        {yes}
      </button>
    </div>
  )
}
