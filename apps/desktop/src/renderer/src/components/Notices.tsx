import type { AppState, ModelRef } from '../../../shared/ipc'
import type { LiveState, Notice } from '../App'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { modelLabel } from '../lib/format'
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
  /** Another model, picked from the list, for a chat whose own can't answer. */
  onPicker?: () => void
  onState?: (s: AppState) => void
  onError?: (e: unknown) => void
}

/** A model that can answer when the chat's own can't: from another provider, one you use already. */
export function otherModel(app: AppState): ModelRef | null {
  const now = app.session?.meta.model.providerId
  const { default: def, recent, favorites } = app.settings.models
  const known = [def, ...recent, ...favorites].find((r) => r.providerId !== now && app.ready[r.providerId])
  if (known) return known
  const plan = app.plans.find((p) => p.id !== now && app.ready[p.id] && p.models.length)
  return plan ? { providerId: plan.id, modelId: plan.models[0].id } : null
}

/** Errors, warnings and notes about the chat on screen, each with the button that helps. */
export function Notices({ app, live, onDismiss, onSettings, onRetry, onContinue, onUndoMemory, onPicker, onState, onError }: Props) {
  const { t } = useT()
  const other = onPicker ? otherModel(app) : null
  const offline = !!app.session && app.offlineSessions.includes(app.session.meta.id) && !!onPicker
  const rows = live.notices.map((n) => {
    // Offline, the reason is one line of its own, below.
    if (offline && n.retry) return null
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
        {n.retry && onRetry && other && !app.running && (
          <button className="btn" onClick={act(() => void api.agent.setModel(other).then((s) => (onState?.(s), onRetry()), onError))}>
            {t('chat.notice.goOnWith', { model: modelLabel(other.modelId) })}
          </button>
        )}
        {n.retry && onPicker && !app.running && (
          <button className="btn ghost" onClick={onPicker}>
            {t('chat.notice.otherModel')}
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
  return (
    <>
      {rows}
      {offline && (
        <div className="notice notice-warn" role="status">
          <span>{t('chat.notice.offline')}</span>
          {onRetry && (
            <button className="btn" onClick={onRetry}>
              {t('common.retry')}
            </button>
          )}
        </div>
      )}
    </>
  )
}
