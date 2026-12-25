import type { AppState } from '../../../shared/ipc'
import type { LiveState, Notice } from '../App'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { CHATGPT_USAGE_URL } from './ChatGpt'

const FIX_LABEL = { providers: 'chat.notice.fixProviders', usage: 'chat.notice.fixUsage', agent: 'chat.notice.fixAgent', chatgptUsage: 'settings.chatgpt.manageUsage' } as const
/** The Settings section each fix opens. */
const FIX_TARGET = { providers: 'providers.keys', usage: 'usage', agent: 'advanced.limits', chatgptUsage: null } as const

interface Props {
  app: AppState
  live: LiveState
  onDismiss: (id: number) => void
  onSettings: (tab: string) => void
  /** Chats only: run the failed request again, keep going after the step limit, undo a memory change. */
  onRetry?: () => void
  onContinue?: () => void
  onUndoMemory?: (memory: NonNullable<Notice['memory']>) => void
}

/** Errors, warnings and notes about the chat on screen, each with the button that helps. */
export function Notices({ app, live, onDismiss, onSettings, onRetry, onContinue, onUndoMemory }: Props) {
  const { t } = useT()
  return live.notices.map((n) => {
    const act = (fn: () => void) => () => {
      onDismiss(n.id)
      fn()
    }
    return (
      <div key={n.id} className={`notice notice-${n.level}`} role={n.level === 'error' ? 'alert' : 'status'}>
        <span>{n.msg ? t(n.msg.key, n.msg.vars) : n.text}</span>
        {n.retry && onRetry && !app.running && (
          <button className="btn" onClick={act(onRetry)}>
            {t('common.retry')}
          </button>
        )}
        {n.resume && onContinue && !app.running && (
          <button className="btn primary" onClick={act(onContinue)}>
            {t('chat.notice.continue')}
          </button>
        )}
        {n.memory && onUndoMemory && (
          <button className="btn" onClick={act(() => onUndoMemory(n.memory!))}>
            {t('chat.notice.undo')}
          </button>
        )}
        {n.fix && (
          <button className={n.fix === 'chatgptUsage' ? 'btn primary' : 'btn'} onClick={() => (n.fix === 'chatgptUsage' ? api.app.openExternal(CHATGPT_USAGE_URL) : onSettings(FIX_TARGET[n.fix!]!))}>
            {t(FIX_LABEL[n.fix])}
          </button>
        )}
        <button className="notice-close" aria-label={t('chat.notice.dismiss')} onClick={() => onDismiss(n.id)}>
          ×
        </button>
      </div>
    )
  })
}
