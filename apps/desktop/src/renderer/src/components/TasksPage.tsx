import { TASK_STATE } from '../lib/task-state'
import { useMemo, useState } from 'react'
import { DONE_DAYS, taskBoard, type TaskBoard, type TaskItem } from '@harness/core/tasks'
import type { AppState } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import type { LiveState } from '../App'
import { api } from '../lib/api'
import { useCast } from '../lib/cast'
import { useFormat, useT } from '../lib/i18n'
import { RunDialog } from './AutomationsPanel'
import { AppIcon, type AppIconName } from './icons'
import { Nino } from './Nino'
import { Notices } from './Notices'
import { WorkDetails } from './Works'

interface Props {
  app: AppState
  /** The job of the main chat that starts unfolded. */
  work?: string
  live: LiveState
  onDismiss: (id: number) => void
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  onSettings: (tab: string) => void
  /** Shows the chat that was opened. */
  onChat: (s: AppState) => void
}

/** Every chat's and automation's state, in all projects. */
export function boardOf(app: AppState): TaskBoard {
  const bots = app.bots.flatMap((b) => b.threads.map((x) => ({ ...x, updatedAt: x.updatedAt })))
  const chats = [...app.projects.flatMap((p) => p.sessions.map((s) => ({ ...s, projectId: p.id }))), ...app.looseChats.map((s) => ({ ...s, projectId: undefined }))]
  // A bot's threads count only while they're busy: its page keeps the rest.
  const live = bots.filter((x) => app.runningSessions.includes(x.id) || app.awaitingSessions.includes(x.id))
  return taskBoard({ chats: [...chats, ...live, ...app.works.filter((w) => !w.run).map((w) => ({ ...w, work: { chat: w.chat } }))], running: app.runningSessions, awaiting: app.awaitingSessions, questions: app.questions.map((q) => q.sessionId), runs: app.automations.runs, main: app.main.id, now: Date.now() })
}

const ICON: Record<TaskItem['state'], AppIconName> = { approval: 'shield', question: 'chats', review: 'file', working: 'bolt', done: 'check', stopped: 'stop', failed: 'close' }

const waits = (x: TaskItem) => x.state === 'approval' || x.state === 'question' || x.state === 'review'

/** What needs you, what's being worked on and what's done, in every project. */
export function TasksPage({ app, work, live, onDismiss, onState, onError, onSettings, onChat }: Props) {
  const { t } = useT()
  const fmt = useFormat()
  const cast = useCast()
  const [run, setRun] = useState<string | null>(null)
  const [unfolded, setUnfolded] = useState<string | null>(work ?? null)
  const board = useMemo(() => boardOf(app), [app])
  const shown = app.automations.runs.find((r) => r.id === run)
  const { show, move } = app.settings.appearance.nino
  const open = (x: TaskItem) => {
    // Emails to look over, and a run whose chat is gone, open as the run.
    if (x.runId && (x.state === 'review' || x.state === 'failed')) {
      setRun(x.runId)
      const r = app.automations.runs.find((y) => y.id === x.runId)
      if (r && !r.read) api.automations.markRead(r.id).then(onState, onError)
      return
    }
    api.sessions.open(x.sessionId).then(onChat, onError)
  }
  // What the main chat works on in the background unfolds here: that chat only shows what came of it.
  const folds = (x: TaskItem) => !!x.workId && !x.runId && x.sessionId === app.main.id && !waits(x)
  const row = (x: TaskItem) => (
    <li key={x.runId ?? x.workId ?? x.sessionId}>
      <button onClick={() => (folds(x) ? setUnfolded(unfolded === x.workId ? null : x.workId!) : open(x))} aria-expanded={folds(x) ? unfolded === x.workId : undefined}>
        {x.state === 'working' && show ? <Nino size={30} mood="thinking" move={move} /> : <span className={`task-mark ${waits(x) ? 'needs' : ''}`}><AppIcon name={ICON[x.state]} size={16} /></span>}
        <span className="project-chat-text">
          <b>{x.title}</b>
          <span className="muted small">
            {x.state !== 'done' && `${t(TASK_STATE[x.state], { count: x.count ?? 0 })} · `}
            {x.runId ? t('shell.rail.automations') : (app.projects.find((p) => p.id === x.projectId)?.name ?? (x.sessionId === app.main.id ? cast.main.name : t('shell.side.loose')))}
          </span>
        </span>
        <span className="muted small">{x.state === 'working' ? '' : fmt.ago(x.at)}</span>
      </button>
      {folds(x) && unfolded === x.workId && <WorkDetails id={x.workId!} onChat={() => open(x)} />}
    </li>
  )
  const list = (title: MessageKey, items: TaskItem[], none: MessageKey, hint?: string) => (
    <section className="task-group" aria-label={t(title)}>
      <div className="project-chats-head">
        <h2>{t(title)}</h2>
        <span className="muted">{hint ?? (items.length || '')}</span>
      </div>
      {items.length ? <ul className="project-chats tasks">{items.map(row)}</ul> : <p className="muted project-none">{t(none)}</p>}
    </section>
  )
  return (
    <div className="page-scroll">
      <div className="page-drag" />
      <div className="projects-page tasks-page">
        <header className="projects-head">
          <div>
            <h1>{t('shell.rail.tasks')}</h1>
          </div>
        </header>
        <Notices app={app} live={live} onDismiss={onDismiss} onSettings={onSettings} />
        {list('shell.tasks.needsYou', board.needsYou, 'shell.tasks.noneNeeds')}
        {list('shell.tasks.working', board.working, 'shell.tasks.noneWorking')}
        {list('common.done', board.done, 'shell.tasks.noneDone', t('shell.tasks.lastDays', { count: DONE_DAYS }))}
      </div>
      {shown && <RunDialog app={app} run={shown} onClose={() => setRun(null)} onState={onState} onError={onError} onChat={onChat} />}
    </div>
  )
}
