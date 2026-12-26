import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { AppState, ChatMessage, Checkpoint, PermissionAnswer, PermissionRequest, WorkSteps, WorkView } from '../../../shared/ipc'
import type { LiveState } from '../App'
import { api } from '../lib/api'
import { useCast } from '../lib/cast'
import { basename } from '../lib/format'
import { useT } from '../lib/i18n'
import { Markdown } from '../lib/Markdown'
import { PLAIN_TOOLS } from '../lib/tool-names'
import { Approval } from './Approval'
import { Fold } from './Fold'
import { AppIcon } from './icons'
import { Question } from './Question'
import { UndoDialog } from './UndoDialog'

// Jobs in the background of a chat: a line where one was started, a row over the message box while
// it runs (with what it asks you), and its report where it ended.

interface WorkCtx {
  app: AppState
  lives: Record<string, LiveState>
  /** Approvals of every chat; a job's are answered in its row. */
  pending: { sessionId: string; request: PermissionRequest }[]
  onAnswer: (sessionId: string, callId: string, a: PermissionAnswer) => void
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

export const WorkContext = createContext<WorkCtx | null>(null)

const busy = (app: AppState, id: string) => app.runningSessions.includes(id)

/** What a job does right now, in a few words. */
function useStep(id: string): string {
  const { t } = useT()
  const live = useContext(WorkContext)?.lives[id]
  const tool = live && Object.values(live.tools).findLast((x) => !x.done)
  if (tool) return `${PLAIN_TOOLS[tool.name] ? t(PLAIN_TOOLS[tool.name]!) : tool.name} ${tool.subject.replace(/\s+/g, ' ')}`.trim()
  return t(live?.streamText ? 'shell.status.writing' : 'shell.status.thinking')
}

/** m:ss since `from`, going on by itself. */
function Clock({ from }: { from: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const s = Math.max(0, Math.floor((now - from) / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  return <span className="muted small work-clock">{s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`}</span>
}

const Dots = () => (
  <span className="dots" aria-hidden>
    <i />
    <i />
    <i />
  </span>
)

/** Over the message box: what runs in the background of this chat, and what it needs from you. */
export function WorkRows() {
  const ctx = useContext(WorkContext)
  const { t } = useT()
  if (!ctx) return null
  const { app } = ctx
  const rows = app.works.filter((w) => w.chat === app.session?.meta.id && busy(app, w.id))
  if (!rows.length) return null
  return (
    <div className="work-rows" role="group" aria-label={t('work.running')}>
      {rows.map((w) => (
        <WorkRow key={w.id} work={w} />
      ))}
    </div>
  )
}

function WorkRow({ work }: { work: WorkView }) {
  const { app, pending, onAnswer, onState, onError } = useContext(WorkContext)!
  const { t } = useT()
  const cast = useCast()
  const step = useStep(work.id)
  const [open, setOpen] = useState(false)
  const approval = pending.find((p) => p.sessionId === work.id)?.request
  const question = app.questions.find((q) => q.sessionId === work.id)?.request
  const asks = !!approval || !!question
  return (
    <section className={`work-row ${asks ? 'asks' : ''}`} aria-label={work.title}>
      <header>
        <button className="work-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          {asks ? <AppIcon name={approval ? 'shield' : 'chats'} size={16} /> : <Dots />}
          <b className="ellipsis">{work.title}</b>
          <span className="muted small ellipsis work-step-now">{approval ? t('shell.status.waiting') : question ? t('shell.status.question') : step}</span>
        </button>
        <Clock from={work.startedAt} />
        <button className="work-stop" title={t('common.stop')} aria-label={`${t('common.stop')}: ${work.title}`} onClick={() => void api.works.stop(work.id).then(onState, onError)}>
          <AppIcon name="stop" size={18} />
        </button>
      </header>
      {approval && <Approval keepFocus key={approval.callId} request={approval} who={cast.main.name} onAnswer={(a) => onAnswer(work.id, approval.callId, a)} />}
      {question && <Question keepFocus key={question.callId} request={question} onAnswer={(text) => void api.agent.answer(work.id, question.callId, text).then(onState, onError)} />}
      <Fold open={open && !asks}>
        <Steps id={work.id} />
      </Fold>
    </section>
  )
}

/** Where a job was started, as it stands now. Opens to what it did. */
export function WorkTile({ id, title }: { id: string; title: string }) {
  const ctx = useContext(WorkContext)
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const work = ctx?.app.works.find((w) => w.id === id)
  const running = !!ctx && busy(ctx.app, id)
  const state = running ? '' : !work || work.ended === 'done' ? t('common.done') : t(work.ended === 'aborted' ? 'shell.tasks.stopped' : 'shell.tasks.failed')
  return (
    <div className="tool work-tile">
      <div className="tool-top">
        <button className="tool-head" aria-expanded={open} disabled={!work} onClick={() => setOpen(!open)}>
          <span className="tool-glyph" aria-hidden>
            {running ? <Dots /> : <AppIcon name={!work || work.ended === 'done' ? 'check' : 'close'} />}
          </span>
          <b className="tool-plain">{t('chat.tool.startWork')}</b>
          <span className="tool-subject">{title}</span>
          <span className="spacer" />
          <span className="muted small">{state}</span>
        </button>
      </div>
      <Fold open={open}>
        <Steps id={id} />
      </Fold>
    </div>
  )
}

/** Everything a job did so far: what it said and the tools it used. */
function Steps({ id }: { id: string }) {
  const ctx = useContext(WorkContext)
  const { t } = useT()
  const [got, setGot] = useState<WorkSteps | null>(null)
  const live = ctx?.lives[id]
  // Read again after each step.
  const done = live ? Object.values(live.tools).filter((x) => x.done).length : 0
  const running = !!ctx && busy(ctx.app, id)
  useEffect(() => {
    let on = true
    api.works.read(id).then((s) => on && setGot(s), () => {})
    return () => void (on = false)
  }, [id, done, running])
  if (!got) return null
  const results = new Map(got.messages.flatMap((m) => (m.role === 'tool' ? [[m.toolCallId, m.content] as const] : [])))
  const rows = got.messages.flatMap((m, i) => {
    if (m.role === 'user') return i === 0 || !m.synthetic ? [<p key={i} className="work-told muted small">{m.content}</p>] : []
    if (m.role !== 'assistant') return []
    return [
      ...(m.content.trim() ? [<div key={i} className="work-said"><Markdown text={m.content} /></div>] : []),
      ...(m.toolCalls ?? []).filter((c) => c.name !== 'todo_write').map((c) => {
        const d = got.displays[c.id]
        const failed = results.get(c.id)?.startsWith('Error:')
        const pending = running && !results.has(c.id)
        return (
          <div key={`${i}:${c.id}`} className="work-step">
            <span className="tool-glyph" aria-hidden>
              {pending ? <Dots /> : <AppIcon name={failed ? 'close' : 'check'} size={15} />}
            </span>
            <span>{d?.kind === 'diff' ? t('shell.tool.changed', { file: basename(d.path) }) : PLAIN_TOOLS[c.name] ? t(PLAIN_TOOLS[c.name]!) : c.name}</span>
            {d?.kind === 'diff' ? (
              <span className="diffstat">
                <span className="add">+{d.added}</span> <span className="del">−{d.removed}</span>
              </span>
            ) : (
              <span className="muted ellipsis">{subjectOf(c.arguments)}</span>
            )}
          </div>
        )
      }),
    ]
  })
  return (
    <div className="work-steps" tabIndex={0} aria-label={t('work.steps')}>
      {rows}
      {running && live?.streamText && <div className="work-said"><Markdown text={live.streamText} /></div>}
    </div>
  )
}

function subjectOf(args: string): string {
  try {
    const i = JSON.parse(args || '{}') as Record<string, unknown>
    return String(i.path ?? i.command ?? i.pattern ?? i.query ?? i.url ?? i.title ?? i.description ?? i.prompt ?? i.text ?? '').replace(/\s+/g, ' ').slice(0, 200)
  } catch {
    return ''
  }
}

type Work = NonNullable<Extract<ChatMessage, { role: 'user' }>['work']>

/** A job that ended: what came out, what it did, and a way to undo its changes. */
export function WorkCard({ work, fresh, chat, onState, onError }: { work: Work; fresh: boolean; /** It ran in a chat of its own, which still exists. */ chat: boolean; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const { t } = useT()
  const ctx = useContext(WorkContext)
  const long = work.report.length > 600
  const [all, setAll] = useState(false)
  const [steps, setSteps] = useState(false)
  const [undo, setUndo] = useState<{ checkpoint: Checkpoint; cwd: string } | null>(null)
  const mine = useMemo(() => ctx?.app.works.find((w) => w.id === work.sessionId), [ctx?.app.works, work.sessionId])
  const askUndo = () =>
    void api.works.read(work.sessionId).then((s) => {
      const turns = (s?.checkpoints ?? []).filter((c) => Object.keys(c.files).length).sort((a, b) => b.at - a.at)
      if (s && turns.length) setUndo({ checkpoint: { at: 0, files: Object.assign({}, ...turns.map((c) => c.files)) }, cwd: s.cwd })
    }, onError)
  return (
    <section className={`work-card ${fresh ? 'fresh' : ''} ${work.ok ? '' : 'failed'}`} aria-label={work.title}>
      <header>
        <span className={`task-mark ${work.ok ? '' : 'needs'}`}>
          <AppIcon name={work.ok ? 'check' : work.stopped ? 'stop' : 'close'} size={16} />
        </span>
        <b className="ellipsis" title={work.title}>
          {work.title}
        </b>
        <span className="muted small">{t(work.ok ? 'common.done' : work.stopped ? 'shell.tasks.stopped' : 'shell.tasks.failed')}</span>
        {chat && (
          <button className="btn" onClick={() => void api.sessions.open(work.sessionId).then(onState, onError)}>
            {t('common.open')}
          </button>
        )}
      </header>
      {work.report.trim() && (
        <div className={`work-report ${long && !all ? 'cut' : ''}`}>
          <Markdown text={work.report} />
        </div>
      )}
      <footer>
        {long && (
          <button className="link small" onClick={() => setAll(!all)}>
            {t(all ? 'home.reportLess' : 'home.reportMore')}
          </button>
        )}
        {mine && (
          <button className="link small" aria-expanded={steps} onClick={() => setSteps(!steps)}>
            {t('work.steps')}
          </button>
        )}
        {!!work.files && <span className="muted small">{t('work.files', { count: work.files })}</span>}
        {!!work.files && mine && (mine.undone ? <span className="muted small">{t('work.undone')}</span> : <button className="link small" onClick={askUndo}>{t('chat.undo.button')}</button>)}
      </footer>
      <Fold open={steps}>
        <Steps id={work.sessionId} />
      </Fold>
      {undo && <UndoDialog checkpoint={undo.checkpoint} cwd={undo.cwd} onCancel={() => setUndo(null)} onConfirm={() => api.works.undo(work.sessionId).then((s) => (setUndo(null), onState(s)), (e: unknown) => (setUndo(null), onError(e)))} />}
    </section>
  )
}
