import type { ReactNode } from 'react'

import { useBack } from '../../utils/useBack'
import { sheetButtonStyle } from './sheetStyles'

interface NoticeProps {
  children: ReactNode
  onDismiss: () => void
}

/** What does not work here and what to do about it, over the picture until it has been read. */
export const Notice = ({ children, onDismiss }: NoticeProps) => {
  useBack(true, onDismiss)
  return (
    <div
      role="alert"
      className="notice"
      style={{
        position: 'absolute',
        // Where the captions are, clear of the avatar's face, but all on a page that is no higher than the notice.
        bottom: 'min(var(--caption-bottom, 11rem), 100% - 11rem)',
        left: 0,
        right: 0,
        margin: '0 auto',
        width: 'min(22rem, calc(100% - 2rem))',
        boxSizing: 'border-box',
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '1rem',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--card)',
        border: '0.0625rem solid var(--xr-glass-border)',
        boxShadow: 'var(--xr-elevation)',
        color: 'var(--card-foreground)'
      }}
    >
      <p style={{ flex: 1, margin: 0, fontSize: '0.9rem', lineHeight: 1.5 }}>{children}</p>
      <button type="button" onClick={onDismiss} style={sheetButtonStyle}>
        OK
      </button>
    </div>
  )
}
