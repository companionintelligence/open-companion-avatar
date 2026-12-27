import { hostedJune } from '../../config/runtimeConfig'
import { AI_NOTICE } from '../safety/aiNotice'
import { consentApplies } from '../consent/remoteConsent'
import { cleanText } from './textUtils'

const route = '/api/tts/timed'
let prepared: Response | undefined

// Prepare just the public AI introduction while Bay 07 loads. This never starts
// audio or marks the disclosure as spoken. No visitor text is accepted or cached.
export async function prepareJuneNotice(): Promise<void> {
  if (hostedJune() !== 'live' || consentApplies()) return
  try {
    const result = await fetch(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ text: cleanText(AI_NOTICE), voice: 'bf_emma', format: 'wav' }),
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(4000)
    })
    if (!result.ok || !result.headers.get('content-type')?.startsWith('application/json')) return
    const payload = await result.json()
    if (payload.audio?.startsWith('UklG') && payload.contentType === 'audio/wav' && payload.timings?.visemes?.length) {
      prepared = Response.json(payload)
    }
  } catch {
    // Playback still takes the normal timed speech path on a miss.
  }
}

export function takeJuneNotice(url: string, text: string): Response | undefined {
  if (!prepared || url !== route || text !== cleanText(AI_NOTICE) || hostedJune() !== 'live' || consentApplies()) return
  const ready = prepared
  prepared = undefined
  return ready
}
