import { createContext, useContext, useMemo, useState } from 'react'
import { planAutomation, type AutomationSpec } from '@harness/core/automations'
import type { AppState } from '../../../shared/ipc'
import { automationIcon, canTurnOn, openAutomations, turn, useAutomationText } from '../lib/automations'
import { useT } from '../lib/i18n'
import { AutomationEditor } from './AutomationEditor'
import { DraftCard } from './AutomationsPanel'
import { Toggle } from './fields'
import { AppIcon } from './icons'

interface Acts {
  app: AppState
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

/** The app's state for the automation cards in a chat, so the rest of the chat needn't follow it. */
export const AutomationActs = createContext<Acts | null>(null)

/** An automation set up in a chat, as it is now: what it does, when, and a way to change it or turn it off. */
export function AutomationCard({ id, name, change }: { id: string; name: string; change: 'made' | 'changed' | 'removed' }) {
  const { t } = useT()
  const say = useAutomationText()
  const acts = useContext(AutomationActs)
  const [edit, setEdit] = useState(false)
  const s = acts?.app.settings.schedules.find((x) => x.id === id)
  if (!acts || !s)
    return (
      <div className="auto-card gone muted small">
        <AppIcon name="automations" size={16} />
        {t('auto.card.removed', { name })}
      </div>
    )
  const { app, onState, onError } = acts
  const on = s.enabled && !s.ended
  const state = say.state(s, app)
  return (
    <section className={`auto-card ${on ? '' : 'off'}`} aria-label={s.name}>
      <header>
        <span className="task-mark">
          <AppIcon name={automationIcon(s)} size={18} />
        </span>
        <span className="project-chat-text">
          <b className="ellipsis">{s.name}</b>
          <span className="muted small">{[say.when(s), state].filter(Boolean).join(' · ')}</span>
        </span>
        <Toggle label={t('settings.data.enableSchedule', { name: s.name })} value={on} onChange={(v) => (v && !canTurnOn(s) ? setEdit(true) : void turn(s, v).then(onState, onError))} />
      </header>
      {/* A card about a change says so little that the words would only repeat. */}
      {change === 'made' && <p className="auto-words">{s.prompt}</p>}
      <footer>
        <button className="link small" onClick={() => setEdit(true)}>
          {t('auto.change')}
        </button>
        <button className="link small" onClick={() => openAutomations(id)}>
          {t('auto.card.all')}
        </button>
      </footer>
      {edit && <AutomationEditor app={app} value={s} onClose={() => setEdit(false)} onState={onState} onError={onError} />}
    </section>
  )
}

/** The line over what an automation says in the main chat. */
export function AutomationMark({ auto }: { auto: { id: string; name: string } }) {
  const { t } = useT()
  const s = useContext(AutomationActs)?.app.settings.schedules.find((x) => x.id === auto.id)
  return (
    <button className="brief-mark muted small as-link" title={t('auto.card.all')} onClick={() => openAutomations(auto.id)}>
      <AppIcon name={s ? automationIcon(s) : 'automations'} size={16} />
      {auto.name}
    </button>
  )
}

/** The emails a run wrote, under what it said: read them, change them, send them. */
export function AutomationDrafts({ runId }: { runId: string }) {
  const acts = useContext(AutomationActs)
  const run = acts?.app.automations.runs.find((r) => r.id === runId)
  const drafts = run?.drafts.filter((d) => d.status !== 'skipped') ?? []
  if (!acts || !run || !drafts.length) return null
  return (
    <div className="chat-drafts">
      {drafts.map((d) => (
        <DraftCard key={d.id} app={acts.app} runId={run.id} draft={d} busy={false} onState={acts.onState} onError={acts.onError} />
      ))}
    </div>
  )
}

/** What would be set up, before you allow it: the same facts as on the card afterwards. */
export function AutomationPreview({ input, name }: { input: Record<string, unknown>; name: string }) {
  const say = useAutomationText()
  const app = useContext(AutomationActs)?.app
  const base = app?.settings.schedules.find((x) => x.id === input.id) ?? null
  const plan = useMemo(() => {
    try {
      const accounts = (app?.settings.mail.accounts ?? []).filter((a) => a.enabled)
      return planAutomation(input as AutomationSpec, base, { now: Date.now(), id: 'new', cwd: '', accounts })
    } catch {
      return base
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input])
  if (!plan) return <pre className="approval-preview">{name}</pre>
  return (
    <div className="auto-card ask">
      <header>
        <span className="task-mark">
          <AppIcon name={automationIcon(plan)} size={18} />
        </span>
        <span className="project-chat-text">
          <b className="ellipsis">{plan.name}</b>
          <span className="muted small">{say.when(plan)}</span>
        </span>
      </header>
      <p className="auto-words">{plan.prompt}</p>
    </div>
  )
}
