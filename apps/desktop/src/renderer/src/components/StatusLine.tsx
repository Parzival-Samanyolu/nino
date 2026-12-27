import type { AppState } from '../../../shared/ipc'
import type { LiveState } from '../App'
import { useNinoStatus } from '../lib/nino-status'

/** Above the message box while the chat works, for those who turned Nino's face off: what she does, in words. */
export function StatusLine({ app, live, waiting }: { app: AppState; live: LiveState; /** An approval or question is open in this chat. */ waiting: 'approval' | 'question' | null }) {
  const now = useNinoStatus(app, live, waiting)
  if (!now.text) return null
  return (
    <div className="status-line">
      {now.working && (
        <span className="dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      )}
      {/* Announced by the chat's own live region. */}
      <span key={now.text} className={`status-text muted ${now.working && !now.waiting ? 'busy' : ''}`} aria-hidden={now.working || !!now.waiting}>
        {now.text}
      </span>
    </div>
  )
}
