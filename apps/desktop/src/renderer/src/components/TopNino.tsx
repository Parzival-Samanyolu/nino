import { useEffect, useMemo, useRef, useState } from 'react'
import type { TaskItem } from '@harness/core/tasks'
import type { AppState } from '../../../shared/ipc'
import type { LiveState } from '../App'
import { openAutomations } from '../lib/automations'
import { api } from '../lib/api'
import { useCast } from '../lib/cast'
import { useT } from '../lib/i18n'
import { useNinoStatus } from '../lib/nino-status'
import { TASK_STATE } from '../lib/task-state'
import { useWhen } from '../lib/when'
import { HelperFace } from './Helper'
import { AppIcon, type AppIconName } from './icons'
import { Nino } from './Nino'
import { boardOf } from './TasksPage'

interface Props {
  app: AppState
  live: LiveState
  /** An approval or question is open in this chat. */
  waiting: 'approval' | 'question' | null
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  /** Shows a task: its chat, or what a job of the main chat does. */
  onTask: (x: TaskItem) => void
}

/** Rows of one kind in her panel; the Tasks page has the rest. */
const MAX = 4
const SIZE = 80
const keyOf = (x: TaskItem) => x.workId ?? x.runId ?? x.sessionId
const ICON: Partial<Record<TaskItem['state'], AppIconName>> = { approval: 'shield', question: 'chats', review: 'mail' }

/** Nino, or whoever you chose, at the top of a chat: what she does under her, and a press opens all she has going. */
export function TopNino({ app, live, waiting, onState, onError, onTask }: Props) {
  const { t } = useT()
  const cast = useCast()
  const at = useWhen()
  const now = useNinoStatus(app, live, waiting)
  const [open, setOpen] = useState(false)
  const spot = useRef<HTMLDivElement>(null)
  const face = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => !spot.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Closes her panel only: a turn goes on, and an approval stays open.
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
      face.current?.focus()
    }
    window.addEventListener('pointerdown', out, true)
    window.addEventListener('keydown', key, true)
    return () => (window.removeEventListener('pointerdown', out, true), window.removeEventListener('keydown', key, true))
  }, [open])

  const { needsYou, working } = useMemo(() => boardOf(app), [app])
  const next = app.schedules.filter((s) => s.nextRun).sort((a, b) => a.nextRun! - b.nextRun!)[0]
  const nextName = next && app.settings.schedules.find((s) => s.id === next.id)?.name
  const { move } = app.settings.appearance.nino
  const needs = needsYou.length > 0 || !!now.waiting
  const go = (act: () => void) => () => (setOpen(false), act())
  const row = (x: TaskItem) => {
    const waits = x.state !== 'working'
    return (
      <div key={keyOf(x)} className="top-nino-line">
        <button className="top-nino-row" onClick={go(() => onTask(x))}>
          {waits ? <AppIcon name={ICON[x.state] ?? 'bell'} size={18} /> : <i className="top-nino-spin" />}
          <span>
            <span className="ellipsis">{x.title}</span>
            {waits && <small className="ellipsis">{t(TASK_STATE[x.state], { count: x.count ?? 0 })}</small>}
          </span>
          {waits && <i className="top-nino-beat" />}
        </button>
        {x.workId && (
          <button className="work-stop" title={t('common.stop')} aria-label={`${t('common.stop')}: ${x.title}`} onClick={() => void api.works.stop(x.workId!).then(onState, onError)}>
            <AppIcon name="stop" size={18} />
          </button>
        )}
      </div>
    )
  }
  return (
    <div ref={spot} className="top-nino">
      <button ref={face} className="top-nino-face" aria-expanded={open} aria-label={[cast.main.name, now.text || (needs ? t('shell.tasks.needsYou') : '')].filter(Boolean).join(': ')} title={cast.main.name} onClick={() => setOpen(!open)}>
        <Nino size={SIZE} mood={now.mood} move={move} />
        {now.helping > 0 && (
          <span className="top-nino-helper">
            <HelperFace size={Math.round(SIZE * 0.5)} state={now.waiting ? 'awaiting' : 'running'} move={move} />
          </span>
        )}
        {needs && <i className="top-nino-dot" />}
      </button>
      {now.text && !open && (
        // Announced by the chat's own live region.
        <span key={now.text} className="top-nino-says" aria-hidden>
          <span className={`status-text ${now.working && !now.waiting ? 'busy' : ''}`}>{now.text}</span>
        </span>
      )}
      {open && (
        <div className="top-nino-card" role="group" aria-label={cast.main.name}>
          {needsYou.length > 0 && (
            <section>
              <h3>{t('shell.tasks.needsYou')}</h3>
              {needsYou.slice(0, MAX).map(row)}
            </section>
          )}
          {working.length > 0 && (
            <section>
              <h3>{t('shell.tasks.working')}</h3>
              {working.slice(0, MAX).map(row)}
            </section>
          )}
          {nextName && (
            <section>
              <button className="top-nino-row" onClick={go(() => openAutomations(next.id))}>
                <AppIcon name="clock" size={18} />
                <span>
                  <span className="ellipsis">{nextName}</span>
                  <small className="ellipsis">{at(next.nextRun!)}</small>
                </span>
              </button>
            </section>
          )}
          {!needsYou.length && !working.length && !nextName && <p className="muted">{t('work.calm')}</p>}
        </div>
      )}
    </div>
  )
}
