import type { AppState, PlanInfo } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { rich } from '../lib/rich'

interface Props {
  app: AppState
  plan: PlanInfo
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

/** Connect, wait for the browser, connected with a way out: the same as "Continue with ChatGPT", for a plan whose own program does the signing in. */
export function PlanConnect({ plan, onState, onError }: Omit<Props, 'app'>) {
  const { t } = useT()
  const go = (p: Promise<AppState>) => void p.then(onState, onError)
  const { state } = plan
  if (!plan.found)
    return (
      <div className="chatgpt-connect">
        <button className="btn" onClick={() => api.app.openExternal(plan.installUrl)}>
          {t('chat.program.install', { name: plan.name })}
        </button>
        <button className="link small" onClick={() => go(api.external.find())}>
          {t('settings.plans.look')}
        </button>
      </div>
    )
  if (state === 'checking' || state === 'signingIn')
    return (
      <div className="chatgpt-connect" role="status">
        <span className="muted small">{t(state === 'checking' ? 'settings.plans.checking' : 'settings.chatgpt.waiting')}</span>
        <button className="btn ghost" onClick={() => go(api.plans.cancel(plan.id))}>
          {t('common.cancel')}
        </button>
      </div>
    )
  if (state === 'signIn')
    return (
      <div className="chatgpt-connect">
        {plan.signIns.map((m) => (
          <button key={m.id} className="btn" title={m.description} onClick={() => go(api.plans.signIn(plan.id, m.id))}>
            {m.name}
          </button>
        ))}
        {!plan.signIns.length && <span className="muted small">{rich(t('chat.program.signInTerminal', { name: plan.name }), { command: <code>{plan.command}</code> })}</span>}
        <button className="btn ghost" onClick={() => go(api.plans.cancel(plan.id))}>
          {t('common.cancel')}
        </button>
        {plan.error && <span className="small warn">{plan.error}</span>}
      </div>
    )
  if (state === 'connected')
    return (
      <div className="chatgpt-connect">
        <span className="small">{t('settings.plans.on', { count: plan.models.length })}</span>
        {plan.canSignOut && (
          <button className="link danger small" onClick={() => go(api.plans.signOut(plan.id))}>
            {t('settings.chatgpt.signOut')}
          </button>
        )}
      </div>
    )
  return (
    <div className="chatgpt-connect">
      <button className="btn" onClick={() => go(api.plans.connect(plan.id))}>
        {t('settings.plans.connect')}
      </button>
      {plan.error && <span className="small warn">{plan.error}</span>}
    </div>
  )
}
