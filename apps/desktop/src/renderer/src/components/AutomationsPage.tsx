import { useEffect, useRef, useState } from 'react'
import type { AppState, AutomationRunView } from '../../../shared/ipc'
import { api } from '../lib/api'
import { automationIcon, canTurnOn, turn, useAutomationText, type Automation } from '../lib/automations'
import { useFormat, useT } from '../lib/i18n'
import { AutomationEditor, blankAutomation } from './AutomationEditor'
import { RunBadge, RunDialog, waiting } from './AutomationsPanel'
import { Toggle } from './fields'
import { Fold } from './Fold'
import { AppIcon } from './icons'

interface Props {
  app: AppState
  /** One to show opened. */
  open: string | null
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  /** Says it in the main chat, and shows that chat. */
  onSay: (text: string) => void
  /** Shows the chat area again after opening a run's chat. */
  onChat: () => void
}

const STARTERS = ['mail', 'remind', 'watch', 'week'] as const

/** What Nino does by herself: each one with its next time, on or off, and what it did. Making one is a sentence. */
export function AutomationsPage({ app, open: first, onState, onError, onSay, onChat }: Props) {
  const { t } = useT()
  const [open, setOpen] = useState<string | null>(first)
  const [edit, setEdit] = useState<{ value: Automation; fresh?: boolean } | null>(null)
  const [run, setRun] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const [earlier, setEarlier] = useState(false)
  const [say, setSay] = useState('')
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => setOpen((x) => first ?? x), [first])

  const { schedulesPaused: paused, schedules } = app.settings
  const runs = app.automations.runs
  const live = schedules.filter((s) => !s.ended).sort((a, b) => Number(b.enabled) - Number(a.enabled) || (nextOf(app, a) ?? Infinity) - (nextOf(app, b) ?? Infinity))
  const ended = schedules.filter((s) => s.ended).sort((a, b) => b.ended!.at - a.ended!.at)
  const waits = runs.filter((r) => waiting(r) > 0)
  const ids = new Set(schedules.map((s) => s.id))
  /** Runs of automations that are gone, and emails written in chats. */
  const rest = runs.filter((r) => !ids.has(r.automationId) && !waits.includes(r))
  const shown = runs.find((r) => r.id === run)
  const openRun = (r: AutomationRunView) => {
    setRun(r.id)
    if (!r.read) api.automations.markRead(r.id).then(onState, onError)
  }
  const send = () => {
    const text = say.trim()
    if (!text) return
    setSay('')
    onSay(text)
  }
  const row = (s: Automation) => <AutomationRow key={s.id} app={app} s={s} runs={runs.filter((r) => r.automationId === s.id)} open={open === s.id} onOpen={() => setOpen(open === s.id ? null : s.id)} onEdit={() => setEdit({ value: s })} onRun={openRun} onState={onState} onError={onError} />

  return (
    <div className="page-scroll">
      <div className="page-drag" />
      <div className="projects-page tasks-page autos-page">
        <header className="projects-head">
          <div>
            <h1>{t('shell.rail.automations')}</h1>
            <p className="muted">{t('shell.auto.intro')}</p>
          </div>
          <div className="auto-acts">
            {app.automations.unread > 0 && (
              <button className="btn ghost" onClick={() => api.automations.markRead('all').then(onState, onError)}>
                {t('auto.inbox.markAllRead')}
              </button>
            )}
            {live.length > 0 && !paused && (
              <button className="btn" onClick={() => api.schedules.pause(true).then(onState, onError)}>
                {t('auto.pauseAll')}
              </button>
            )}
            <button className="btn" onClick={() => setEdit({ value: blankAutomation(), fresh: true })}>
              {t('auto.byHand')}
            </button>
          </div>
        </header>

        {paused && (
          <div className="notice auto-paused" role="status">
            <AppIcon name="pause" size={18} />
            <span>{t('auto.allPaused')}</span>
            <button className="btn primary" onClick={() => api.schedules.pause(false).then(onState, onError)}>
              {t('auto.goOn')}
            </button>
          </div>
        )}

        <form className="auto-say" onSubmit={(e) => (e.preventDefault(), send())}>
          <input ref={box} value={say} aria-label={t('auto.say')} placeholder={t('auto.sayHint')} onChange={(e) => setSay(e.target.value)} />
          <button className="send" type="submit" disabled={!say.trim()} aria-label={t('auto.sayGo')} title={t('auto.sayGo')}>
            <AppIcon name="send" size={18} />
          </button>
        </form>
        {live.filter((s) => !s.brief).length === 0 && (
          <div className="quick-chips auto-starters" role="group" aria-label={t('auto.starters')}>
            {STARTERS.map((x) => (
              <button key={x} className="chip" onClick={() => (setSay(t(`auto.starter.${x}`)), box.current?.focus())}>
                {t(`auto.starter.${x}`)}
              </button>
            ))}
          </div>
        )}

        {waits.length > 0 && (
          <section className="task-group" aria-label={t('shell.tasks.needsYou')}>
            <div className="project-chats-head">
              <h2>{t('shell.tasks.needsYou')}</h2>
              <span className="muted">{waits.length}</span>
            </div>
            <RunList runs={waits} onRun={openRun} />
          </section>
        )}

        <section className="task-group" aria-label={t('auto.yours')}>
          <div className="project-chats-head">
            <h2>{t('auto.yours')}</h2>
            <span className="muted">{live.length || ''}</span>
          </div>
          {live.length ? <ul className="autos">{live.map(row)}</ul> : <p className="muted project-none">{t('auto.none')}</p>}
        </section>

        {ended.length > 0 && (
          <Folded title={t('auto.over')} count={ended.length} open={over || ended.some((s) => s.id === open)} onOpen={() => setOver(!over)}>
            <ul className="autos">{ended.map(row)}</ul>
          </Folded>
        )}
        {rest.length > 0 && (
          <Folded title={t('auto.earlier')} count={rest.length} open={earlier} onOpen={() => setEarlier(!earlier)}>
            <RunList runs={rest} onRun={openRun} />
          </Folded>
        )}
      </div>
      {edit && <AutomationEditor app={app} value={edit.value} fresh={edit.fresh} onClose={() => setEdit(null)} onState={onState} onError={onError} />}
      {shown && <RunDialog app={app} run={shown} onClose={() => setRun(null)} onState={onState} onError={onError} onChat={onChat} />}
    </div>
  )
}

const nextOf = (app: AppState, s: Automation) => app.schedules.find((x) => x.id === s.id)?.nextRun

function Folded({ title, count, open, onOpen, children }: { title: string; count: number; open: boolean; onOpen: () => void; children: React.ReactNode }) {
  return (
    <section className="task-group" aria-label={title}>
      <button className="auto-fold" aria-expanded={open} onClick={onOpen}>
        <AppIcon name={open ? 'down' : 'right'} size={16} />
        <h2>{title}</h2>
        <span className="muted">{count}</span>
      </button>
      <Fold open={open}>{children}</Fold>
    </section>
  )
}

/** One automation: a line, and on a press what it does, its runs, and what can be done with it. */
function AutomationRow({ app, s, runs, open, onOpen, onEdit, onRun, onState, onError }: { app: AppState; s: Automation; runs: AutomationRunView[]; open: boolean; onOpen: () => void; onEdit: () => void; onRun: (r: AutomationRunView) => void; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const { t } = useT()
  const say = useAutomationText()
  const st = app.schedules.find((x) => x.id === s.id)
  const on = s.enabled && !s.ended
  const facts = [say.when(s), say.state(s, app)].filter(Boolean).join(' · ')
  const toggle = (v: boolean) => (v && !canTurnOn(s) ? onEdit() : void turn(s, v).then(onState, onError))
  const missing = !s.prompt.trim() ? t('settings.data.writePrompt') : s.trigger === 'mail' && !app.settings.mail.accounts.some((a) => a.id === s.mailTrigger.account) ? t('settings.auto.chooseTriggerAccount') : null
  return (
    <li className={`auto-item ${on && !app.settings.schedulesPaused ? '' : 'off'} ${open ? 'open' : ''}`}>
      <div className="auto-line">
        <button className="auto-open" aria-expanded={open} onClick={onOpen}>
          <span className="task-mark">
            <AppIcon name={automationIcon(s)} size={18} />
          </span>
          <span className="project-chat-text">
            <b>{s.name || t('settings.data.schedule')}</b>
            <span className="muted small">{missing ?? facts}</span>
          </span>
        </button>
        {st?.running ? (
          <span className="dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        ) : (
          s.kind !== 'reminder' && (
            <button className="icon-btn" disabled={!!missing} title={t('settings.data.runNow')} aria-label={`${t('settings.data.runNow')}: ${s.name}`} onClick={() => api.schedules.runNow(s.id).then(onState, onError)}>
              <AppIcon name="play" size={18} />
            </button>
          )
        )}
        <Toggle label={t('settings.data.enableSchedule', { name: s.name })} value={on} onChange={toggle} />
      </div>
      <Fold open={open}>
        <div className="auto-more">
          <p className="auto-words">{s.prompt}</p>
          {s.until !== null && !s.ended && <p className="muted small">{t('auto.ends', { when: say.at(s.until) })}</p>}
          {st?.error && <div className="notice notice-error small">{t('settings.data.lastRunFailed', { error: st.error })}</div>}
          {runs.length > 0 ? <RunList runs={runs.slice(0, 8)} onRun={onRun} plain /> : s.kind !== 'reminder' && <p className="muted small">{t('auto.noRuns')}</p>}
          <div className="auto-more-acts">
            <button className="btn" onClick={onEdit}>
              {t('auto.change')}
            </button>
            <button className="link danger small" onClick={() => confirm(t('settings.data.removeScheduleConfirm', { name: s.name })) && void api.schedules.remove(s.id).then(onState, onError)}>
              {t('common.remove')}
            </button>
          </div>
        </div>
      </Fold>
    </li>
  )
}

function RunList({ runs, onRun, plain }: { runs: AutomationRunView[]; onRun: (r: AutomationRunView) => void; /** Under their automation, so without its name. */ plain?: boolean }) {
  const { t } = useT()
  const fmt = useFormat()
  return (
    <ul className={`auto-runs ${plain ? 'plain' : ''}`}>
      {runs.map((r) => {
        const n = waiting(r)
        return (
          <li key={r.id}>
            <button className={`auto-run ${r.read && !n ? '' : 'unread'}`} onClick={() => onRun(r)}>
              {!plain && (
                <span className="task-mark">
                  <AppIcon name={n ? 'mail' : r.automationId ? 'automations' : 'chats'} size={16} />
                </span>
              )}
              <span className="auto-run-text">
                <span className="auto-run-top">
                  <span className="auto-run-name">{plain ? fmt.date(r.startedAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : r.name}</span>
                  {n > 0 && <span className="badge warn">{t('auto.inbox.toReview', { count: n })}</span>}
                  {r.nothing ? <span className="muted small">{t('auto.nothingNew')}</span> : (r.status !== 'done' || !n) && <RunBadge run={r} />}
                  <span className="spacer" />
                  <span className="muted small">{fmt.ago(r.startedAt)}</span>
                </span>
                {(r.error || r.summary) && <span className="auto-run-summary muted small">{r.error || r.summary}</span>}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
