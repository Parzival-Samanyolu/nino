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
import { HelperFace } from './Helper'
import { AppIcon } from './icons'
import { Question } from './Question'
import { UndoDialog } from './UndoDialog'

// Jobs in the background of a chat: a line where one was started, a row over the message box while
// it runs (with what it asks you), and its report where it ended. In the main chat only Nino shows:
// she asks and tells the result herself, and what a job does is on the Tasks page.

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
  const ctx = useContext(WorkContext)
  const checking = ctx?.app.works.find((w) => w.id === id)?.checking
  const live = ctx?.lives[id]
  if (checking) return t('work.checking', { command: checking })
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
  const { app, pending } = ctx
  const home = app.session?.meta.id === app.main.id
  const asks = (id: string) => pending.some((p) => p.sessionId === id) || app.questions.some((q) => q.sessionId === id)
  const rows = app.works.filter((w) => w.chat === app.session?.meta.id && busy(app, w.id) && (!home || asks(w.id)))
  if (!rows.length) return null
  return (
    <div className="work-rows" role="group" aria-label={t('work.running')}>
      {rows.map((w) => (
        <WorkRow key={w.id} work={w} plain={home} />
      ))}
    </div>
  )
}

function WorkRow({ work, plain }: { work: WorkView; /** Nino asks, with nothing about a job around it. */ plain: boolean }) {
  const { app, pending, onAnswer, onState, onError } = useContext(WorkContext)!
  const { t } = useT()
  const cast = useCast()
  const step = useStep(work.id)
  const faces = app.settings.appearance.nino
  const [open, setOpen] = useState(false)
  const approval = pending.find((p) => p.sessionId === work.id)?.request
  const question = app.questions.find((q) => q.sessionId === work.id)?.request
  const asks = !!approval || !!question
  return (
    <section className={`work-row ${asks ? 'asks' : ''} ${plain ? 'plain' : ''}`} aria-label={work.title}>
      {plain ? <p className="muted small ellipsis">{work.title}</p> : (
      <header>
        <button className="work-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          {faces.show ? <HelperFace size={30} state={asks ? 'awaiting' : 'running'} move={faces.move} /> : asks ? <AppIcon name={approval ? 'shield' : 'chats'} size={16} /> : <Dots />}
          <span className="helper-name">{cast.helper.name}</span>
          <b className="ellipsis">{work.title}</b>
          <span className="muted small ellipsis work-step-now">{approval ? t('shell.status.waiting') : question ? t('shell.status.question') : step}</span>
        </button>
        <Clock from={work.startedAt} />
        <button className="work-stop" title={t('common.stop')} aria-label={`${t('common.stop')}: ${work.title}`} onClick={() => void api.works.stop(work.id).then(onState, onError)}>
          <AppIcon name="stop" size={18} />
        </button>
      </header>)}
      {approval && <Approval keepFocus key={approval.callId} request={approval} who={plain ? cast.main.name : cast.helper.name} onAnswer={(a) => onAnswer(work.id, approval.callId, a)} />}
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
function Steps({ id, onRead }: { id: string; onRead?: (s: WorkSteps | null) => void }) {
  const ctx = useContext(WorkContext)
  const { t } = useT()
  const [got, setGot] = useState<WorkSteps | null>(null)
  const live = ctx?.lives[id]
  // Read again after each step.
  const done = live ? Object.values(live.tools).filter((x) => x.done).length : 0
  const running = !!ctx && busy(ctx.app, id)
  const { checking, startedAt } = ctx?.app.works.find((w) => w.id === id) ?? {}
  useEffect(() => {
    let on = true
    api.works.read(id).then((s) => on && (setGot(s), onRead?.(s)), () => {})
    return () => void (on = false)
    // Whoever shows them only listens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, done, running, checking, startedAt])
  if (!got) return null
  const results = new Map(got.messages.flatMap((m) => (m.role === 'tool' ? [[m.toolCallId, m.content] as const] : [])))
  const rows = got.messages.flatMap((m, i) => {
    if (m.role === 'user' && m.check)
      return [
        <div key={i} className="work-step work-check">
          <span className="tool-glyph" aria-hidden>
            <AppIcon name={m.check.ok ? 'check' : 'close'} size={15} />
          </span>
          <span className="ellipsis" title={m.check.command}>{t(m.check.ok ? 'work.checkOk' : 'work.checkFailed', { command: m.check.command })}</span>
        </div>,
      ]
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
      {checking && (
        <div className="work-step work-check">
          <span className="tool-glyph" aria-hidden>
            <Dots />
          </span>
          <span className="ellipsis" title={checking}>{t('work.checking', { command: checking })}</span>
        </div>
      )}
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

/** Undoing what a job changed: `ask` opens the question, with every file it would put back. */
function useUndoWork(id: string, onState: (s: AppState) => void, onError: (e: unknown) => void) {
  const [undo, setUndo] = useState<{ checkpoint: Checkpoint; cwd: string } | null>(null)
  const ask = () =>
    void api.works.read(id).then((s) => {
      const turns = (s?.checkpoints ?? []).filter((c) => Object.keys(c.files).length).sort((a, b) => b.at - a.at)
      if (s && turns.length) setUndo({ checkpoint: { at: 0, files: Object.assign({}, ...turns.map((c) => c.files)) }, cwd: s.cwd })
    }, onError)
  const dialog = undo && <UndoDialog checkpoint={undo.checkpoint} cwd={undo.cwd} onCancel={() => setUndo(null)} onConfirm={() => api.works.undo(id).then((s) => (setUndo(null), onState(s)), (e: unknown) => (setUndo(null), onError(e)))} />
  return { ask, dialog }
}

type Work = NonNullable<Extract<ChatMessage, { role: 'user' }>['work']>

/** What came of a job of the main chat, as Nino's own message, with the line that takes its changes back. */
export function WorkMessage({ work, fresh, onState, onError }: { work: Work; fresh: boolean; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const { t } = useT()
  // You stopped it yourself, so there is nothing to tell.
  if (work.stopped && !work.files) return null
  // She looks it over first; her words come with her own message, and what it changed under them.
  if (work.quiet) return null
  const text = [work.ok || work.stopped ? '' : t('work.failed', { title: work.title }), work.stopped ? '' : work.report.trim()].filter(Boolean).join('\n\n')
  return (
    <>
      <div className={`assistant from-work ${fresh ? 'fresh' : ''}`}>
        <Markdown text={text || t('common.done')} />
      </div>
      <WorkFiles work={work} onState={onState} onError={onError} />
    </>
  )
}

/** How many files a job changed, with the line that takes its changes back. */
export function WorkFiles({ work, onState, onError }: { work: Work; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const { t } = useT()
  const mine = useContext(WorkContext)?.app.works.find((w) => w.id === work.sessionId)
  const { ask, dialog } = useUndoWork(work.sessionId, onState, onError)
  const page = useContext(WorkContext)?.app.preview
  const shows = page?.work === work.sessionId && !page.open
  if ((!work.files && !shows) || !mine) return null
  return (
    <>
      <div className={`revert-bar ${mine.undone ? 'undone' : ''}`}>
        {shows && (
          <button className="btn small preview-open" onClick={() => void api.preview.open(true).then(onState, onError)}>
            <AppIcon name="eye" size={16} /> {t('preview.open')}
          </button>
        )}
        {!!work.files && <span className="muted small">{mine.undone ? t('work.undone') : t('work.files', { count: work.files })}</span>}
        {!!work.files && !mine.undone && (
          <button className="link small undo-turn" onClick={ask}>
            <span aria-hidden>↶ </span>
            {t('chat.undo.button')}
          </button>
        )}
      </div>
      {dialog}
    </>
  )
}

/** Where the main chat shows what a job changed that she looked over herself: under the turn that did, for the job's last time only. */
export function lookedOver(messages: ChatMessage[], running: boolean): Map<number, Work[]> {
  const at = new Map<number, Work[]>()
  const last = new Map<string, number>()
  messages.forEach((m, i) => m.role === 'user' && m.work && last.set(m.work.sessionId, i))
  messages.forEach((m, i) => {
    if (m.role !== 'user' || !m.work?.quiet || last.get(m.work.sessionId) !== i) return
    const next = messages.findIndex((x, j) => j > i && x.role === 'user' && x.synthetic !== 'reminder' && !(x.work?.quiet) && !x.aside)
    if (next < 0 && running) return
    const end = next < 0 ? messages.length - 1 : next - 1
    at.set(end, [...(at.get(end) ?? []), m.work])
  })
  return at
}

/** On the Tasks page: what a job of the main chat did so far, with a way to stop it or take its changes back. */
export function WorkDetails({ id, onChat }: { id: string; onChat: () => void }) {
  const { t } = useT()
  const ctx = useContext(WorkContext)
  const { onState, onError } = ctx!
  const { ask, dialog } = useUndoWork(id, onState, onError)
  const work = ctx!.app.works.find((w) => w.id === id)
  const [changed, setChanged] = useState(false)
  return (
    <div className="work-details">
      <Steps id={id} onRead={(s) => setChanged(!!s?.checkpoints.some((c) => Object.keys(c.files).length))} />
      <footer>
        <button className="link small" onClick={onChat}>
          {t('home.openChat')}
        </button>
        {busy(ctx!.app, id) ? (
          <button className="btn small" onClick={() => void api.works.stop(id).then(onState, onError)}>
            {t('common.stop')}
          </button>
        ) : work?.undone ? (
          <span className="muted small">{t('work.undone')}</span>
        ) : (
          changed && work && (
            <button className="link small" onClick={ask}>
              {t('chat.undo.button')}
            </button>
          )
        )}
      </footer>
      {dialog}
    </div>
  )
}

/** A job that ended: what came out, what it did, and a way to undo its changes. */
export function WorkCard({ work, fresh, chat, onState, onError }: { work: Work; fresh: boolean; /** It ran in a chat of its own, which still exists. */ chat: boolean; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const { t } = useT()
  const ctx = useContext(WorkContext)
  const long = work.report.length > 600
  const [all, setAll] = useState(false)
  const [steps, setSteps] = useState(false)
  const { ask: askUndo, dialog } = useUndoWork(work.sessionId, onState, onError)
  const mine = useMemo(() => ctx?.app.works.find((w) => w.id === work.sessionId), [ctx?.app.works, work.sessionId])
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
        {(mine || chat) && (
          <button className="link small" aria-expanded={steps} onClick={() => setSteps(!steps)}>
            {t('work.steps')}
          </button>
        )}
        {ctx?.app.preview?.work === work.sessionId && !ctx.app.preview.open && (
          <button className="link small" onClick={() => void api.preview.open(true).then(onState, onError)}>
            {t('preview.open')}
          </button>
        )}
        {!!work.files && <span className="muted small">{t('work.files', { count: work.files })}</span>}
        {!!work.files && mine && (mine.undone ? <span className="muted small">{t('work.undone')}</span> : <button className="link small" onClick={askUndo}>{t('chat.undo.button')}</button>)}
      </footer>
      <Fold open={steps}>
        <Steps id={work.sessionId} />
      </Fold>
      {dialog}
    </section>
  )
}
