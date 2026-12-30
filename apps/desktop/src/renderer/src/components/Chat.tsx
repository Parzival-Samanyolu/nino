import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AppState, ChatMessage, Checkpoint, MixtureInfo, UndoneTurn, PermissionAnswer, PermissionRequest, QuestionRequest, ToolDisplay, ShownImage } from '../../../shared/ipc'
import { chatBot } from '@harness/core/bots'
import type { LiveState, Notice, ToolLive } from '../App'
import { api } from '../lib/api'
import { Markdown } from '../lib/Markdown'
import { Approval } from './Approval'
import { BotAvatar, turnOnBot } from './Bots'
import { BotHeader } from './BotHeader'
import { LobbyView } from './LobbyView'
import { Question } from './Question'
import { ProviderLogo } from './ProviderLogo'
import { basename, modelLabel, tilde } from '../lib/format'
import { useListening, useAway } from '../lib/motion'
import { Count } from './Count'
import { Fold } from './Fold'
import { AppIcon } from './icons'
import { HelperFace } from './Helper'
import { Nino } from './Nino'
import { MEDIA_TOOL_KIND } from '@harness/core/media'
import { quickReplies } from '@harness/core/replies'
import { Notices } from './Notices'
import { ProgramCard } from './Programs'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { BriefMark, BriefOffer, ChatDrafts, Earlier, HomeHello } from './Home'
import { PreviewTile } from './PreviewPanel'
import { lookedOver, WorkCard, WorkFiles, WorkMessage, WorkTile } from './Works'
import { restAt } from '../lib/chat-rest'
import { drawnFrom, PAGE, windowStart } from '../lib/chat-window'
import { isQuiet } from '../lib/quiet-tools'
import { PLAIN_TOOLS } from '../lib/tool-names'
import { skillName } from '../lib/skills'
import { SpeakButton } from './SpeakButton'
import { relTo } from './UndoDialog'
import { speakerFor, type SpeakAs } from '../lib/speech'
import { useFormat, useT } from '../lib/i18n'
import { rich } from '../lib/rich'
import { AutomationActs, AutomationCard, AutomationDrafts, AutomationMark } from './AutomationCard'
import { MAKING, MakingInline, MediaPreview } from './MediaPreview'
import './tool-motion.css'
import { useCast } from '../lib/cast'

const NO_MESSAGES: ChatMessage[] = []

type ToolCallT = NonNullable<Extract<ChatMessage, { role: 'assistant' }>['toolCalls']>[number]

interface Props {
  app: AppState
  live: LiveState
  onDismiss: (id: number) => void
  onSettings: (tab: string) => void
  approval?: { request: PermissionRequest; onAnswer: (a: PermissionAnswer) => void }
  question?: { request: QuestionRequest; onAnswer: (text: string) => void }
  onRetry: () => void
  /** Sends "continue" after the step limit. */
  onContinue: () => void
  onRevert: (at: number, file?: string) => void
  /** Asks to undo every change a turn made. */
  onUndo: (at: number) => void
  onEdit: (index: number, text: string, revert: boolean) => void
  onUndoMemory: (memory: NonNullable<Notice['memory']>) => void
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  /** Opens the bot dialog for a bot. */
  onEditBot: (id?: string) => void
  /** Opens the lobby dialog for a lobby. */
  onEditLobby: (id?: string) => void
  /** Opens the model list. */
  onPicker: () => void
}

type UserMessage = Extract<ChatMessage, { role: 'user' }>
type AssistantMessageT = Extract<ChatMessage, { role: 'assistant' }>
type ToolMessage = Extract<ChatMessage, { role: 'tool' }>

/** Tools that only look at files. Runs of them fold into one line. */
const READS = new Set(['read_file', 'list_dir', 'glob', 'grep'])

/** What an assistant message shows for its tool calls: a card each, or a folded run of reads (which may go on in later messages). */
type Part = { kind: 'tool'; call: ToolCallT } | { kind: 'reads'; calls: { call: ToolCallT; at: number }[] }

/**
 * Splits each assistant message's tool calls into cards and folded runs of reads. A run goes on
 * through messages that say nothing in between, and shows where it began. Calls in `open` (the
 * ones waiting for you) keep their own card.
 */
function toolParts(messages: ChatMessage[], open: (id: string, at: number) => boolean, showReasoning: boolean): Map<number, Part[]> {
  const parts = new Map<number, Part[]>()
  let run: Extract<Part, { kind: 'reads' }> | null = null
  messages.forEach((m, at) => {
    if (m.role === 'user' && m.synthetic !== 'reminder') run = null
    if (m.role !== 'assistant') return
    if (m.content?.trim() || m.moa || (m.reasoning && showReasoning)) run = null
    const mine: Part[] = []
    for (const call of m.toolCalls ?? []) {
      if (READS.has(call.name) && !open(call.id, at)) {
        if (!run) mine.push((run = { kind: 'reads', calls: [] }))
        run.calls.push({ call, at })
      } else {
        run = null
        mine.push({ kind: 'tool', call })
      }
    }
    parts.set(at, mine)
  })
  return parts
}

export function Chat(props: Props) {
  // A lobby is a group chat with its own view.
  if (props.app.session?.meta.lobbyId)
    return <LobbyView app={props.app} live={props.live} onDismiss={props.onDismiss} onError={props.onError} onEditLobby={props.onEditLobby} onSettings={props.onSettings} />
  return <OneChat {...props} />
}

function OneChat({ app, live, onDismiss, onSettings, approval, question, onRetry, onContinue, onRevert, onUndo, onEdit, onUndoMemory, onState, onError, onEditBot, onPicker }: Props) {
  /** The plan's program that runs this chat, for its sign-in and what stops it. */
  const program = app.external && app.programs.find((p) => p.id === app.external!.program)
  const session = app.session
  const home = !!session?.meta.main
  // Memoized: a new object every render would re-render every message.
  const chatVoice = useMemo(() => speakerFor(app), [app.session?.meta.botId, app.settings.bots])
  const botVoices = useMemo(() => Object.fromEntries(app.settings.bots.map((b) => [b.id, b.voice ?? null])), [app.settings.bots])
  const { t } = useT()
  const cast = useCast()
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  // True while the reader has scrolled away from the bottom; the chat then leaves their place alone.
  const [away, setAway] = useState(false)
  const appearance = app.settings.appearance

  // Where it rests: at its end, with the newest reply below Nino.
  const endOf = (el: HTMLElement) => {
    const end = el.scrollHeight - el.clientHeight
    const main = el.closest('.with-top')
    const asks = !!el.querySelector('.approval, .question')
    const last = [...el.querySelectorAll<HTMLElement>(asks ? '.approval, .question' : '.chat-inner > .assistant .md')].at(-1)
    if (!main || !last) return end
    const clear = parseFloat(getComputedStyle(main).getPropertyValue('--clear-says')) + 8
    const top = last.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
    return restAt({ end, top, height: last.offsetHeight, view: el.clientHeight, clear, asks })
  }
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const near = Math.abs(endOf(el) - el.scrollTop) < 80 || el.scrollHeight - el.scrollTop - el.clientHeight < 80
    stick.current = near
    setAway(!near)
    if (el.scrollTop < el.clientHeight) older()
  }
  const jumpToEnd = () => {
    const el = scroller.current
    if (!el) return
    stick.current = true
    setAway(false)
    el.scrollTop = endOf(el)
  }
  // Long chats draw their last messages; older ones come in above as you scroll up to them.
  const all = session?.messages ?? NO_MESSAGES
  const [drawFrom, setDrawFrom] = useState(() => windowStart(all))
  const first = drawFrom < all.length ? drawFrom : windowStart(all)
  /** How far the reader was from the end before older messages came in above. */
  const place = useRef<number | null>(null)
  const older = () => {
    const el = scroller.current
    if (!el || first === 0 || place.current !== null) return
    place.current = el.scrollHeight - el.scrollTop
    setDrawFrom(windowStart(all, first))
  }
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (stick.current) el.scrollTop = endOf(el)
    else if (place.current !== null) el.scrollTop = el.scrollHeight - place.current
    place.current = null
    // Too few to fill the view (folded reads take no room): more of them.
    if (first > 0 && el.scrollHeight < el.clientHeight * 2) older()
  })
  // Back at the end, the older ones go again.
  useEffect(() => {
    if (!away && drawnFrom(all, first) > PAGE * 3) setDrawFrom(windowStart(all))
  }, [away, all.length])
  useEffect(() => {
    stick.current = true
    setAway(false)
  }, [session?.meta.id])

  // Things that grow (a card folding open, a picture loading) keep the bottom in view too.
  const inner = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el || !inner.current) return
    const watcher = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = endOf(el)
    })
    watcher.observe(inner.current)
    return () => watcher.disconnect()
  }, [])
  // Messages that were here when the chat opened just show; later ones move in (App keys this by chat).
  const [oldCount] = useState(session?.messages.length ?? 0)

  const messages = session?.messages
  // Rebuilt only when history changes, so memoized rows skip re-rendering while text streams in.
  // Keyed by the asking message's index too: providers reuse call ids ("call_0") across turns.
  const { results, lastCalls } = useMemo(() => {
    const map = new Map<string, ToolMessage>()
    let asker = -1
    ;(messages ?? []).forEach((m, i) => {
      if (m.role === 'assistant' && m.toolCalls?.length) asker = i
      else if (m.role === 'tool') map.set(`${asker}:${m.toolCallId}`, m)
    })
    return { results: map, lastCalls: asker }
  }, [messages])
  const denied = useMemo(() => new Set(session?.denied), [session?.denied])
  const turns = useMemo(() => turnLayout(messages ?? [], session?.checkpoints ?? [], session?.undone ?? []), [messages, session?.checkpoints, session?.undone])

  const showReasoning = appearance.showReasoning
  const waitingOn = approval?.request.callId ?? question?.request.callId
  const parts = useMemo(
    () => (appearance.expandToolCalls ? null : toolParts(messages ?? [], (id, at) => at === lastCalls && !!waitingOn && (waitingOn === id || waitingOn.startsWith(`${id}/`)), showReasoning)),
    [messages, lastCalls, waitingOn, showReasoning, appearance.expandToolCalls],
  )

  if (!session) return <div className="chat" />

  const empty = session.messages.length === 0 && !app.running
  // The chat's bot: null for plain chats and while bots are off (then bot chats open as plain chats).
  const bot = chatBot(app.settings, session.meta.botId)
  const botOn = !!bot?.enabled
  // Announced to screen readers; streamed text itself is not announced token by token.
  const status = approval
    ? t('chat.status.approval', { tool: approval.request.tool, subject: approval.request.subject })
    : question
      ? t('chat.status.question', { question: question.request.question })
      : app.running
        ? t('chat.status.working')
        : ''
  // The turn in progress can't be reverted or edited until it ends.
  const lastTurn = turns.starts.at(-1) ?? -1
  const settled = (at: number) => !app.running || at !== lastTurn
  // Pending approvals and questions belong to the latest request's tool calls.
  const owned = (i: number, calls: AssistantMessageT['toolCalls']) =>
    i === lastCalls && calls?.some((c) => !(home && isQuiet(c.name, c.arguments)) && ((approval && owns(c.id, approval.request)) || question?.request.callId === c.id))

  // In a bot chat, the bot's face and name start each of its replies (the first message after yours).
  const talking = app.running && !!live.streamText
  const who = botOn ? bot.name : cast.main.name
  const faces: Faces = !appearance.nino.show ? 'off' : appearance.nino.move ? 'move' : 'still'
  const speaker = () =>
    botOn ? (
      <div className="bot-speaker" aria-hidden>
        <BotAvatar app={app} bot={bot} size={22} />
        <span>{bot.name}</span>
      </div>
    ) : (
      <div className="nino-speaker" aria-hidden>
        {appearance.nino.show && <Nino size={42} />}
        <span>{who}</span>
      </div>
    )
  const startsReply = (i: number) => {
    for (let j = i - 1; j >= 0; j--) {
      const p = session.messages[j]
      if (p.role === 'user' && (p.synthetic === 'reminder' || p.synthetic === 'check' || (home && p.work?.quiet))) continue
      return p.role === 'user'
    }
    return !bot?.greeting?.trim()
  }
  const jobsDone = useMemo(() => (home ? lookedOver(session.messages, app.running) : null), [home, session.messages, app.running])
  const acts = useMemo(() => ({ app, onState, onError }), [app, onState, onError])
  const lastVisible = session.messages.findLast((m) => !(m.role === 'user' && (m.synthetic === 'reminder' || (home && m.work?.quiet))))

  return (
    <AutomationActs.Provider value={acts}>
    <div className={`chat ${botOn ? 'bot-chat' : ''}`} ref={scroller} onScroll={onScroll}>
      <div className="sr-only" aria-live="polite">
        {status}
      </div>
      {bot && (
        <BotHeader app={app} bot={bot} running={app.running} talking={talking} awaiting={!!approval || !!question} onState={onState} onError={onError} onEditBot={onEditBot} />
      )}
      <div className="chat-inner" ref={inner}>
        {bot && !botOn && (
          <div className="notice notice-warn" role="status">
            <span>{t('chat.bot.off')}</span>
            <button className="btn" onClick={() => api.settings.set(turnOnBot(app, bot.id)).then(onState, onError)}>
              {t('chat.bot.turnOn')}
            </button>
          </div>
        )}
        {home && first === 0 && <Earlier app={app} onError={onError} />}
        {empty && home && <HomeHello app={app} onSettings={onSettings} onError={onError} />}
        {empty && !botOn && !home && <EmptyChat app={app} project={app.projects.find((p) => p.id === app.projectId)?.name} />}
        {empty && botOn && (
          <div className="bot-intro">
            <BotAvatar app={app} bot={bot} size={72} mood="idle" />
            <h2>{bot.name}</h2>
            {bot.tagline && <p className="bot-intro-tag">{bot.tagline}</p>}
            <p className="muted small">
              {rich(t('chat.bot.worksIn', { model: modelLabel(session.meta.model.modelId) }), { folder: <span title={session.meta.cwd}>{basename(session.meta.cwd)}</span> })}{' '}
              {bot.greeting?.trim() ? '' : t('chat.bot.sayHi', { name: bot.name })}
            </p>
          </div>
        )}
        {botOn && first === 0 && bot.greeting?.trim() && (
          // Shown only; the model never sees the greeting.
          <>
            {speaker()}
            <div className="assistant bot-greeting">
              <Markdown text={bot.greeting} />
            </div>
          </>
        )}
        {session.messages.map((m, i) => {
          if (i < first) return null
          const end = turns.endsAt.get(i)
          const undo = end && settled(end.at) && <UndoBar key={`r${end.at}`} turn={end} cwd={session.meta.cwd} running={app.running} onUndo={onUndo} />
          const works = jobsDone?.get(i)?.map((w) => <WorkFiles key={`w${w.sessionId}`} work={w} onState={onState} onError={onError} />)
          const bar = works ? [works, undo] : undo
          if (m.role === 'user' && m.synthetic === 'work' && m.work) {
            const { work } = m
            if (home) return <WorkMessage key={i} work={work} fresh={i >= oldCount} onState={onState} onError={onError} />
            const there = [...app.projects.flatMap((p) => p.sessions), ...app.looseChats].some((s) => s.id === work.sessionId)
            return <WorkCard key={i} work={work} fresh={i >= oldCount} chat={there} onState={onState} onError={onError} />
          }
          if (m.role === 'user')
            return [
              <UserBubble
                key={i}
                index={i}
                fresh={i >= oldCount}
                message={m}
                laterChanges={!app.running && !m.synthetic ? turns.changedFrom(i) : 0}
                onEdit={app.running || m.synthetic || m.aside ? undefined : onEdit}
              />,
              bar,
            ]
          if (m.role === 'assistant') {
            const cpOfTurn = turns.checkpointOf(i)
            return [
              (startsReply(i) || m.brief || m.auto) && <div key={`s${i}`}>{speaker()}</div>,
              m.brief && <BriefMark key={`b${i}`} />,
              m.auto && <AutomationMark key={`b${i}`} auto={m.auto} />,
              <AssistantMessage
                key={i}
                speakAs={chatVoice}
                voices={botVoices}
                message={m}
                fresh={i >= oldCount}
                parts={parts?.get(i)}
                quiet={home}
                who={who}
                faces={faces}
                index={i}
                tools={live.tools}
                results={results}
                displays={session.displays}
                denied={denied}
                showReasoning={appearance.showReasoning}
                expandDefault={appearance.expandToolCalls}
                // Only the row that owns the pending approval or question gets it (and re-renders for it).
                approval={owned(i, m.toolCalls) ? approval : undefined}
                question={owned(i, m.toolCalls) ? question : undefined}
                checkpoint={cpOfTurn && settled(cpOfTurn.at) ? cpOfTurn : undefined}
                onRevert={onRevert}
                speakId={app.settings.voice.tts.provider !== 'off' ? `${session.meta.id}:${i}` : undefined}
              />,
              m.auto?.runId && <AutomationDrafts key={`d${i}`} runId={m.auto.runId} />,
              bar,
            ]
          }
          return bar || null
        })}
        {approval && !owned(lastCalls, (session.messages[lastCalls] as AssistantMessageT | undefined)?.toolCalls) && (
          // Fallback: the tool card isn't rendered yet, so show the approval on its own.
          <div className="tool tool-awaiting asking">
            <Approval key={approval.request.callId} request={approval.request} who={approval.request.callId.includes('/') && !home ? cast.helper.name : who} onAnswer={approval.onAnswer} />
          </div>
        )}
        {app.running && !approval && !question && (
          <>
            {lastVisible?.role === 'user' && (botOn || live.streamText || (live.streamReasoning && showReasoning)) && speaker()}
            <LiveReply live={live} showReasoning={showReasoning} botName={botOn ? bot.name : undefined} />
          </>
        )}
        {/* What you wrote meanwhile, each with its answer; the work takes it up at its next step. */}
        {session.asides.map((a) => (
          <div key={a.id} className="aside-turn">
            <div className="user-turn">
              <div className="user-row">
                <div className="user">{a.text || [...(a.files ?? []), ...(a.images ?? [])].map((f) => f.name).join(', ')}</div>
              </div>
            </div>
            {a.reply && (
              <div className="assistant">
                <Markdown text={a.reply} />
              </div>
            )}
            {a.state === 'answering' && !a.reply && (
              <span className="dots" aria-label={t('shell.status.writing')}>
                <i />
                <i />
                <i />
              </span>
            )}
            {a.state === 'later' && <span className="muted small">{t('chat.aside.later')}</span>}
          </div>
        ))}
        {session.todos.length > 0 && <Todos todos={session.todos} />}
        {!app.running && !approval && !question && appearance.quickReplies && <QuickReplies message={session.messages.at(-1)} onError={onError} />}
        <ChatDrafts app={app} onState={onState} onError={onError} />
        {program && <ProgramCard app={app} program={program} view={app.external!} told={live.notices.some((n) => n.text === app.external!.error)} onPicker={onPicker} onState={onState} onError={onError} />}
        {home && !app.running && !app.offlineSessions.length && live.notices.length === 0 && <BriefOffer app={app} onState={onState} onError={onError} />}
        <Notices app={app} live={live} onDismiss={onDismiss} onSettings={onSettings} onRetry={onRetry} onContinue={onContinue} onUndoMemory={onUndoMemory} onPicker={onPicker} onState={onState} onError={onError} />
      </div>
      {away && (approval || question) && (
        <div className="tool-jump">
          <button className="btn tool-jump-btn" onClick={jumpToEnd}>
            <span aria-hidden>↓ </span>
            {question ? t('chat.tool.needsAnswer') : t('chat.tool.needsApproval')}
          </button>
        </div>
      )}
    </div>
    </AutomationActs.Provider>
  )
}

function EmptyChat({ app, project }: { app: AppState; project?: string }) {
  const { t } = useT()
  const cmds = app.extensions.commands.filter((c) => c.source !== 'builtin' && !c.skill)
  const { show, move } = app.settings.appearance.nino
  const away = useAway()
  const listening = useListening()
  return (
    <div className="empty">
      <h2>{project ? t('shell.empty.inProject', { name: project }) : t('chat.empty.title')}</h2>
      {app.workspace && !app.ownFolder && <p className="muted">{rich(t('shell.empty.folder'), { folder: <code>{tilde(app.workspace, app.home)}</code> })}</p>}
      <ul className="tips">
        <li>
          <kbd>{app.platform === 'darwin' ? '⌘K' : 'Ctrl+K'}</kbd> {t('chat.empty.tipModel')} · <kbd>/</kbd> {t('chat.empty.tipCommands')} · <kbd>Esc</kbd> {t('chat.empty.tipStop')}
        </li>
        {cmds.length > 0 && <li>{t('chat.empty.commands', { list: cmds.map((c) => `/${c.name}`).join(', ') })}</li>}
      </ul>
    </div>
  )
}

/** A turn that changed files: what's left to undo, and what was undone already. */
interface TurnChanges {
  at: number
  checkpoint?: Checkpoint
  undone?: UndoneTurn
}

/**
 * Where each turn starts, and where its "Undo changes" bar goes: after the last message of a turn
 * that changed files (before the next message you wrote).
 */
function turnLayout(messages: ChatMessage[], checkpoints: Checkpoint[], undone: UndoneTurn[]) {
  const starts = messages.flatMap((m, i) => (m.role === 'user' && !m.synthetic && !m.aside ? [i] : []))
  const byAt = new Map(checkpoints.filter((c) => Object.keys(c.files).length).map((c) => [c.at, c]))
  const undoneAt = new Map(undone.filter((u) => u.files.length).map((u) => [u.at, u]))
  const endsAt = new Map<number, TurnChanges>()
  starts.forEach((at, k) => {
    const checkpoint = byAt.get(at)
    const u = undoneAt.get(at)
    if (checkpoint || u) endsAt.set((starts[k + 1] ?? messages.length) - 1, { at, checkpoint, undone: u })
  })
  return {
    starts,
    endsAt,
    /** The checkpoint of the turn that message `i` belongs to. */
    checkpointOf: (i: number) => byAt.get(starts.findLast((s) => s <= i) ?? -1),
    /** How many files turns from message `i` on changed (dropped if that message is edited). */
    changedFrom: (i: number) => new Set(checkpoints.filter((c) => c.at >= i).flatMap((c) => Object.keys(c.files))).size,
  }
}

const base = (p: string) => p.split(/[\\/]/).pop() ?? p

/** The end of a turn that changed files: "Undo changes" while there's something left, then that it was undone. */
function UndoBar({ turn, cwd, running, onUndo }: { turn: TurnChanges; cwd: string; running: boolean; onUndo: (at: number) => void }) {
  const { t } = useT()
  const files = Object.keys(turn.checkpoint?.files ?? {})
  if (!files.length) {
    const n = turn.undone?.files.length ?? 0
    return (
      <div className="revert-bar undone" title={turn.undone?.files.map((f) => relTo(cwd, f)).join('\n')}>
        <span className="muted small">
          <span aria-hidden>↶ </span>
          {t('chat.undo.undone', { count: n })}
        </span>
      </div>
    )
  }
  const one = files.length === 1
  const desc = `undo-desc-${turn.at}`
  return (
    <div className="revert-bar">
      <span className="muted small" id={desc}>
        {one ? t('chat.revert.changedOne', { name: base(files[0]) }) : t('chat.revert.changedMany', { count: files.length })}
      </span>
      <button
        className="link small undo-turn"
        aria-describedby={desc}
        title={running ? t('chat.changes.wait') : files.map((f) => relTo(cwd, f)).join('\n')}
        disabled={running}
        onClick={() => onUndo(turn.at)}
      >
        <span aria-hidden>↶ </span>
        {t('chat.undo.button')}
      </button>
    </div>
  )
}

const UserBubble = memo(function UserBubble({
  message,
  index,
  fresh,
  laterChanges,
  onEdit,
}: {
  message: UserMessage
  index: number
  /** Arrived while the chat was open: moves in. */
  fresh: boolean
  laterChanges: number
  onEdit?: (index: number, text: string, revert: boolean) => void
}) {
  const { t } = useT()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)
  const [undo, setUndo] = useState(true)
  const text = message.content
  // Reminders are notes for the model (mode switches, files changed on disk), not part of the chat.
  if (message.synthetic === 'reminder' || message.synthetic === 'check') return null
  const summary = text.startsWith('[Summary of the earlier conversation]')
  if (summary) return <div className="user summary"><details><summary>{t('chat.user.summary')}</summary><Markdown text={text} /></details></div>
  if (message.synthetic === 'review')
    return (
      <div className="user summary review">
        <details>
          <summary>{t('chat.user.review')}</summary>
          <Markdown text={text.replace(/^\[Automatic check before you finish\]\s*/, '')} />
        </details>
      </div>
    )
  const files = message.files ?? []
  const images = message.images ?? []
  return (
    <div className={`user-turn ${fresh ? 'fresh' : ''}`}>
      {(files.length > 0 || images.length > 0) && (
        <div className="user-attachments">
          {images.map((img, i) => (
            <img key={`i${i}`} className="user-image" src={(img as ShownImage).preview ?? `data:${img.mediaType};base64,${img.data}`} alt={img.name} title={img.name} />
          ))}
          {files.map((f, i) => (
            <span key={`f${i}`} className="attachment" title={f.path ?? f.name}>
              <span className="attachment-icon" aria-hidden>≡</span>
              <span className="attachment-name">{f.name}</span>
              <span className="muted small">{t('chat.user.lines', { count: f.text.split('\n').length })}</span>
            </span>
          ))}
        </div>
      )}
      {editing ? (
        <form
          className="user-edit"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim()) return
            setEditing(false)
            onEdit?.(index, draft, laterChanges > 0 && undo)
          }}
        >
          <textarea
            autoFocus
            value={draft}
            aria-label={t('chat.user.editLabel')}
            rows={Math.min(12, draft.split('\n').length + 1)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
              else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <div className="user-edit-actions">
            {laterChanges > 0 && (
              <label className="small">
                <input type="checkbox" checked={undo} onChange={(e) => setUndo(e.target.checked)} /> {t('chat.user.alsoUndo', { count: laterChanges })}
              </label>
            )}
            <span className="muted small">{t('chat.user.laterRemoved')}</span>
            <button type="button" className="btn ghost" onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn primary" disabled={!draft.trim()}>
              {t('chat.user.send')}
            </button>
          </div>
        </form>
      ) : (
        text && (
          <div className="user-row">
            {onEdit && (
              <button
                className="link small user-edit-btn"
                onClick={() => {
                  setDraft(message.content)
                  setUndo(true)
                  setEditing(true)
                }}
              >
                {t('common.edit')}
              </button>
            )}
            <div className="user">{text}</div>
          </div>
        )
      )}
    </div>
  )
})

const AssistantMessage = memo(function AssistantMessage(props: {
  message: AssistantMessageT
  /** Arrived while the chat was open: its cards move in (its text was there already, streaming). */
  fresh: boolean
  /** Its tool calls as cards and folded reads; left out when every call shows as a card. */
  parts?: Part[]
  /** The main chat: cards of work she hands on don't show. */
  quiet?: boolean
  /** Who asks for approvals: Nino, or the chat's bot. */
  who: string
  faces: Faces
  index: number
  tools: LiveState['tools']
  results: Map<string, ToolMessage>
  displays: Record<string, ToolDisplay>
  denied: Set<string>
  showReasoning: boolean
  expandDefault: boolean
  approval?: { request: PermissionRequest; onAnswer: (a: PermissionAnswer) => void }
  question?: { request: QuestionRequest; onAnswer: (text: string) => void }
  checkpoint?: Checkpoint
  onRevert: (at: number, file?: string) => void
  /** Shows the read-aloud button (text to speech is on). */
  speakId?: string
  /** The bot whose voice reads it: the lobby speaker, else the chat's bot. */
  speakAs?: SpeakAs
  /** Bots' voices by id, for lobby messages. */
  voices?: Record<string, SpeakAs['voice']>
}) {
  const { message: m, tools, results, displays, denied, approval, question, checkpoint, onRevert } = props
  const { t } = useT()
  const card = (c: ToolCallT, at: number) => {
    const display = displays[c.id]
    const file = display?.kind === 'diff' && checkpoint && display.path in checkpoint.files ? display.path : undefined
    return (
      <ToolCard
        key={`${at}:${c.id}`}
        call={c}
        live={tools[c.id]}
        result={results.get(`${at}:${c.id}`)}
        display={display}
        denied={denied.has(c.id) || tools[c.id]?.denied}
        expandDefault={props.expandDefault}
        who={props.who}
        faces={props.faces}
        fresh={props.fresh}
        approval={approval && owns(c.id, approval.request) ? approval : undefined}
        question={question?.request.callId === c.id ? question : undefined}
        onRevertFile={file && checkpoint ? () => confirm(t('chat.revert.confirmFile', { name: base(file) })) && onRevert(checkpoint.at, file) : undefined}
      />
    )
  }
  const all: Part[] = props.parts ?? (m.toolCalls ?? []).map((call) => ({ kind: 'tool', call }))
  const parts = props.quiet ? all.filter((p) => p.kind !== 'tool' || (!isQuiet(p.call.name, p.call.arguments) && props.displays[p.call.id]?.kind !== 'work')) : all
  // A message whose reads joined an earlier line has nothing left to show.
  if (!parts.length && !m.content && !m.moa && !(m.reasoning && props.showReasoning)) return null
  return (
    <div className={`assistant ${props.fresh ? 'fresh' : ''}`}>
      {m.reasoning && props.showReasoning && <Reasoning text={m.reasoning} />}
      {m.content && <Markdown text={m.content} />}
      {m.moa && <MixedFrom info={m.moa} />}
      {m.content?.trim() && props.speakId && <SpeakButton id={props.speakId} text={m.content} as={m.speaker ? { botId: m.speaker.id, voice: props.voices?.[m.speaker.id] ?? null } : props.speakAs} />}
      {parts.map((p) => (p.kind === 'tool' ? card(p.call, props.index) : <Reads key={`reads:${p.calls[0].call.id}`} calls={p.calls} tools={tools} results={results} denied={denied} card={card} />))}
    </div>
  )
})

const argsOf = (call: ToolCallT): Record<string, unknown> => {
  try {
    return JSON.parse(call.arguments || '{}') ?? {}
  } catch {
    return {}
  }
}

/** A run of file reads and searches in one line: how many, and which files. Opens to a card for each. */
function Reads({ calls, tools, results, denied, card }: { calls: { call: ToolCallT; at: number }[]; tools: LiveState['tools']; results: Map<string, ToolMessage>; denied: Set<string>; card: (c: ToolCallT, at: number) => React.ReactNode }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const of = (...names: string[]) => calls.filter((c) => names.includes(c.call.name))
  const files = [...new Set(of('read_file').map((c) => String(argsOf(c.call).path ?? '')).filter(Boolean))]
  const searches = of('glob', 'grep').length
  const folders = of('list_dir').length
  const result = (c: (typeof calls)[number]) => results.get(`${c.at}:${c.call.id}`)
  const running = calls.some((c) => !result(c))
  const failed = calls.filter((c) => denied.has(c.call.id) || result(c)?.content.startsWith('Error:')).length
  const what = [files.length && t('shell.reads.files', { count: files.length }), folders && t('shell.reads.folders', { count: folders }), searches && t('shell.reads.searches', { count: searches })].filter(Boolean).join(', ')
  // The files' names, or what was searched for when nothing was opened.
  const names = files.length ? files.map(base) : calls.map((c) => String(argsOf(c.call).pattern ?? base(String(argsOf(c.call).path ?? '')))).filter((x) => x && x !== '.')
  const listed = names.slice(0, 2).join(', ')
  const rest = names.length - 2
  return (
    <div className={`reads ${open ? 'open' : ''}`}>
      <button className="reads-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="reads-glyph">{running ? <span className="spinner" aria-hidden /> : <AppIcon name="check" />}</span>
        <span key={calls.length} className="reads-what">{what || t('shell.reads.files', { count: calls.length })}</span>
        <span className="muted ellipsis reads-names">{rest > 0 ? t('shell.reads.more', { names: listed, count: rest }) : listed}</span>
        {failed > 0 && <span className="reads-failed">{t('shell.reads.failed', { count: failed })}</span>}
        <span className="turns">
          <AppIcon name="right" size={18} />
        </span>
      </button>
      <Fold open={open}>
        <div className="reads-list">{calls.map((c) => card(c.call, c.at))}</div>
      </Fold>
    </div>
  )
}

/** "Mixed from N models": who answered, and each answer on request. */
function MixedFrom({ info }: { info: MixtureInfo }) {
  const { t } = useT()
  const answers = [
    ...(info.draft ? [{ model: info.draft.model, content: info.draft.content, error: undefined, note: t('chat.mixed.draftNote') }] : []),
    ...info.proposals.map((p) => ({ ...p, note: '' })),
  ]
  const used = answers.filter((a) => a.content).length
  return (
    <details className="mixed">
      <summary>
        {t('chat.mixed.from', { count: used })}
        <span className="muted"> · {t('chat.mixed.combinedBy', { model: modelLabel(info.aggregator.modelId) })}</span>
      </summary>
      <ul className="mixed-list">
        {answers.map((a, i) => (
          <li key={i}>
            {a.content ? (
              <details>
                <summary>
                  <ProviderLogo id={a.model.providerId} size={12} /> {modelLabel(a.model.modelId)}
                  {a.note && <span className="muted"> · {a.note}</span>}
                </summary>
                <div className="mixed-body">
                  <Markdown text={a.content} />
                </div>
              </details>
            ) : (
              <div className="mixed-failed">
                <ProviderLogo id={a.model.providerId} size={12} /> {modelLabel(a.model.modelId)}
                <span className="muted"> · {t('chat.mixed.leftOut', { error: a.error ?? '' })}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The reply being written. In a bot's chat it also says what the bot is doing; in others Nino does, above the message box. */
/** The answers to a question the last reply ended with. A tap sends the words, as if you had typed them. */
function QuickReplies({ message, onError }: { message?: ChatMessage; onError: (e: unknown) => void }) {
  const { t } = useT()
  const [sent, setSent] = useState(false)
  const text = message?.role === 'assistant' && !message.toolCalls?.length ? message.content : ''
  const answers = useMemo(() => quickReplies(text ?? ''), [text])
  useEffect(() => setSent(false), [text])
  if (!answers.length || sent) return null
  const send = (a: string) => {
    setSent(true)
    api.agent.send(a).catch((e) => (setSent(false), onError(e)))
  }
  return (
    <div className="quick-replies" role="group" aria-label={t('chat.quick.label')}>
      {answers.map((a) => (
        <button key={a} className="chip" onClick={() => send(a)}>
          {a}
        </button>
      ))}
    </div>
  )
}

function LiveReply({ live, showReasoning, botName }: { live: LiveState; showReasoning: boolean; botName?: string }) {
  const { t } = useT()
  if (!botName && !live.streamText && !(live.streamReasoning && showReasoning)) return null
  const status = live.status ? t(live.status.key, live.status.vars) : botName ? t('chat.live.botThinking', { name: botName }) : undefined
  return (
    <div className="assistant live">
      {live.streamReasoning && showReasoning && <Reasoning text={live.streamReasoning} open />}
      {live.streamText && <Markdown text={live.streamText} />}
      {/* After some text, the model may still be writing a long tool call: show that it is. */}
      {botName && (!live.streamText || live.status) && <Thinking tools={live.tools} status={status} />}
    </div>
  )
}

function Reasoning({ text, open }: { text: string; open?: boolean }) {
  const { t } = useT()
  return (
    <details className="reasoning" open={open}>
      <summary>{t('chat.reasoning.title')}</summary>
      <div className="reasoning-body">{text}</div>
    </details>
  )
}

/** A tool card owns its own approval and those of any subagent it started ("<callId>/<subCallId>"). */
function owns(callId: string, request: PermissionRequest): boolean {
  return request.callId === callId || request.callId.startsWith(`${callId}/`)
}

function Thinking({ tools, status }: { tools: Record<string, ToolLive>; status?: string }) {
  const { t } = useT()
  const cast = useCast()
  const running = Object.values(tools).find((x) => !x.done)
  return (
    <div className="thinking">
      <span className="dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      {running ? (running.name === 'task' ? t('chat.live.helper', { name: cast.helper.name, count: Object.values(tools).filter((x) => !x.done && x.name === 'task').length }) : running.name in MEDIA_TOOL_KIND ? t(MAKING[MEDIA_TOOL_KIND[running.name]]) : running.name === 'learn_skill' ? t('skills.learn.busy', { skill: skillName(t, running.subject) }) : t('chat.live.running', { tool: running.name })) : (status ?? t('chat.live.working'))}
    </div>
  )
}

/** Whether helpers' faces show on their cards (Settings, Appearance). */
type Faces = 'off' | 'still' | 'move'

type ToolState = 'awaiting' | 'denied' | 'running' | 'error' | 'ok'

/**
 * A tool card's status, always as a word plus a shape (not color or motion alone).
 * It sits in the header and keeps its width, so a card changes state in place.
 */
function ToolStatus({ state, ask, seconds, waiting }: { state: ToolState; ask?: boolean; seconds?: number; waiting?: boolean }) {
  const { t } = useT()
  const fmt = useFormat()
  const label =
    state === 'awaiting'
      ? t(ask ? 'chat.tool.needsAnswer' : 'chat.tool.needsApproval')
      : state === 'running'
        ? t(waiting ? 'chat.tool.waiting' : 'chat.tool.running')
        : state === 'denied'
          ? t('chat.tool.denied')
          : state === 'error'
            ? t('chat.tool.failed')
            : t('common.done')
  return (
    <span className="tool-state" data-state={state}>
      {/* Keyed: a new state fades in over the old one without moving the header. */}
      <span key={state} className="tool-status">
        <span className="tool-glyph" aria-hidden>
          {state === 'running' ? <span className="spinner" /> : state === 'awaiting' ? '●' : state === 'denied' ? '⊘' : state === 'error' ? '✕' : '✓'}
        </span>
        <span className="tool-status-label">{label}</span>
        {state === 'ok' && seconds != null && <span className="tool-status-time">{t('chat.tool.seconds', { seconds: fmt.num(seconds, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}</span>}
      </span>
    </span>
  )
}

const ToolCard = memo(function ToolCard(props: {
  call: ToolCallT
  live?: ToolLive
  result?: ToolMessage
  display?: ToolDisplay
  denied?: boolean
  expandDefault: boolean
  who: string
  faces: Faces
  fresh: boolean
  approval?: { request: PermissionRequest; onAnswer: (a: PermissionAnswer) => void }
  question?: { request: QuestionRequest; onAnswer: (text: string) => void }
  onRevertFile?: () => void
}) {
  const { call, live, result, display, denied, approval, question } = props
  const { t } = useT()
  const cast = useCast()
  // null = follow the default (diffs open automatically once they arrive); a click overrides it.
  const [toggled, setToggled] = useState<boolean | null>(null)
  const input = useMemo<Record<string, unknown>>(() => {
    try {
      return JSON.parse(call.arguments || '{}')
    } catch {
      return {}
    }
  }, [call.arguments])
  const subject = live?.subject || String(input.path ?? input.command ?? input.pattern ?? input.url ?? input.description ?? input.prompt ?? input.text ?? '')
  const task = call.name === 'task'
  const pending = !result
  const isError = result?.content.startsWith('Error:') || live?.isError
  const state: ToolState = approval || question ? 'awaiting' : denied ? 'denied' : pending ? 'running' : isError ? 'error' : 'ok'
  const diff = display?.kind === 'diff' ? display : null
  const media = display?.kind === 'media' && result ? display : null
  const open = toggled ?? (props.expandDefault || !!diff)

  if (call.name === 'todo_write') return null
  if (media) return <MediaPreview view={media} />
  if (call.name in MEDIA_TOOL_KIND && pending && !approval) return <MakingInline kind={MEDIA_TOOL_KIND[call.name]} text={subject} note={live?.progress} />
  if (display?.kind === 'automation' && result) return <AutomationCard id={display.id} name={display.name} change={display.change} />
  if (display?.kind === 'work' && result) return <WorkTile id={display.id} title={display.title} />
  if (display?.kind === 'preview' && result) return <PreviewTile what={display} />
  if (call.name === 'learn_skill') return <LearnLine skill={String(input.skill ?? '')} state={state} approval={approval} who={props.who} />
  if (call.name === 'ask_user') return <AskUserCard input={input} result={result} question={question} />

  return (
    <div className={`tool tool-${state}${diff ? ' tool-diff' : ''}${approval && !task ? ' asking' : ''}${task ? ' helper' : ''}`}>
      {/* The approval names the tool itself; a subagent's card keeps its name above what it asks. */}
      {(!approval || task) && (
        <div className="tool-top">
          <button className="tool-head" aria-expanded={open} onClick={() => setToggled(!open)}>
            {diff ? (
              <>
                <span className="tool-glyph" aria-hidden>
                  {state === 'ok' ? <AppIcon name="check" /> : null}
                </span>
                <span className="tool-title" title={subject}>
                  {t('shell.tool.changed', { file: base(diff.path) })}
                </span>
                <span className="diffstat">
                  <span className="add">
                    +<Count value={diff.added} from={props.fresh ? 0 : undefined} />
                  </span>{' '}
                  <span className="del">
                    −<Count value={diff.removed} from={props.fresh ? 0 : undefined} />
                  </span>
                </span>
                <span className="spacer" />
              </>
            ) : (
              <>
                {task ? (
                  <>
                    {props.faces !== 'off' && <HelperFace size={30} state={state} move={props.faces === 'move'} durationMs={live?.durationMs} />}
                    <span className="helper-name">{cast.helper.name}</span>
                    {input.type !== 'general' && <span className="helper-note">{t('chat.tool.readOnly')}</span>}
                  </>
                ) : (
                  PLAIN_TOOLS[call.name] ? <b className="tool-plain">{t(PLAIN_TOOLS[call.name]!)}</b> : <span className="tool-name">{call.name}</span>
                )}
                <span className="tool-subject">{subject}</span>
              </>
            )}
            {(!diff || state !== 'ok') && <ToolStatus state={state} ask={!!question} seconds={live?.durationMs != null ? live.durationMs / 1000 : undefined} />}
          </button>
          {diff && props.onRevertFile && (
            <button className="tool-undo" title={t('chat.revert.file')} aria-label={`${t('chat.revert.file')}: ${base(diff.path)}`} onClick={props.onRevertFile}>
              {t('chat.notice.undo')}
            </button>
          )}
        </div>
      )}
      {approval && <Approval key={approval.request.callId} request={approval.request} who={task ? cast.helper.name : props.who} onAnswer={approval.onAnswer} />}
      <Fold open={open && !approval}>
        <div className="tool-body">
          {diff ? (
            <DiffView patch={diff.patch} />
          ) : task ? (
            <>
              <div className="tool-prompt">{String(input.prompt ?? '')}</div>
              {live?.progress ? <pre className="tool-output">{live.progress}</pre> : null}
              {result && (
                <div className="tool-report">
                  <Markdown text={result.content} />
                </div>
              )}
            </>
          ) : (
            <>
              {call.name !== 'bash' && Object.keys(input).length > 0 && <pre className="tool-input">{JSON.stringify(input, null, 2)}</pre>}
              {pending && live?.progress ? <pre className="tool-output">{live.progress}</pre> : null}
              {result && <pre className="tool-output">{result.content}</pre>}
            </>
          )}
        </div>
      </Fold>
      {!open && !approval && pending && live?.progress && <pre className="tool-output tail">{live.progress.split('\n').slice(-4).join('\n')}</pre>}
    </div>
  )
})

/** A skill she asks to learn, on one line that then says what came of it. Skipped, it leaves no trace. */
function LearnLine({ skill, state, approval, who }: { skill: string; state: ToolState; approval?: { request: PermissionRequest; onAnswer: (a: PermissionAnswer) => void }; who: string }) {
  const { t } = useT()
  if (state === 'denied') return null
  if (approval)
    return (
      <div className="tool tool-awaiting asking learn">
        <Approval key={approval.request.callId} request={approval.request} who={who} onAnswer={approval.onAnswer} />
      </div>
    )
  return (
    <div className="learn-line muted small" role="status">
      {state === 'running' ? <span className="spinner" aria-hidden /> : state === 'ok' ? <AppIcon name="check" size={14} /> : <span aria-hidden>✕</span>}
      {t(state === 'running' ? 'skills.learn.busy' : state === 'ok' ? 'skills.learn.done' : 'skills.learn.failed', { skill: skillName(t, skill) })}
    </div>
  )
}

/** An ask_user call: the open question with its answer form, or the question and what you answered. */
function AskUserCard({ input, result, question }: { input: Record<string, unknown>; result?: ToolMessage; question?: { request: QuestionRequest; onAnswer: (text: string) => void } }) {
  const { t } = useT()
  const answer = result?.content.replace(/^The user answered: /, '')
  return (
    <div className={`tool ${question ? 'tool-awaiting' : 'tool-ok'} ask`}>
      <div className="tool-head static">
        <span className="tool-name">{t('chat.ask.name')}</span>
        {/* While open, the question is shown in full below. */}
        <span className="tool-subject">{question ? '' : String(input.question ?? '')}</span>
        <ToolStatus state={question ? 'awaiting' : result ? 'ok' : 'running'} ask waiting />
      </div>
      {question ? (
        <Question key={question.request.callId} request={question.request} onAnswer={question.onAnswer} />
      ) : (
        result && <div className="ask-answer">{result.content.startsWith('The user answered: ') ? answer : t('chat.ask.noAnswer')}</div>
      )}
    </div>
  )
}

/** A unified diff with each line's number: the old file's for removed lines, the new one's for the rest. */
export function DiffView({ patch }: { patch: string }) {
  // Drop the ===/---/+++ header and the trailing newline's empty line.
  const lines = patch.split('\n').slice(4).filter((l, i, all) => l !== '' || i < all.length - 1)
  let before = 0
  let after = 0
  let hunks = 0
  return (
    <pre className="diff">
      {lines.map((l, i) => {
        const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l)
        if (hunk) {
          before = Number(hunk[1])
          after = Number(hunk[2])
          // A gap between two places in the file; the numbers say where each one is.
          return hunks++ ? (
            <div key={i} className="d-hunk" aria-hidden>
              ⋯
            </div>
          ) : null
        }
        const kind = l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : 'ctx'
        // "\ No newline at end of file" is about the line above it.
        const note = l.startsWith('\\')
        const n = note ? '' : kind === 'del' ? before++ : kind === 'add' ? after++ : (before++, after++)
        return (
          <div key={i} className={`d-${kind}`} style={{ '--i': Math.min(i, 16) } as React.CSSProperties}>
            <span className="d-n" aria-hidden>
              {n}
            </span>
            <span className="d-sign">{kind === 'add' ? '+' : kind === 'del' ? '-' : ' '}</span>
            <span className="d-text">{note ? l : l.slice(1) || ' '}</span>
          </div>
        )
      })}
    </pre>
  )
}

function Todos({ todos }: { todos: { content: string; status: string }[] }) {
  const { t } = useT()
  const done = todos.filter((x) => x.status === 'completed').length
  return (
    <div className="todos">
      <div className="todos-head">
        {t('chat.todos.title')} <span className="muted">{done}/{todos.length}</span>
      </div>
      {todos.map((x, i) => (
        <div key={i} className={`todo todo-${x.status}`}>
          <span key={x.status} className="todo-box">{x.status === 'completed' ? '✓' : x.status === 'in_progress' ? '▸' : ''}</span>
          {x.content}
        </div>
      ))}
    </div>
  )
}
