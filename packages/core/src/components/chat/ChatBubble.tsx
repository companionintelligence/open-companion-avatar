import { BookOpen, Flag } from 'lucide-react'
import { roomFactById } from '../../services/llm/config/roomFacts'

interface ChatBubbleProps {
  /** The avatar that is there now, for a reply that does not say whose it is. */
  characterName?: string
  message: {
    id: string
    text: string
    isUser: boolean
    by?: string
    reported?: boolean
    notice?: boolean
    roomFactId?: string
  }
  /** Given, a reply offers a Report button. The person's own messages and the app's notices never do. */
  onReport?: () => void
}

export const ChatBubble = ({ message, onReport, characterName = 'Avatar' }: ChatBubbleProps) => {
  const canReport = !message.isUser && !message.reported && !message.notice && Boolean(onReport)
  const fact = !message.isUser && message.notice && !message.reported ? roomFactById(message.roomFactId) : undefined
  const speaker = message.isUser ? 'You' : (message.by ?? characterName)

  return (
    // data-chat-message and data-chat-text are what the e2e suites read a conversation by
    // (tests/agent.spec.ts, tests/scenarios); the bubbles have no other stable hook.
    <div className="chat-bubble" data-chat-message={message.isUser ? 'user' : 'assistant'}>
      <span aria-hidden>{speaker.charAt(0)}</span>
      <div>
        <strong>{speaker}</strong>
        {message.reported ? (
          <div data-chat-hidden>You reported this reply, so it is hidden.</div>
        ) : (
          <div data-chat-text>{message.text}</div>
        )}
        {fact && message.text.trim() === fact.answer && (
          <small data-room-source><BookOpen size={13} aria-hidden />{fact.source}</small>
        )}
        {canReport && (
          <button type="button" onClick={onReport} aria-label="Report this reply">
            <Flag size={12} aria-hidden />
            Report
          </button>
        )}
      </div>
    </div>
  )
}
