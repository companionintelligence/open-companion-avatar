import { MonitorUp, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Advice, Portrait } from './frontEnds'
import { CapabilityError } from './pocket'

interface HostPortraitsProps {
  advice?: Advice
  /** Looks for a render host and puts what it says into `advice`. */
  connect(signal: AbortSignal): Promise<void>
  choose(portrait: Portrait): void
}

/** Portraits that a stronger graphics chip draws. Nothing is contacted before the button. */
export function HostPortraits({ advice, connect, choose }: HostPortraitsProps) {
  const [state, setState] = useState<'new' | 'looking' | 'found'>('new')
  const [problem, setProblem] = useState('')
  const job = useRef<AbortController>(undefined)
  useEffect(() => () => job.current?.abort(), [])

  async function look() {
    const { signal } = (job.current = new AbortController())
    setProblem('')
    setState('looking')
    try {
      await connect(signal)
      if (!signal.aborted) setState('found')
    } catch (error) {
      if (signal.aborted) return
      setState('new')
      setProblem(error instanceof CapabilityError ? error.message : 'The render host sent something unexpected.')
    }
  }
  const { ready = [], install } = advice ?? {}
  const found = state === 'found' || ready.length > 0
  return (
    <>
      <p>Render host · Graphics chip on this computer or your own server</p>
      {ready.length > 0 && (
        <small>
          Selecting a hosted portrait shares its synthesized voice with your render host. FlashHead starts
          with the matching Gaussian face and switches automatically when video is in sync.
        </small>
      )}
      {ready.map(({ portrait, fit }) => (
        <div key={portrait.id} className="nw-option">
          <button disabled={fit.verdict === 'no'} onClick={() => choose(portrait)}>
            <MonitorUp />
            {fit.plugin.name} as {portrait.name}
          </button>
          <small>{fit.notes.join(' ')}</small>
        </div>
      ))}
      {install && (
        <p>
          Worth installing for {install.device}: {install.plugin.name}, {install.build.name}. {install.plugin.licence}
        </p>
      )}
      {found && !ready.length && !install && <p>This host has no graphics chip for a live portrait.</p>}
      <button disabled={state === 'looking'} onClick={() => void look()}>
        <RefreshCw />
        {state === 'looking' ? 'Looking…' : found ? 'Check again' : 'Find a render host'}
      </button>
      {problem && <small role="alert">{problem}</small>}
    </>
  )
}
