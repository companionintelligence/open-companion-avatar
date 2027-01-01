import { Notice } from './Notice'

interface VoiceNoticeProps {
  /** Set when the avatar said something that could not be heard. */
  open: boolean
  onDismiss: () => void
}

/** Says why a reply is not heard where the app cannot use the voices of the device, and what can be heard instead. */
export const VoiceNotice = ({ open, onDismiss }: VoiceNoticeProps) =>
  open ? (
    <Notice onDismiss={onDismiss}>
      This app can’t use the voices of this device, so this reply is text only. To hear replies, choose a speech server
      in Settings.
    </Notice>
  ) : null
