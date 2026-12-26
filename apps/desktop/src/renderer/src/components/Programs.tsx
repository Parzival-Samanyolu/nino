import type { AcpView, AppState, ProgramInfo } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { rich } from '../lib/rich'
import { runProgram } from '../lib/run-program'
import { AppIcon } from './icons'
import { Menu } from './Menu'
import { ProviderLogo } from './ProviderLogo'

// Chats that a maker's own program runs (core's acp/): Nino is the window, the program does the
// work with your own plan, and it keeps its own sign-in, models and rules.

/** The program behind the chat on screen, by its maker's name for it. */
export const programName = (app: AppState): string => app.programs.find((p) => p.id === app.external?.program)?.name ?? ''

interface Acts {
  app: AppState
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

/** In the message box: the program, then the settings it offers (its models, thinking and modes) as it names them. */
export function ProgramControls({ app, view, onOpenPicker, onState, onError }: Acts & { view: AcpView; onOpenPicker: () => void }) {
  const { t } = useT()
  const name = programName(app)
  return (
    <>
      <button className="chip model-chip" onClick={onOpenPicker} title={t('chat.program.switch')}>
        <span className="model-chip-in">
          <ProviderLogo id={view.program} name={name} size={17} />
          <span className="model-chip-name">{name}</span>
        </span>
        <AppIcon name="down" size={14} />
      </button>
      {view.options.map((o) => {
        const now = o.choices.find((c) => c.value === o.value)
        return (
          <Menu
            key={o.id}
            side="up"
            named
            label={o.name}
            title={o.name}
            className="chip mode-chip"
            items={o.choices.map((c) => ({ id: c.value, kind: 'radio', checked: c.value === o.value, label: c.name, hint: c.description, onSelect: () => void api.external.setOption(o.id, c.value).then(onState, onError) }))}
          >
            <span key={o.value} className="mode-chip-in ellipsis">
              {now?.name ?? o.name}
            </span>
            <AppIcon name="down" size={14} />
          </Menu>
        )
      })}
    </>
  )
}

/** In the chat: who runs it, and whatever the program needs before it can (installing, signing in, another try). */
export function ProgramCard({ app, program, view, empty, told, onState, onError }: Acts & { program: ProgramInfo; view: AcpView; empty: boolean; /** The reason shows in the chat already. */ told: boolean }) {
  const { t } = useT()
  const { name, maker } = program
  const go = (p: Promise<AppState>) => void p.then(onState, onError)
  const again = (
    <button className="btn" onClick={() => go(api.external.retry())}>
      {t('chat.program.again')}
    </button>
  )
  if (view.state === 'ready' || (view.state === 'off' && !empty)) return empty ? <ProgramIntro program={program} /> : null
  if (view.state === 'off' || view.state === 'starting')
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
        </div>
      </div>
    )
  return (
    <div className="program-card" role="alert">
      <ProviderLogo id={program.id} name={name} size={26} />
      <b>{t(program.found ? (empty ? 'chat.program.failed' : 'chat.program.stopped') : 'chat.program.missing', { name })}</b>
      {!(program.found && told) && <p className="muted small">{program.found ? view.error : t('chat.program.missingHint', { name, maker })}</p>}
      <div className="inline">
        {!program.found && (
          <button className="btn primary" onClick={() => api.app.openExternal(program.installUrl)}>
            {t('chat.program.install', { name })}
          </button>
        )}
        {again}
      </div>
    </div>
  )
}

function ProgramIntro({ program }: { program: ProgramInfo }) {
  const { t } = useT()
  return (
    <div className="program-card">
      <ProviderLogo id={program.id} name={program.name} size={34} />
      <h2>{t('chat.program.title', { name: program.name })}</h2>
      <p className="muted">{t('chat.program.about', { name: program.name, maker: program.maker })}</p>
    </div>
  )
}

/** Settings › Models: a plan you have with the program's maker, and a chat on it. */
export function ProgramRow({ app, program, onState, onError, onStarted }: Acts & { program: ProgramInfo; onStarted: () => void }) {
  const { t } = useT()
  const terminal = program.runs === 'terminal'
  return (
    <li className="account">
      {terminal ? <AppIcon name="terminal" size={22} /> : <ProviderLogo id={program.id} name={program.name} size={22} />}
      <div className="account-text">
        <b>{terminal ? t('settings.plans.claude', { name: program.name }) : t('settings.plans.gemini')}</b>
        <span className="muted small">{terminal ? t('settings.plans.claudeHint', { name: program.name }) : t(program.found ? 'settings.plans.runs' : 'settings.plans.needs', { name: program.name, maker: program.maker })}</span>
      </div>
      {program.found ? (
        <button className="btn" onClick={() => (terminal ? runProgram(program.id) : void api.external.start(program.id).then((s) => (onState(s), onStarted()), onError))}>
          {t(terminal ? 'settings.plans.open' : 'settings.plans.chat')}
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
