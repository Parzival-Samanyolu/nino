import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { ChatGptWelcome } from './components/ChatGpt'
import type { AgentEvent, AppState, MemoryFact, PermissionAnswer, PermissionRequest, UpdateStatus } from '../../shared/ipc'
import { api } from './lib/api'
import { Chat } from './components/Chat'
import { Composer, hasDraft, startWriting } from './components/Composer'
import { ThemeBar, ThemeOfferDialog } from './components/Themes'
import { useTalkToNino, useWearing } from './lib/themes'
import { ModelPicker } from './components/ModelPicker'
import { Resizer, RightPanel, type RightTab } from './components/Panels'
import { SettingsPage } from './components/settings/SettingsPage'
import { pageEntry, resolvePage } from './components/settings/tree'
import { formatCombo, isMac, matchesShortcut, shortcutFor } from './lib/shortcuts'
import { useSpeech } from './lib/speech'
import { ChatHeader } from './components/ChatHeader'
import { NewProjectDialog, ProjectPage, ProjectsPage } from './components/ProjectPage'
import { CHATS, Rail, areasFor, type Area } from './components/Rail'
import { Sidebar } from './components/Sidebar'
import { StatusLine } from './components/StatusLine'
import { TopNino } from './components/TopNino'
import { HomeStrip, isHome } from './components/Home'
import { WorkContext, WorkRows } from './components/Works'
import { nameModels } from './lib/format'
import { isBotChat } from '@harness/core/bots'
import type { TaskItem } from '@harness/core/tasks'
import { StatusBar } from './components/StatusBar'
import { TasksPage } from './components/TasksPage'
import { AutomationsPage } from './components/AutomationsPage'
import { onOpenAutomations, openAutomations } from './lib/automations'
import { PreviewPanel } from './components/PreviewPanel'
import { TerminalPanel } from './components/Terminal'
import { onRunProgram } from './lib/run-program'
import { Onboarding } from './components/Onboarding'
import { Welcome } from './components/Welcome'
import { BotDialog } from './components/BotDialog'
import { LobbyDialog } from './components/LobbyDialog'
import { Loading } from './components/Loading'
import { CastContext, castOf } from './lib/cast'
import { UndoDialog } from './components/UndoDialog'
import { I18nProvider, useT } from './lib/i18n'
import { makeT, type Vars } from '@harness/core/i18n'
import { CATALOGS, type MessageKey } from '../../shared/i18n/catalog'
import { errorInfo, errorText } from './lib/errors'
import { setMotion } from './lib/motion'
import { MediaPage } from './components/media/MediaPage'
import type { MediaArea } from './lib/media'

/** A message built outside React, translated where it is shown. */
export interface Msg {
  key: MessageKey
  vars?: Vars
}

/** English text of a message, for code that reads notice text (fixFor) and views not yet translated. */
const english = makeT<MessageKey>('en', CATALOGS)

/** Renders with the current `t`; App itself sits above the I18nProvider. */
function WithT({ children }: { children: (t: ReturnType<typeof useT>['t']) => ReactNode }) {
  return <>{children(useT().t)}</>
}

export interface ToolLive {
  name: string
  subject: string
  input: unknown
  progress: string
  done: boolean
  isError?: boolean
  denied?: boolean
  durationMs?: number
}

export interface Notice {
  id: number
  level: 'info' | 'warn' | 'error'
  /** English (or untranslated, from main) text; `msg` replaces it on screen when set. */
  text: string
  msg?: Msg
  /** A settings tab that fixes the problem, shown as a button. */
  fix?: 'providers' | 'usage' | 'agent' | 'chatgptUsage'
  /** The turn failed; offer to run the request again. */
  retry?: boolean
  /** The turn hit the step limit; offer to let the agent keep going. */
  resume?: boolean
  /** What the memory review changed after a turn; offer to undo it. */
  memory?: { sessionId: string; added: MemoryFact[]; removed: MemoryFact[] }
}

/** App errors from main (translated) whose fix is in Settings › Models, by catalogue key. */
const PROVIDER_FIXES: ReadonlySet<MessageKey> = new Set<MessageKey>(['main.error.providerOff', 'main.error.needsKey', 'main.error.addKey', 'main.error.noPainter'])

/**
 * Point notices at the settings tab that resolves them. Errors main throws are translated, so they
 * are matched by `code` (their catalogue key); the English patterns cover messages from core.
 */
function fixFor(text: string, code?: MessageKey): Notice['fix'] {
  if (code) return PROVIDER_FIXES.has(code) ? 'providers' : undefined
  // The plan's limit is managed on chatgpt.com, not in this app.
  if (/ChatGPT usage limit reached/i.test(text)) return 'chatgptUsage'
  if (/api key|(?:providers|models) ›|unauthori[sz]ed|\b401\b|turned off/i.test(text)) return 'providers'
  if (/budget/i.test(text)) return 'usage'
  if (/max steps/i.test(text)) return 'agent'
  return undefined
}

export interface LiveState {
  streamText: string
  streamReasoning: string
  tools: Record<string, ToolLive>
  notices: Notice[]
  context?: { tokens: number; length: number }
  /** What the chat is doing while nothing streams (Mixture of Agents asking its models). */
  status?: Msg
  lastUsage?: { prompt: number; completion: number; cost: number | null }
  /** Lobbies: the bot replying now. */
  speaker?: string | null
}

const emptyLive: LiveState = { streamText: '', streamReasoning: '', tools: {}, notices: [] }

type Action =
  | { type: 'state'; state: AppState }
  | { type: 'agent'; sessionId: string; event: AgentEvent }
  | { type: 'dismiss'; id: number }
  | { type: 'notice'; level: Notice['level']; text: string; msg?: Msg; code?: MessageKey; sessionId?: string }

interface Model {
  app: AppState | null
  /** Streaming state per chat, so background chats keep theirs while you look elsewhere. */
  lives: Record<string, LiveState>
}

let noticeId = 0

const NO_SESSION = ''
const activeId = (app: AppState | null) => app?.session?.meta.id ?? NO_SESSION

function withLive(m: Model, id: string, fn: (l: LiveState) => LiveState): Model {
  return { ...m, lives: { ...m.lives, [id]: fn(m.lives[id] ?? emptyLive) } }
}

function addNotice(l: LiveState, level: Notice['level'], text: string, retry?: boolean, msg?: Msg, code?: MessageKey): LiveState {
  const notice: Notice = { id: ++noticeId, level, text, fix: fixFor(text, code), ...(retry && { retry }), ...(msg && { msg }) }
  return { ...l, notices: [...l.notices, notice].slice(-5) }
}

function memoryMsg(added: MemoryFact[], removed: MemoryFact[]): Msg {
  const list = (facts: MemoryFact[]) => facts.map((f) => f.fact).join('; ')
  if (added.length && removed.length) return { key: 'chat.app.memorySavedRemoved', vars: { added: list(added), removed: list(removed) } }
  if (removed.length) return { key: 'chat.app.memoryRemoved', vars: { facts: list(removed) } }
  return { key: 'chat.app.memorySaved', vars: { facts: list(added) } }
}

/** A notice whose text is a catalogue message. */
const msgNotice = (l: LiveState, level: Notice['level'], msg: Msg): LiveState => addNotice(l, level, english(msg.key, msg.vars), false, msg)

function reducer(m: Model, a: Action): Model {
  if (a.type === 'state') {
    nameModels(a.state.plans)
    return { ...m, app: a.state }
  }
  if (a.type === 'dismiss') {
    const lives: Record<string, LiveState> = {}
    for (const [k, l] of Object.entries(m.lives)) lives[k] = { ...l, notices: l.notices.filter((n) => n.id !== a.id) }
    return { ...m, lives }
  }
  if (a.type === 'notice') return withLive(m, a.sessionId ?? activeId(m.app), (l) => addNotice(l, a.level, a.text, false, a.msg, a.code))
  const app = m.app
  if (!app) return m
  const e = a.event
  const id = a.sessionId
  // Only the chat on screen has its messages in `app.session`; others resync from main when opened.
  const shown = id === activeId(app)
  const live = m.lives[id] ?? emptyLive
  const setLive = (l: LiveState, next: AppState = app): Model => ({ app: next, lives: { ...m.lives, [id]: l } })
  const running = (on: boolean): AppState => ({
    ...app,
    running: shown ? on : app.running,
    runningSessions: on ? [...new Set([...app.runningSessions, id])] : app.runningSessions.filter((s) => s !== id),
  })
  switch (e.type) {
    case 'turn_start':
      return setLive({ ...live, streamText: '', streamReasoning: '', status: undefined, speaker: null, notices: live.notices.filter((n) => n.level !== 'error') }, running(true))
    case 'speaker':
      return setLive({ ...live, speaker: e.botId, streamText: '', streamReasoning: '' })
    case 'text':
      return setLive({ ...live, streamText: live.streamText + e.delta })
    case 'reasoning':
      return setLive({ ...live, streamReasoning: live.streamReasoning + e.delta })
    case 'stream_reset':
      return setLive({ ...live, streamText: '', streamReasoning: '', status: undefined })
    case 'message': {
      const clear = e.message.role === 'assistant' ? { streamText: '', streamReasoning: '', status: undefined } : {}
      if (!shown || !app.session) return setLive({ ...live, ...clear })
      const messages = app.session.messages.slice(0, e.index)
      messages[e.index] = e.message
      return setLive({ ...live, ...clear }, { ...app, session: { ...app.session, messages } })
    }
    case 'tool_start':
      return setLive({ ...live, tools: { ...live.tools, [e.callId]: { name: e.name, subject: e.subject, input: e.input, progress: '', done: false } } })
    case 'tool_progress': {
      const t = live.tools[e.callId]
      if (!t) return m
      return setLive({ ...live, tools: { ...live.tools, [e.callId]: { ...t, progress: (t.progress + e.text).slice(-20_000) } } })
    }
    case 'tool_end': {
      const t = live.tools[e.callId] ?? { name: e.name, subject: '', input: null, progress: '', done: false }
      const session = shown && app.session && e.result.display
        ? { ...app.session, displays: { ...app.session.displays, [e.callId]: e.result.display } }
        : app.session
      return setLive(
        { ...live, tools: { ...live.tools, [e.callId]: { ...t, done: true, isError: e.result.isError, denied: e.denied, durationMs: e.durationMs } } },
        { ...app, session },
      )
    }
    case 'usage':
      return setLive(
        {
          ...live,
          context: { tokens: e.contextTokens, length: e.contextLength },
          lastUsage: { prompt: e.record.promptTokens, completion: e.record.completionTokens, cost: e.record.cost },
        },
        // The summary's "this chat" figures belong to the chat that made the request.
        shown ? { ...app, usage: e.summary } : { ...app, usage: { ...e.summary, session: app.usage.session } },
      )
    case 'todos':
      return shown && app.session ? { ...m, app: { ...app, session: { ...app.session, todos: e.todos } } } : m
    case 'asides':
      return shown && app.session ? { ...m, app: { ...app, session: { ...app.session, asides: e.asides } } } : m
    case 'context':
      return setLive({ ...live, context: { tokens: e.tokens, length: e.length } })
    case 'compacted':
      return setLive(msgNotice(live, 'info', { key: 'chat.app.compacted', vars: { count: e.removedMessages } }))
    case 'notice':
      return setLive(addNotice(live, e.level, e.text))
    case 'fallback':
      return setLive(addNotice(live, 'info', e.text))
    case 'tool_input':
      return setLive({ ...live, status: { key: 'chat.app.writingTool', vars: { name: e.name, count: e.chars } } })
    case 'mixing':
      return setLive({ ...live, status: e.phase === 'proposing' ? { key: 'chat.app.mixingAsk', vars: { count: e.models.length } } : { key: 'chat.app.mixingCombine' } })
    case 'memory': {
      const msg = memoryMsg(e.added, e.removed)
      const notice: Notice = { id: ++noticeId, level: 'info', text: english(msg.key, msg.vars), msg, memory: { sessionId: id, added: e.added, removed: e.removed } }
      return setLive({ ...live, notices: [...live.notices, notice].slice(-5) })
    }
    case 'error':
      return setLive(addNotice(live, 'error', e.message, true))
    case 'turn_end': {
      let notices = live.notices
      // The step-limit and repeat notices come right before turn_end: give them a Continue button.
      if ((e.reason === 'max_steps' || e.reason === 'repeating') && notices.length) notices = [...notices.slice(0, -1), { ...notices.at(-1)!, resume: true }]
      return setLive({ ...live, notices, streamText: '', streamReasoning: '', status: undefined, speaker: null }, running(false))
    }
  }
  return m
}

type Panels = AppState['settings']['app']['panels']

interface PendingApproval {
  sessionId: string
  request: PermissionRequest
}

export function App() {
  const [{ app, lives }, dispatch] = useReducer(reducer, { app: null, lives: {} })
  const [pending, setPending] = useState<PendingApproval[]>([])
  /** The open settings page, or null while Settings is closed. */
  const [settingsPage, setSettingsPage] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  /** What the sidebar lists. */
  const [area, setArea] = useState<Area>(CHATS)
  /** What the main area shows in place of the chat: the Media page, every project, or one project's page. */
  const [page, setPage] = useState<{ kind: 'media'; area: MediaArea; project: string | null } | { kind: 'tasks'; /** Unfolds this job of the main chat. */ work?: string } | { kind: 'automations' } | { kind: 'projects' } | { kind: 'project'; id: string } | null>(null)
  const [newProject, setNewProject] = useState(false)
  const [rightTab, setRightTab] = useState<RightTab>('files')
  /** The empty chat behind a project page's message box. The page stays until something is sent in it. */
  const pageChat = useRef<string | null>(null)
  /** The chat that was open before a project page put its empty one in place. */
  const beforePage = useRef<string | null>(null)
  /** The automation another screen asked to see. */
  const [autoOpen, setAutoOpen] = useState<string | null>(null)
  const openAutos = useRef<(id: string | null) => void>(() => {})
  const talk = useRef((_text: string) => {})
  useTalkToNino((text) => talk.current(text))
  useEffect(() => onOpenAutomations((id) => openAutos.current(id)), [])
  const showChat = useCallback(() => {
    pageChat.current = null
    setSettingsPage(null)
    setPage(null)
  }, [])
  /** The bot dialog: `{}` for a new bot, `{ botId }` to edit one; null while closed. */
  const [botDialog, setBotDialog] = useState<{ botId?: string } | null>(null)
  const editBot = useCallback((botId?: string) => setBotDialog({ botId }), [])
  /** The lobby dialog: `{}` for a new lobby, `{ lobbyId }` to edit one; null while closed. */
  const [lobbyDialog, setLobbyDialog] = useState<{ lobbyId?: string } | null>(null)
  const editLobby = useCallback((lobbyId?: string) => setLobbyDialog({ lobbyId }), [])
  /** Startup failed before the first state arrived. */
  const [bootError, setBootError] = useState<string | null>(null)
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' })
  // Right (files, changes) and bottom (terminal) panels. Elite restores them open; Basic starts with them closed.
  const [panels, setPanels] = useState<Panels | null>(null)
  const [bottomUsed, setBottomUsed] = useState(false)
  const latest = useRef<AppState | null>(null)
  latest.current = app
  const layout = app?.settings.appearance.layout
  const layoutChosen = app?.settings.app.layoutChosen
  useEffect(() => {
    const s = latest.current?.settings
    if (!s) return
    const elite = s.appearance.layout === 'elite'
    setPanels((p) => {
      // First load: Basic opens nothing. Later layout changes (picker, Settings) open or close both.
      const saved = s.app.panels
      return { ...saved, rightOpen: elite && saved.rightOpen, bottomOpen: elite && saved.bottomOpen, ...(p && { right: p.right, bottom: p.bottom, preview: p.preview }) }
    })
  }, [layout, layoutChosen, app === null])
  useEffect(() => {
    if (panels?.bottomOpen) setBottomUsed(true)
  }, [panels?.bottomOpen])

  const setState = useCallback((state: AppState | null | undefined) => state && dispatch({ type: 'state', state }), [])

  // The window goes by the character's name, like the rest of the app.
  const face = app?.settings.appearance.character ?? new URLSearchParams(location.search).get('face')
  useEffect(() => {
    document.title = castOf(face).main.name
  }, [face])

  // Opening or starting a chat shows it, with the list it belongs to (a notification click, ⌘1–9, a new chat).
  const sessionId = app?.session?.meta.id
  const keepArea = useRef(false)
  const inMain = !!app && isHome(app)
  /** The chat to go back to from the main chat. */
  const lastChat = useRef<string | null>(null)
  if (sessionId && !inMain && !app?.session?.meta.lobbyId) lastChat.current = sessionId
  const inBots = !!app?.session && (isBotChat(app.settings, app.session.meta) || !!app.session.meta.lobbyId)
  useEffect(() => {
    if (!sessionId || sessionId === pageChat.current) return
    showChat()
    // Leaving a project page for Bots puts back the chat that was open; the list stays where you went.
    if (keepArea.current) keepArea.current = false
    else setArea(inMain ? 'home' : inBots ? 'bots' : CHATS)
  }, [sessionId, inMain, inBots, showChat])
  /** Shows the chat of a state that was asked for, in front of any page, with the list it belongs to. */
  const reveal = (s: AppState) => {
    setState(s)
    showChat()
    setArea(isHome(s) ? 'home' : s.session?.meta.lobbyId || isBotChat(s.settings, s.session?.meta ?? {}) ? 'bots' : CHATS)
  }
  const revealRef = useRef(reveal)
  revealRef.current = reveal
  // Sending from a project page goes on in the chat.
  const pageBusy = !!app && sessionId === pageChat.current && (app.running || !!app.session?.messages.length)
  useEffect(() => {
    if (!pageBusy) return
    showChat()
    setArea('chats')
  }, [pageBusy, showChat])
  /** Opens a project's page, with an empty chat of that project behind its message box. */
  const openProject = useCallback(
    (id: string) => {
      const cur = latest.current
      const p = cur?.projects.find((x) => x.id === id)
      setSettingsPage(null)
      setArea('projects')
      setPage({ kind: 'project', id })
      if (!cur || p?.archived || p?.folderMissing) return
      const s = cur.session
      if (cur.projectId === id && s && !s.messages.length && !cur.running && !s.meta.botId && !s.meta.lobbyId) return void (pageChat.current = s.meta.id)
      if (s?.messages.length) beforePage.current = s.meta.id
      api.projects.newChat(id).then(
        (state) => {
          pageChat.current = state.session?.meta.id ?? null
          setState(state)
        },
        (e: unknown) => failRef.current(e),
      )
    },
    [setState],
  )
  const fail = useCallback((e: unknown) => {
    const { text, key } = errorInfo(e)
    dispatch({ type: 'notice', level: 'error', text, code: key })
  }, [])
  const failRef = useRef(fail)

  // Read aloud: the speaker button on replies, automatic reading, and stopping on input.
  useSpeech(app, (level, text, msg, code) => dispatch({ type: 'notice', level, text, msg, code }))

  const boot = useCallback(() => {
    setBootError(null)
    api.getState().then(setState, (e: unknown) => setBootError(errorText(e)))
  }, [setState])

  useEffect(() => {
    boot()
    return api.onEvent((e) => {
      if (e.type === 'state') e.show ? revealRef.current(e.state) : setState(e.state)
      else if (e.type === 'agent') dispatch({ type: 'agent', sessionId: e.sessionId, event: e.event })
      else if (e.type === 'permission') setPending((p) => [...p, { sessionId: e.sessionId, request: e.request }])
      else if (e.type === 'permission_cancelled') setPending((p) => p.filter((r) => !(r.sessionId === e.sessionId && r.request.callId === e.callId)))
      else if (e.type === 'update') setUpdate(e.status)
      else if (e.type === 'open_tasks') (setSettingsPage(null), setArea('tasks'), setPage({ kind: 'tasks' }))
      else if (e.type === 'full_screen') document.documentElement.toggleAttribute('data-full-screen', e.on)
      else if (e.type === 'open_automation') openAutomations(e.id)
      else if (e.type === 'open_settings') setSettingsPage((p) => p ?? resolvePage(undefined))
    })
  }, [setState, boot])

  // The page's zoom, for what lies under the window buttons, which don't zoom.
  useEffect(() => {
    const measure = () => document.documentElement.style.setProperty('--zoom', (window.outerWidth && window.innerWidth ? window.outerWidth / window.innerWidth : 1).toFixed(3))
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // Appearance settings → CSS.
  const appearance = app?.settings.appearance
  useWearing(appearance)
  useEffect(() => {
    if (!appearance) return
    const root = document.documentElement
    setMotion(appearance.motion)
    root.dataset.ready = ''
    root.dataset.density = appearance.density
    root.dataset.diff = appearance.diffColors ? 'color' : 'plain'
    root.dataset.platform = app?.platform
    root.style.setProperty('--font-size', `${appearance.fontSize}px`)
    root.style.setProperty('--mono', appearance.codeFontFamily)
    if (appearance.fontFamily) root.style.setProperty('--sans', appearance.fontFamily)
    else root.style.removeProperty('--sans')
  }, [appearance, app?.platform])

  const live = lives[activeId(app)] ?? emptyLive
  // Each chat's approvals stay with that chat; only the one on screen can be answered.
  const approval = pending.find((p) => p.sessionId === activeId(app))?.request
  const question = app?.questions.find((q) => q.sessionId === activeId(app))?.request
  const answerQuestion = (text: string) => {
    if (question) api.agent.answer(activeId(app), question.callId, text).then(setState, fail)
  }
  // Stable, so memoized chat rows don't re-render on every streamed token.
  const onRetry = useCallback(() => void api.agent.retry().catch(fail), [fail])
  const onContinue = useCallback(() => void api.agent.send('continue').catch(fail), [fail])
  const onRevert = useCallback((at: number, file?: string) => void api.agent.revert(at, file).then(setState, fail), [setState, fail])
  const onUndoMemory = useCallback((m: NonNullable<Notice['memory']>) => void api.memory.undo(m.sessionId, m.added, m.removed).then(setState, fail), [setState, fail])
  const onEdit = useCallback((index: number, text: string, revert: boolean) => void api.agent.editMessage(index, text, revert).catch(fail), [fail])
  /** The turn whose undo is being confirmed (its chat and `Checkpoint.at`), or null. */
  const [undoAsk, setUndoAsk] = useState<{ sessionId: string; at: number } | null>(null)
  /** Asks to undo a turn's changes: `at`, or the latest turn that has changes (/undo and its shortcut). */
  const onUndo = useCallback((at?: number) => {
    const cur = latest.current
    const say = (level: Notice['level'], key: MessageKey) => dispatch({ type: 'notice', level, text: english(key), msg: { key } })
    if (!cur?.session || cur.session.meta.lobbyId) return
    if (cur.running) return say('warn', 'chat.undo.wait')
    const live = cur.session.checkpoints.filter((c) => Object.keys(c.files).length)
    const cp = at === undefined ? live.sort((a, b) => b.at - a.at)[0] : live.find((c) => c.at === at)
    if (!cp) return say('info', 'chat.undo.nothing')
    setUndoAsk({ sessionId: cur.session.meta.id, at: cp.at })
  }, [])
  const confirmUndo = useCallback(
    (at: number) =>
      api.agent.undo(at).then((r) => {
        setUndoAsk(null)
        setState(r.state)
        const msg: Msg = { key: 'chat.undo.done', vars: { count: r.restored.length } }
        dispatch({ type: 'notice', level: 'info', text: english(msg.key, msg.vars), msg })
      }, (e: unknown) => (setUndoAsk(null), fail(e))),
    [setState, fail],
  )
  /** Changes the panels on screen and saves them. */
  const savePanels = useCallback(
    (patch: Partial<Panels>) => {
      setPanels((p) => (p ? { ...p, ...patch } : p))
      const cur = latest.current?.settings
      if (cur) api.settings.set({ ...cur, app: { ...cur.app, panels: { ...cur.app.panels, ...patch } } }).then(setState, fail)
    },
    [setState, fail],
  )
  const toggleBottom = useCallback(() => panels && savePanels({ bottomOpen: !panels.bottomOpen }), [panels, savePanels])
  // One of the makers' own terminal programs, asked for from Settings.
  const [wanted, setWanted] = useState<{ program: string; n: number } | null>(null)
  useEffect(
    () =>
      onRunProgram((program) => {
        setWanted((w) => ({ program, n: (w?.n ?? 0) + 1 }))
        setSettingsPage(null)
        showChat()
        savePanels({ bottomOpen: true })
      }),
    [savePanels, showChat],
  )
  const toggleRight = useCallback(() => panels && savePanels({ rightOpen: !panels.rightOpen }), [panels, savePanels])
  const showChanges = useCallback(() => {
    setRightTab('changes')
    if (panels && !panels.rightOpen) savePanels({ rightOpen: true })
  }, [panels, savePanels])

  const respond = useCallback((sessionId: string, callId: string, a: PermissionAnswer) => {
    setPending((p) => p.filter((r) => !(r.sessionId === sessionId && r.request.callId === callId)))
    api.agent.respond(sessionId, callId, a)
  }, [])
  const answer = (a: PermissionAnswer) => approval && respond(activeId(app), approval.callId, a)
  const works = useMemo(() => app && { app, lives, pending, onAnswer: respond, onState: setState, onError: fail }, [app, lives, pending, respond, setState, fail])

  // From Nino's panel: a job of the main chat opens on the Tasks page, as that chat only shows what came of it.
  const openTask = (x: TaskItem) => {
    if (x.workId && x.state === 'working' && x.sessionId === app?.main.id) return (setArea('tasks'), setPage({ kind: 'tasks', work: x.workId }))
    api.sessions.open(x.sessionId).then(reveal, fail)
  }

  // Global shortcuts (rebindable ones come from Settings › System › Keyboard shortcuts).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!app) return
      const settings = app.settings
      const mac = isMac(app.platform)
      const is = (id: Parameters<typeof matchesShortcut>[2]) => matchesShortcut(e, settings, id, mac)
      const mod = mac ? e.metaKey : e.ctrlKey
      if (is('settings')) {
        e.preventDefault()
        setSettingsPage((p) => (p ? null : resolvePage(undefined)))
      } else if (settingsPage) {
        // Settings is open and handles its own keys.
        return
      } else if (is('terminal') && app.workspace && !page && !isHome(app)) {
        e.preventDefault()
        toggleBottom()
      } else if (is('filesPanel') && app.workspace && !page && !isHome(app)) {
        e.preventDefault()
        toggleRight()
      } else if (is('modelPicker')) {
        e.preventDefault()
        setPickerOpen((o) => !o)
      } else if (is('undoTurn')) {
        e.preventDefault()
        onUndo()
      } else if (is('newChat')) {
        e.preventDefault()
        showChat()
        api.sessions.create().then(setState, fail)
      } else if (mod && !e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code) && app.sessions[Number(e.code.slice(5)) - 1]) {
        // ⌘/Ctrl+1–9 jumps to the nth chat in the sidebar.
        e.preventDefault()
        const target = app.sessions[Number(e.code.slice(5)) - 1]
        showChat()
        if (target.id !== app.session?.meta.id) api.sessions.open(target.id).then(setState, fail)
      } else if (e.key === 'Escape' && approval && !pickerOpen && !page) {
        // Esc denies this chat's pending approval.
        e.preventDefault()
        answer({ type: 'deny' })
      } else if (e.key === 'Escape' && app?.running && !pickerOpen) {
        // Stops only the chat on screen.
        api.agent.stop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [app?.settings, app?.platform, app?.workspace, app?.running, app?.sessions, app?.session?.meta.id, approval, pickerOpen, settingsPage, page, showChat, setState, fail, toggleBottom, toggleRight, onUndo])

  // Share info counts which Settings tabs get opened (tab ids only).
  const settingsTab = settingsPage ? pageEntry(settingsPage).tab.id : null
  useEffect(() => {
    if (settingsTab) void api.app.track({ type: 'settings_page', page: settingsTab }).catch(() => {})
  }, [settingsTab])

  // Every screen, the loading one included, renders in the interface language.
  const language = app?.settings.appearance.language ?? 'system'
  const system = app?.systemLanguages
  const character = app?.settings.appearance.character ?? new URLSearchParams(location.search).get('face') ?? undefined
  if (!app) return <I18nProvider setting={language} system={system} character={character}><Loading error={bootError} onRetry={boot} /></I18nProvider>
  // First run: full-window setup until it's finished or skipped.
  if (!app.settings.app.onboarded)
    return (
      <I18nProvider setting={language} system={system} character={character}>
        <CastContext value={castOf(app.settings.appearance.character)}>
          <Onboarding app={app} onState={setState} onError={fail} />
          <ChatGptWelcome app={app} onState={setState} />
        </CastContext>
      </I18nProvider>
    )

  /** Opens Settings at a tab id ('providers', 'usage', …) or a section id ('model.aux'). */
  const openSettings = (tab?: string) => setSettingsPage(resolvePage(tab, app.settings))
  const anyReady = Object.values(app.ready).some(Boolean)
  const chat = !page
  const shownProject = page?.kind === 'project' ? app.projects.find((p) => p.id === page.id) : undefined
  const showPreview = chat && !!app.preview?.open && app.preview.chat === sessionId
  const openPreview = (on: boolean) => void api.preview.open(on).then(setState, fail)
  // One panel at a time on the right: the page takes the place of the files while it is open.
  const showRight = chat && !inMain && !!app.workspace && !!panels?.rightOpen && !showPreview
  const showBottom = chat && !inMain && !!app.workspace && !!panels?.bottomOpen
  const bots = !!app.session?.meta.lobbyId || (isBotChat(app.settings, app.session?.meta ?? {}) && !!app.session)
  const dismiss = (id: number) => dispatch({ type: 'dismiss', id })
  // Turning Bots off while they're on screen goes back to the chats.
  if (!areasFor(app.settings).includes(area)) setArea(CHATS)
  const chooseArea = (a: Area) => {
    setSettingsPage(null)
    setArea(a)
    if (a === 'home') {
      showChat()
      beforePage.current = null
      if (!inMain) api.main.open().then(setState, fail)
    } else if (a === 'media') setPage((p) => (p?.kind === 'media' ? p : { kind: 'media', area: 'pictures', project: null }))
    else if (a === 'projects') setPage({ kind: 'projects' })
    else if (a === 'tasks' || a === 'automations') setPage({ kind: a })
    else {
      // Back from a project page without writing anything: the chat you left.
      const back = beforePage.current
      // From the main chat to your chats: the last one, or a new one.
      if (inMain && a === 'chats') {
        showChat()
        const last = [...app.projects.flatMap((p) => p.sessions), ...app.looseChats].find((s) => s.id === lastChat.current)
        return void (last ? api.sessions.open(last.id) : api.projects.newChat(null)).then(setState, fail)
      }
      if (inMain) keepArea.current = false
      const unused = sessionId === pageChat.current && !app.session?.messages.length && !hasDraft(sessionId ?? '')
      showChat()
      if (unused && back && [...app.projects.flatMap((p) => p.sessions), ...app.looseChats].some((s) => s.id === back)) {
        keepArea.current = a === 'bots'
        api.sessions.open(back).then(setState, (e) => ((keepArea.current = false), fail(e)))
      }
      beforePage.current = null
    }
  }
  /** Says something in the main chat and shows it. */
  const sayInMain = (text: string) => {
    showChat()
    setArea('home')
    beforePage.current = null
    api.main
      .open()
      .then((s) => (setState(s), api.agent.send(text)))
      .catch(fail)
  }
  openAutos.current = (id) => (setAutoOpen(id), chooseArea('automations'))
  talk.current = (text) => (chooseArea('home'), startWriting(app.main.id, text))
  const home = inMain && !page
  const composer = (placeholder?: string) => <Composer key={activeId(app)} app={app} onState={setState} onError={fail} onOpenPicker={() => setPickerOpen(true)} onUndo={onUndo} placeholder={placeholder} />

  return (
    <I18nProvider setting={language} system={system} character={character}>
      <CastContext value={castOf(app.settings.appearance.character)}>
      <div className={`app ${settingsPage ? 'in-settings' : ''}`}>
        <Rail app={app} area={settingsPage ? null : area} onArea={chooseArea} onSettings={() => (settingsPage ? setSettingsPage(null) : openSettings())} shortcut={formatCombo(shortcutFor(app.settings, 'settings'), isMac(app.platform))} update={update} />
        {/* The app stays as it is behind Settings: a half-written message, a recording, a running terminal. */}
        <div className="app-body" hidden={!!settingsPage}>
          {!home && <Sidebar
            app={app}
            area={area}
            onState={setState}
            onError={fail}
            onChat={showChat}
            projectPage={page?.kind === 'project' ? page.id : null}
            away={!!page}
            onProject={openProject}
            onNewProject={() => setNewProject(true)}
            onEditBot={editBot}
            onEditLobby={editLobby}
            media={page?.kind === 'media' ? page : null}
            onMedia={(area, project) => setPage({ kind: 'media', area, project })}
            update={update}
          />}
          <main className={`main ${!page && !bots && app.settings.appearance.nino.show ? 'with-top' : ''} ${home ? 'home-chat' : ''}`}>
            {page?.kind === 'media' ? (
              <MediaPage
                app={app}
                area={page.area}
                project={page.project}
                onArea={(area) => setPage({ kind: 'media', area, project: page.project })}
                onProject={(project) => setPage({ kind: 'media', area: page.area, project })}
                onState={setState}
                onChat={() => chooseArea(inMain ? 'home' : CHATS)}
                onSettings={openSettings}
                onError={fail}
              />
            ) : page?.kind === 'automations' ? (
              <AutomationsPage app={app} open={autoOpen} onState={setState} onError={fail} onSay={sayInMain} onChat={reveal} />
            ) : page?.kind === 'tasks' ? (
              <WorkContext.Provider value={works}>
                <TasksPage key={page.work} app={app} work={page.work} live={live} onDismiss={dismiss} onState={setState} onError={fail} onSettings={openSettings} onChat={reveal} />
              </WorkContext.Provider>
            ) : page?.kind === 'projects' || (page && !shownProject) ? (
              <ProjectsPage app={app} live={live} onDismiss={dismiss} onState={setState} onError={fail} onSettings={openSettings} onProject={openProject} onNew={() => setNewProject(true)} />
            ) : shownProject ? (
              <WithT>
                {(t) => (
                  <ProjectPage
                    key={shownProject.id}
                    app={app}
                    project={shownProject}
                    live={live}
                    onDismiss={dismiss}
                    onState={setState}
                    onError={fail}
                    onSettings={openSettings}
                    onChat={() => (showChat(), setArea('chats'))}
                    onGone={() => setPage({ kind: 'projects' })}
                    composer={app.projectId === shownProject.id && app.session?.meta.id === pageChat.current ? composer(t('shell.composer.inProject', { name: shownProject.name })) : <button className="btn primary" onClick={() => openProject(shownProject.id)}>{t('bots.sidebar.newChat')}</button>}
                  />
                )}
              </WithT>
            ) : !anyReady && !app.session?.messages.length ? (
              <Welcome app={app} onState={setState} onError={fail} onSettings={openSettings} />
            ) : (
              <WorkContext.Provider value={works}>
                {panels && <ChatHeader app={app} panels={{ bottom: showBottom, right: showRight, hidden: home, onBottom: toggleBottom, onRight: showPreview ? () => (openPreview(false), savePanels({ rightOpen: true })) : toggleRight, preview: showPreview, onPreview: () => openPreview(!showPreview) }} onProject={openProject} bare={bots} />}
                {!bots && app.settings.appearance.nino.show && <TopNino key={`top-${sessionId}`} app={app} live={live} waiting={approval ? 'approval' : question ? 'question' : null} onState={setState} onError={fail} onTask={openTask} />}
                <Chat
                  key={sessionId}
                  app={app}
                  live={live}
                  onDismiss={dismiss}
                  onSettings={openSettings}
                  approval={approval ? { request: approval, onAnswer: answer } : undefined}
                  question={question ? { request: question, onAnswer: answerQuestion } : undefined}
                  onRetry={onRetry}
                  onContinue={onContinue}
                  onRevert={onRevert}
                  onUndo={onUndo}
                  onEdit={onEdit}
                  onUndoMemory={onUndoMemory}
                  onState={setState}
                  onError={fail}
                  onEditBot={editBot}
                  onEditLobby={editLobby}
                  onPicker={() => setPickerOpen(true)}
                />
                <div className="chat-foot">
                  {home && <HomeStrip app={app} onState={setState} onError={fail} />}
                  <WorkRows />
                  {!bots && !app.settings.appearance.nino.show && <StatusLine app={app} live={live} waiting={approval ? 'approval' : question ? 'question' : null} />}
                  {composer()}
                  <StatusBar app={app} live={live} onUsage={() => openSettings('usage')} onResources={() => openSettings('logs.performance')} onPlan={() => openSettings('providers.keys')} onChanges={showChanges} />
                </div>
              </WorkContext.Provider>
            )}
          </main>
          {showRight && panels && (
            <WithT>{(t) => (
            <aside className="side-right" style={{ width: panels.right }} aria-label={t('chat.app.filesPanel')}>
              <Resizer axis="x" label={t('chat.app.resizeFiles')} value={panels.right} min={220} max={Math.max(220, Math.min(1200, window.innerWidth - 700))} onChange={(right) => setPanels({ ...panels, right })} onCommit={(right) => savePanels({ right })} />
              <RightPanel app={app} onState={setState} onError={fail} onUndo={onUndo} tab={rightTab} onTab={setRightTab} />
            </aside>
            )}</WithT>
          )}
          {showPreview && panels && (
            <WithT>{(t) => (
            <aside className="side-right side-preview" style={{ width: panels.preview }} aria-label={t('preview.title')}>
              <Resizer axis="x" label={t('preview.resize')} value={panels.preview} min={300} max={Math.max(300, Math.min(2000, window.innerWidth - 700))} onChange={(preview) => setPanels({ ...panels, preview })} onCommit={(preview) => savePanels({ preview })} />
              <PreviewPanel key={app.preview!.chat} view={app.preview!} onState={setState} onError={fail} onClose={() => openPreview(false)} />
            </aside>
            )}</WithT>
          )}
          {/* Stays mounted once used, so terminals keep running while the panel is closed. */}
          {bottomUsed && panels && (
            <WithT>{(t) => (
            <section className="side-bottom" hidden={!showBottom} style={{ height: panels.bottom }} aria-label={t('chat.app.terminalPanel')}>
              <Resizer axis="y" label={t('chat.app.resizeTerminal')} value={panels.bottom} min={120} max={Math.max(120, Math.min(1000, window.innerHeight - 220))} onChange={(bottom) => setPanels({ ...panels, bottom })} onCommit={(bottom) => savePanels({ bottom })} />
              <TerminalPanel app={app} visible={showBottom && !settingsPage} wanted={wanted} onError={fail} />
            </section>
            )}</WithT>
          )}
        </div>
        {settingsPage && <SettingsPage app={app} page={settingsPage} onPage={setSettingsPage} onState={setState} onClose={() => setSettingsPage(null)} update={update} onEditBot={editBot} />}
        {undoAsk && app.session?.meta.id === undoAsk.sessionId && (() => {
          const cp = app.session.checkpoints.find((c) => c.at === undoAsk.at && Object.keys(c.files).length)
          return cp ? <UndoDialog key={`${undoAsk.sessionId}:${undoAsk.at}`} checkpoint={cp} cwd={app.session.meta.cwd} onCancel={() => setUndoAsk(null)} onConfirm={() => confirmUndo(cp.at)} /> : null
        })()}
        {pickerOpen && <ModelPicker app={app} onClose={() => setPickerOpen(false)} onState={setState} onError={fail} onPlans={() => openSettings('providers.accounts')} />}
        <ThemeBar onState={setState} onError={fail} />
        <ThemeOfferDialog onState={setState} onError={fail} />
        <ChatGptWelcome app={app} onState={setState} />
        {newProject && <NewProjectDialog onClose={() => setNewProject(false)} onState={setState} onError={fail} onMade={openProject} />}
        {lobbyDialog && <LobbyDialog key={lobbyDialog.lobbyId ?? 'new'} app={app} lobbyId={lobbyDialog.lobbyId} onClose={() => setLobbyDialog(null)} onState={setState} onError={fail} />}
        {botDialog && <BotDialog key={botDialog.botId ?? 'new'} app={app} botId={botDialog.botId} onClose={() => setBotDialog(null)} onState={setState} />}
      </div>
      </CastContext>
    </I18nProvider>
  )
}
