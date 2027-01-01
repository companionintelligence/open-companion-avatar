import { isNativeShell } from '../../config/nativeShell'
import type { MicrophoneProblem } from '../../services/vad/microphoneProblem'
import { Notice } from './Notice'

/** What happened, and what to do about it. In the apps a permission is in the device's Settings. */
function wording(problem: MicrophoneProblem, native: boolean): string {
  switch (problem) {
    case 'unsupported':
      return native
        ? 'This app can’t turn speech into text on this device. You can type instead.'
        : 'This browser can’t turn speech into text. Try another one, such as Chrome, Edge or Safari, or type instead.'
    case 'unheard':
      return 'Your words couldn’t be turned into text. Say them again, or type instead.'
    case 'denied':
      return native
        ? 'Companion Avatar isn’t allowed to use the microphone. Allow it in your device’s Settings, or type instead.'
        : 'The microphone is blocked. Allow it for this site in your browser’s settings, or type instead.'
    case 'speech-denied':
      return (
        'Speech recognition isn’t allowed or is turned off, so your voice can’t be turned into text. ' +
        `Check your ${native ? 'device’s' : 'browser’s'} settings, or type instead.`
      )
    case 'speech-down':
      return (
        `Speech recognition isn’t working ${native ? 'on this device' : 'in this browser'}, so your voice ` +
        `can’t be turned into text. Try again later${native ? '' : ' or in another browser'}, or type instead.`
      )
    case 'missing':
      return 'No usable microphone was found. You can type instead.'
    case 'failed':
      return 'Voice input couldn’t start. You can type instead.'
  }
}

interface MicrophoneNoticeProps {
  /** Why voice input does not work; null shows nothing. */
  problem: MicrophoneProblem | null
  onDismiss: () => void
}

/** Says why voice input does not work, on every layout: the status pill hides while the controls are open. */
export const MicrophoneNotice = ({ problem, onDismiss }: MicrophoneNoticeProps) => {
  if (!problem) return null
  return <Notice onDismiss={onDismiss}>{wording(problem, isNativeShell())}</Notice>
}
