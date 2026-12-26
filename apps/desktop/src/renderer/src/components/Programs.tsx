import type { AcpView, AppState, ProgramInfo } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { rich } from '../lib/rich'
import { runProgram } from '../lib/run-program'
import { AppIcon } from './icons'
import { PlanConnect } from './Plan'
import { ProviderLogo } from './ProviderLogo'

// Plans whose models a maker's own program runs (core's acp/). A chat on one looks like any other;
// what shows here is what the program needs from you before it can go on.

interface Acts {
  app: AppState
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

/** In the chat: what its plan needs before it can go on (installing the program, signing in, another try), and the way to another model. */
export function ProgramCard({ app, program, view, told, onPicker, onState, onError }: Acts & { program: ProgramInfo; view: AcpView; /** The reason shows in the chat already. */ told: boolean; onPicker: () => void }) {
  const { t } = useT()
  const { name, maker } = program
  const go = (p: Promise<AppState>) => void p.then(onState, onError)
  const again = (
    <button className="btn" onClick={() => go(api.external.retry())}>
      {t('chat.program.again')}
    </button>
  )
  const other = (
    <button className="btn ghost" onClick={onPicker}>
      {t('chat.notice.otherModel')}
    </button>
  )
  // The notice under it says why and offers the same ways on.
  if (view.state === 'ready' || view.state === 'off' || (told && program.found && view.state !== 'signIn' && view.state !== 'signingIn' && view.state !== 'starting')) return null
  if (view.state === 'starting')
    return (
      <div className="program-card" role="status">
        <ProviderLogo id={program.id} name={name} size={26} />
        <p>{t('chat.program.starting', { name })}</p>
      </div>
    )
  if (view.state === 'signingIn')
    return (
      <div className="program-card" role="status">
        <ProviderLogo id={program.id} name={name} size={26} />
        <b>{t('chat.program.waiting', { name })}</b>
        <p className="muted small">{t('chat.program.waitingHint')}</p>
      </div>
    )
  if (view.state === 'signIn')
    return (
      <div className="program-card" role="group" aria-label={t('chat.program.signIn', { name })}>
        <ProviderLogo id={program.id} name={name} size={26} />
        <b>{t('chat.program.signIn', { name })}</b>
        <p className="muted small">{view.signIns.length ? t('chat.program.signInHint', { maker }) : rich(t('chat.program.signInTerminal', { name }), { command: <code>{program.command}</code> })}</p>
        {view.error && <p className="small warn">{view.error}</p>}
        <div className="inline">
          {/* Every way in the program offers, by its own name. */}
          {view.signIns.map((m) => (
            <button key={m.id} className="btn primary" title={m.description} onClick={() => go(api.external.signIn(m.id))}>
              {m.name}
            </button>
          ))}
          {!view.signIns.length && again}
          {other}
        </div>
      </div>
    )
  return (
    <div className="program-card" role="alert">
      <ProviderLogo id={program.id} name={name} size={26} />
      <b>{t(program.found ? (app.session?.messages.length ? 'chat.program.stopped' : 'chat.program.failed') : 'chat.program.missing', { name })}</b>
      <p className="muted small">{program.found ? view.error : t('chat.program.missingHint', { name, maker })}</p>
      <div className="inline">
        {!program.found && (
          <button className="btn primary" onClick={() => api.app.openExternal(program.installUrl)}>
            {t('chat.program.install', { name })}
          </button>
        )}
        {again}
        {other}
      </div>
    </div>
  )
}

/** Settings › Models: a plan you have with the program's maker, and a chat on it. */
export function ProgramRow({ app, program, onState, onError }: Acts & { program: ProgramInfo }) {
  const { t } = useT()
  const plan = app.plans.find((p) => p.id === program.id)
  const terminal = !plan
  return (
    <li className="account">
      {terminal ? <AppIcon name="terminal" size={22} /> : <ProviderLogo id={program.id} name={program.name} size={22} />}
      <div className="account-text">
        <b>{terminal ? t('settings.plans.claude', { name: program.name }) : t('settings.plans.gemini')}</b>
        <span className="muted small">{terminal ? t('settings.plans.claudeHint', { name: program.name }) : t(program.found ? 'settings.plans.runs' : 'settings.plans.needs', { name: program.name, maker: program.maker })}</span>
      </div>
      {plan ? (
        <PlanConnect plan={plan} onState={onState} onError={onError} />
      ) : program.found ? (
        <button className="btn" onClick={() => runProgram(program.id)}>
          {t('settings.plans.open')}
        </button>
      ) : (
        <>
          <button className="btn" onClick={() => api.app.openExternal(program.installUrl)}>
            {t('chat.program.install', { name: program.name })}
          </button>
          <button className="link small" onClick={() => void api.external.find().then(onState, onError)}>
            {t('settings.plans.look')}
          </button>
        </>
      )}
    </li>
  )
}
