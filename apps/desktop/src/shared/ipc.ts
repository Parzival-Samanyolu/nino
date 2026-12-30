// Contract between the Electron main process and the renderer. Type-only imports from core.
import type { ThemeInfo, ThemeOffer, ThemesNow } from './themes'
import type { AutomationRun, MailDraft, Fit, HfResult, LlamaRuntimeStatus, MachineInfo, ServerState } from '@harness/core'
import type { Project } from '@harness/core'
export type { Fit, HfResult, LlamaRuntimeStatus, MachineInfo, ServerState }
export type AutomationRunView = AutomationRun
export type MailDraftView = MailDraft
import type {
  AcpView,
  Aside,
  ImageAttachment,
  PlanView,
  AgentEvent,
  ChatMessage,
  Checkpoint,
  DirListing,
  FileChange,
  FilePreview,
  ImportReport,
  IMessageStatus,
  WhatsAppStatus,
  LocalWhisperStatus,
  McpServerStatus,
  MemoryFact,
  MixtureInfo,
  ModelInfo,
  ModelRef,
  PermissionAnswer,
  PermissionMode,
  PermissionRequest,
  QuestionRequest,
  SessionMeta,
  Settings,
  TodoItem,
  ToolDisplay,
  UndoneTurn,
  UsageSummary,
  UsageStats,
  ModelPricing,
  ProviderUsage,
  UsageTotals,
} from '@harness/core'

export type {
  AcpView,
  ImportReport,
  UndoneTurn,
  IMessageStatus,
  WhatsAppStatus,
  AgentEvent,
  ChatMessage,
  Checkpoint,
  DirListing,
  FileChange,
  FilePreview,
  LocalWhisperStatus,
  McpServerStatus,
  MemoryFact,
  MixtureInfo,
  ModelInfo,
  ModelRef,
  PermissionAnswer,
  PermissionMode,
  PermissionRequest,
  QuestionRequest,
  SessionMeta,
  Settings,
  TodoItem,
  ToolDisplay,
  UsageSummary,
  ModelPricing,
  ProviderUsage,
  UsageTotals,
}

/** "Continue with ChatGPT" status. No tokens ever reach the renderer. */
export interface ChatGptState {
  signedIn: boolean
  email?: string
  /** Signed in and allowed to spend the ChatGPT plan. */
  planEnabled: boolean
  /** A sign-in is waiting for the browser. */
  pending: boolean
  /** The one-time "You're using your ChatGPT plan" note was dismissed. */
  welcomeSeen: boolean
  /** This computer's ChatGPT-plan requests over the last 30 days. */
  usage: ProviderUsage
}

/** One spoken chunk from an OpenAI-style provider. */
export interface SpeechAudio {
  audio: Uint8Array
  mediaType: 'audio/mpeg'
  /** Play at this rate (1 when the service already applied `voice.tts.rate`). */
  playbackRate: number
}

/** A picture in a chat, as the window gets it: the address of a small preview, without the picture itself. */
export type ShownImage = ImageAttachment & { preview?: string }

export interface SessionView {
  meta: SessionMeta
  messages: ChatMessage[]
  /** What you wrote while a turn runs, until it joins `messages`. */
  asides: Aside[]
  todos: TodoItem[]
  displays: Record<string, ToolDisplay>
  denied: string[]
  /** Turns that changed files and can still be reverted. */
  checkpoints: Checkpoint[]
  /** Turns whose changes were reverted, with the files put back. */
  undone: UndoneTurn[]
}

/** A job in the background of a chat. */
export interface WorkView {
  id: string
  /** The chat it belongs to. */
  chat: string
  title: string
  projectId?: string
  /** When its latest turn began (while it runs). */
  startedAt: number
  updatedAt: number
  ended?: SessionMeta['ended']
  /** Its changes were put back. */
  undone?: boolean
  /** An automation's run that is told in this chat; listed only while it goes on. */
  run?: boolean
  /** The command that proves it done runs right now. */
  checking?: string
}

/** A page that runs beside a chat. */
export interface PreviewView {
  chat: string
  title: string
  url: string
  open: boolean
  /** It answered when it was last asked. */
  up: boolean
  /** What serves it is still starting. */
  starting: boolean
  /** The job of this chat that works on it. */
  work?: string
}

/** Where something is in the window, or in a page. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The part of a live preview that was clicked. All but `picture` comes from the page itself. */
export interface PreviewPick {
  url: string
  /** What it is, in a few words: its tag, and what it says. */
  label: string
  selector: string
  html: string
  styles: string
  /** The components it belongs to, innermost last, when the page is built with React, Vue or Svelte. */
  component: string
  source: string
  rect: Box
  /** Where in the part the click was, for a game or a drawing. */
  point?: { x: number; y: number }
  view: { width: number; height: number }
  /** A picture of it and what is around it (PNG, base64). */
  picture?: string
}

export interface WorkSteps {
  messages: ChatMessage[]
  displays: Record<string, ToolDisplay>
  denied: string[]
  checkpoints: Checkpoint[]
  cwd: string
}

/** What undoing a turn did. */
export interface UndoResult {
  state: AppState
  /** The turn that was undone (`Checkpoint.at`). */
  at: number
  /** Files put back, relative to the chat's folder (absolute when outside it). */
  restored: string[]
}

export interface CommandInfo {
  name: string
  description: string
  source: 'builtin' | 'user' | 'project'
  plugin?: string
  /** Runs this skill (one command per turned-on skill). */
  skill?: string
}

export interface ToolInfo {
  name: string
  description: string
  source: 'builtin' | 'user' | 'project' | 'mcp'
  readOnly: boolean
  kind: string
  plugin?: string
}

/** Rough token cost: `listed` is sent with every request, `loaded` added when the agent loads the skill. */
export interface SkillTokensInfo {
  listed: number
  loaded: number
}

export interface SkillInfo {
  name: string
  description: string
  source: 'user' | 'project' | 'claude'
  dir: string
  plugin?: string
  tokens: SkillTokensInfo
}

/** A plugin from the built-in catalog, with its install state on this computer. */
export interface PluginInfo {
  id: string
  name: string
  description: string
  version: string
  /** The reviewed commit the catalog installs. */
  pin: string
  /** The repository's page. */
  sourceUrl: string
  /** The plugin's files on GitHub at the pin. */
  treeUrl: string
  includes: { tools: string[]; commands: string[]; skills: string[]; mcpServers: string[] }
  /** Where its app was found at launch, or null. */
  detected: string | null
  /** Where it would install for each scope; project is null without an open folder. */
  installPaths: { user: string; project: string | null }
  installed: {
    pin: string
    scope: 'user' | 'project'
    /** The project, for scope project. */
    cwd: string | null
    installedAt: number
    enabled: boolean
    dir: string
  } | null
  /** Being installed right now. */
  busy: boolean
}

export interface ExtensionsInfo {
  tools: ToolInfo[]
  commands: CommandInfo[]
  errors: { file: string; error: string }[]
  userDir: string
  projectDir: string | null
}

export interface MemoryInfo {
  global: string[]
  project: string[]
  globalFile: string
  projectFile: string | null
}

export interface ScheduleStatus {
  id: string
  /** ms since epoch, or null if it hasn't run. */
  lastRun: number | null
  /** null when it's off or missing a folder or prompt. */
  nextRun: number | null
  running: boolean
  /** Why the last run couldn't start. */
  error: string | null
}

/** A local speech model download in progress (whisper.cpp first if needed, then the model). */
export interface VoiceDownload {
  step: 'binary' | 'model'
  /** Model id being fetched. */
  model: string
  received: number
  /** 0 when the server didn't say. */
  total: number
}

export interface VoiceState {
  /** What the mic button uses now (from `voice.engine` and what's set up); null hides it. */
  engine: 'local' | 'provider' | null
  /** `models.transcription` is set and its provider is ready. */
  provider: boolean
  /** whisper.cpp and the downloaded models, plus the model local transcription would use. */
  local: LocalWhisperStatus & { model: string | null }
  download: VoiceDownload | null
}

/** A local model, curated or added (Settings › Models › Local models). */
export interface LocalModelView {
  id: string
  name: string
  description: string
  source: 'curated' | 'hf' | 'file'
  /** Bytes: weights plus image projector. */
  size: number
  /** Context the model runs with: the chosen one, else the automatic pick. */
  ctx: number
  /** No context chosen: `ctx` is picked for this machine. */
  auto: boolean
  /** What the automatic pick would be. */
  autoCtx: number
  /** The contexts the picker offers (up to the model's limit), with how each fits. */
  choices: { ctx: number; fit: Fit }[]
  /** Most context offered (the model's limit, capped at 128K). */
  maxCtx: number
  vision: boolean
  fit: Fit
  installed: boolean
  /** Bytes of an unfinished download on disk (resumes from there). */
  partial: number
}

/** A runtime or model download in progress. */
export interface LocalDownload {
  /** 'runtime', a model id, or `hf:<repo>/<file>`. */
  target: string
  label: string
  received: number
  total: number
}

export interface LocalStatus {
  runtime: LlamaRuntimeStatus
  machine: MachineInfo
  models: LocalModelView[]
  server: ServerState
  download: LocalDownload | null
  /** `<data>/llama`. */
  dir: string
  /** `settings.localModels.unloadAfterMin`. */
  unloadAfterMin: number | null
}

/** Feature use the renderer reports for share info (main turns these into counters). */
export type TrackEvent =
  | { type: 'settings_page'; page: string }
  | { type: 'onboarding'; outcome: 'finished' | 'skipped'; step: string }

/** An uncaught error in the page; main scrubs it before it's queued. */
export interface RendererError {
  kind: 'error' | 'rejection' | 'crash'
  message: string
  stack?: string
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** One line of the app log (`<data>/logs/app-YYYY-MM-DD.log`). Secrets are redacted before writing. */
export interface LogEntry {
  /** Epoch ms. */
  t: number
  level: LogLevel
  /** Where it came from: app, agent, provider, tool, mcp, updater, renderer… */
  src: string
  msg: string
  data?: Record<string, string | number | boolean | null>
}

/** One process in the resource monitor. */
export interface ProcessUsage {
  pid: number
  /** app: Electron's own processes. The rest are programs the app started. */
  kind: 'app' | 'mcp' | 'terminal' | 'local' | 'child'
  /** Electron's process type (Browser, Tab, GPU, Utility…), or Child. */
  type: string
  label: string
  /** Percent of one CPU core; null when not measured (programs the app started, on Windows). */
  cpu: number | null
  /** Bytes in RAM (working set / resident); null when not measured. */
  memory: number | null
  /** Processes counted in this row (a program and everything it started), when more than one. */
  count?: number
}

export interface ResourceSample {
  at: number
  processes: ProcessUsage[]
  /** Electron's processes together. */
  app: { memory: number; cpu: number }
  /** Programs the app started, together. `measured` is false where they can't be measured (Windows). */
  children: { memory: number; cpu: number; measured: boolean }
  system: { total: number; free: number; cpus: number }
  /** Electron doesn't report GPU memory, so only the name. */
  gpu: { name: string | null }
}

/** What an AI avatar is made from: the bot as typed in the editor, plus the user's own prompt. */
export interface BotAvatarRequest {
  name: string
  tagline: string
  persona: string
  prompt: string
}

/** A bot in the Bots tab, with its chats. */
export interface BotRow {
  id: string
  /** Its chats, newest first; the first is the one it opens to. */
  threads: { id: string; title: string; updatedAt: number; preview: string }[]
  /** Finished replying while another chat was on screen; cleared when opened. */
  unread: boolean
  running: boolean
  /** Waiting on an approval or a question. */
  awaiting: boolean
}

/** A lobby in the Bots tab, with its ongoing group chat. */
export interface LobbyRow {
  id: string
  /** The transcript it opens to; null before anyone said anything. */
  sessionId: string | null
  /** The last line, with who said it ("Ali: …"). */
  preview: string
  updatedAt: number
  /** Its bots talked while another chat was on screen; cleared when opened. */
  unread: boolean
  running: boolean
}

export interface AccountView {
  id: string
  label: string
  enabled: boolean
  /** Tried first. */
  active: boolean
  hasKey: boolean
  /** Resting after a rate limit, quota or key error until `until` (epoch ms). */
  cooling: { until: number; reason: string } | null
}

/** A project with what the window shows of it. */
export interface ProjectView extends Project {
  /** Its code folder was moved, deleted or is on a disk that isn't connected. */
  folderMissing: boolean
  /** Its chats, newest first. */
  sessions: SessionMeta[]
  files: { name: string; path: string; bytes: number; kind: 'text' | 'image' | 'pdf' | 'other' }[]
  /** What Nino remembers for this project. */
  memory: string[]
}

/** A maker's own program that Nino can be the window for. */
export interface ProgramInfo {
  id: string
  name: string
  maker: string
  installUrl: string
  /** What you type in a terminal to run it. */
  command: string
  /** In chats Nino shows, or in its own window in her terminal. */
  runs: 'chat' | 'terminal'
  /** It is on this computer. */
  found: boolean
}

/** A plan behind a program, for the model picker and Settings. */
export interface PlanInfo extends PlanView {
  id: string
  name: string
  maker: string
  installUrl: string
  command: string
  /** Its program is on this computer. */
  found: boolean
  /** The last 30 days through it, as far as its program reports them. */
  usage: ProviderUsage
}

export interface AppState {
  /** The day the price list in use was last checked, YYYY-MM-DD. */
  pricesDate: string
  version: string
  platform: NodeJS.Platform
  /** The OS's preferred languages, most preferred first; `appearance.language: 'system'` picks from these in main and renderer alike. */
  systemLanguages: string[]
  /** The user's home folder, so paths can be shown as ~/… */
  home: string
  settings: Settings
  /** Share info can't send in this build or session (XB_TELEMETRY=0 or an empty XB_TELEMETRY_URL). */
  shareInfoOff: boolean
  /** A Xarı profile on this computer that can be copied in: only while this profile is new and empty. */
  xari: { chats: number } | null
  keys: Record<string, boolean>
  /** Enabled and either has a key or doesn't need one. */
  ready: Record<string, boolean>
  /** Each provider's accounts in order; a single-key provider has one implicit "Default" account. */
  accounts: Record<string, AccountView[]>
  keyStorage: 'os' | 'basic'
  chatgpt: ChatGptState
  providerPresets: { id: string; name: string; baseUrl: string; requiresKey: boolean }[]
  /** Ids of providers that ship with the app and can't be removed. */
  builtinProviders: string[]
  /** Folder of the chat on screen. */
  workspace: string | null
  /** `workspace` is one the app keeps itself: a chat with no project, or a project without a code folder. */
  ownFolder: boolean
  /** Folders the files panel and terminals may open. */
  roots: string[]
  /** The branch checked out in `workspace`, or null when it isn't in a git repository. */
  git: string | null
  session: SessionView | null
  /** Chats in the project on screen (or with no project), newest first. */
  sessions: SessionMeta[]
  /** Every project in sidebar order, archived ones too. */
  projects: ProjectView[]
  /** Chats that are in no project, newest first. */
  looseChats: SessionMeta[]
  /** The project of the chat on screen. */
  projectId: string | null
  usage: UsageSummary
  mode: PermissionMode
  /** AFK mode is on for the chat on screen (never saved). */
  afk: boolean
  /** Why AFK mode can't be turned on for the chat on screen: its mode isn't Full auto, or it's a bot, gateway, lobby or automation chat. */
  afkBlocked: 'mode' | 'chat' | null
  /** What to type to turn it on. */
  afkPhrase: string
  /** Whether bash can run in the OS sandbox on this machine, and why not. */
  sandbox: { ok: boolean; reason?: string }
  /** Whether the chat shown in the window is working. */
  running: boolean
  /** Every chat with a turn in progress, in any folder. */
  runningSessions: string[]
  /** Jobs in the background of chats: the ones of the chat on screen, and recent ones of others. Newest first. */
  works: WorkView[]
  /** The live preview of the chat on screen. */
  preview: PreviewView | null
  /** When another program runs the chat on screen: its state, sign-ins and settings. */
  external: AcpView | null
  /** Every plan whose program can run a chat, and how it stands. */
  plans: PlanInfo[]
  /** The one main chat. `earlier`: messages that left its history can still be read. */
  main: { id: string; unread: boolean; earlier: boolean }
  /** Chats whose last message waits for the network. */
  offlineSessions: string[]
  /** The quick entry shortcut is on, but another app has it or this system allows none. */
  quickEntryTaken: boolean
  /** The programs Nino can be the window for, found on this computer or not. */
  programs: ProgramInfo[]
  /** Chats waiting for you to approve a tool or answer a question. */
  awaitingSessions: string[]
  /** Open ask_user questions, in every chat. */
  questions: { sessionId: string; request: QuestionRequest }[]
  extensions: ExtensionsInfo
  /** Skills for the folder on screen: yours, the project's and Claude Code's. */
  skills: SkillInfo[]
  /** Learned skills with a newer reviewed version: the skill's folder → what to install. */
  skillUpdates: Record<string, string>
  /** The plugin catalog, with what's installed and which apps were found. */
  plugins: PluginInfo[]
  /** Connection state of each configured MCP server, and which have a stored token. */
  /** `tokens`: which servers have a stored bearer token. `toolTokens`: rough size of each ready server's tool definitions, sent with every request. */
  mcp: { servers: McpServerStatus[]; tokens: Record<string, boolean>; /** Servers you are signed in to. */ accounts: Record<string, boolean>; toolTokens: Record<string, number> }
  /** Saved memories for the open folder and for every folder. */
  memory: MemoryInfo
  /** Run times of each schedule in settings. */
  schedules: ScheduleStatus[]
  /** The Automations inbox (newest 100 runs) and which mail accounts and notes sources have a saved secret. */
  automations: { runs: AutomationRun[]; unread: number; passwords: Record<string, boolean>; tokens: Record<string, boolean> }
  /** The browser the browser tools drive (from tools.browser.path or detection), or null if none was found. */
  browser: string | null
  /** A kept browser profile (saved site logins) exists in the data folder. */
  browserLogins: boolean
  /** How the mic button transcribes; null hides it. */
  voice: VoiceState
  /** Bots with a picture or pixel-art avatar: bot id → data URL. */
  botAvatars: Record<string, string>
  /** The Bots tab: one row per bot in settings (empty while the tab is off). */
  bots: BotRow[]
  /** The Bots tab's lobbies (empty while the tab is off). */
  lobbies: LobbyRow[]
  /** The iMessage gateway (macOS): listening, missing Full Disk Access, Automation blocked… */
  imessage: IMessageStatus
  /** The WhatsApp gateway: installing, linking (QR), connected… */
  whatsapp: WhatsAppStatus
  /** WhatsApp chats, newest first; `current` gets your next message (one at most). `messages` is -1 when not loaded. */
  whatsappChats: { id: string; title: string; createdAt: number; updatedAt: number; current: boolean; messages: number }[]
  paths: { data: string; sessions: string; usage: string }
}

export type UpdateStatus =
  | { state: 'idle' | 'checking' | 'none' }
  | { state: 'available' | 'downloading' | 'ready'; version?: string; percent?: number }
  | { state: 'error'; message: string }
  /** A new version exists but this build can't install it itself (ad-hoc signed macOS builds). */
  | { state: 'manual'; version: string; url: string }

export type UiEvent =
  | { type: 'agent'; sessionId: string; event: AgentEvent }
  | { type: 'permission'; sessionId: string; request: PermissionRequest }
  | { type: 'permission_cancelled'; sessionId: string; callId: string }
  /** `show`: the person asked to see this chat, so it comes in front of whatever page is open. */
  | { type: 'state'; state: AppState; show?: boolean }
  | { type: 'update'; status: UpdateStatus }
  /** Settings chosen in the app menu (macOS). */
  | { type: 'open_settings' }
  /** Shows one automation on its page. */
  | { type: 'open_automation'; id: string }
  /** A notification about several chats was clicked. */
  | { type: 'open_tasks' }
  /** macOS: the window went into full screen or out of it. */
  | { type: 'full_screen'; on: boolean }
  | { type: 'voice_download'; download: VoiceDownload }
  /** Local models: a fresh status (runtime, models, server) and download progress. */
  | { type: 'local'; status: LocalStatus }
  | { type: 'local_download'; download: LocalDownload }
  /** Output of a terminal opened with `term.open`. */
  | { type: 'term_data'; id: string; data: string }
  /** The terminal's shell ended (null: it was killed). */
  | { type: 'term_exit'; id: string; code: number | null }
  /** Something was made, started, stopped or put away; without `items` only the jobs changed. */
  | { type: 'media'; jobs: MediaJobView[]; items?: MediaItem[] }
  /** Accounts, keys or models for media changed: ask `media.options` again. */
  | { type: 'media_options' }
  /** A theme is being made, or yours changed. */
  | { type: 'themes'; now: ThemesNow }
  /** A theme file was opened with the app. */
  | { type: 'theme_offer'; offer: ThemeOffer }

/** A file on disk (`path`) or a pasted image (`data`, base64). Main reads and validates it. */
export interface AttachmentInput {
  name: string
  path?: string
  mediaType?: string
  data?: string
  /** What it says, when it is no file (the part of a live preview you clicked). */
  text?: string
  size?: number
}

/** An endpoint to try before it's saved (Settings › Models › Custom endpoints). */
export interface EndpointProbeInput {
  /** The provider id; a saved key for it is used when `key` is blank. */
  id?: string
  name?: string
  baseUrl: string
  api: 'auto' | 'openai' | 'anthropic'
  key?: string
  /** Also send a 5-token request to this model. */
  model?: string
}

export interface EndpointProbe {
  ok: boolean
  message: string
  /** The protocol that answered (what auto-detect picked). */
  api?: 'openai' | 'anthropic'
  models: string[]
}

export interface ProviderTestResult {
  ok: boolean
  message: string
  models?: number
}

export type { SynapseAccount } from '@harness/core/synapse'

import type { MediaKind, MediaModel, MediaProviderKind, MediaQuality, MediaShape } from '@harness/core/media'
export type { MediaModel, MediaKind, MediaProviderKind, MediaQuality, MediaShape }

/** A picture, sound or video: made on the Media page or in a chat. */
export interface MediaItem {
  id: string
  kind: MediaKind
  prompt: string
  /** Absolute path; shown through `mediaUrl`. */
  file: string
  mediaType: string
  bytes: number
  provider: string
  model: string
  /** The model's name, when it's known. */
  modelName?: string
  /** USD, estimated when the provider reports none; null = unknown. */
  cost: number | null
  /** Paid by a plan's allowance or an account's credits. */
  paid?: 'plan' | 'credits'
  seconds?: number
  width?: number
  height?: number
  /** Text the model sent with a picture. */
  note?: string
  /** The voice that speaks. */
  voice?: string
  /** The first picture of the ones this was changed from, and the one just before it. */
  root?: string
  from?: string
  /** When it was picked again over a later version. */
  front?: number
  /** Made in this chat. */
  chat?: string
  project?: string
  createdAt: number
}

/** One being made, or one that failed and wasn't put away yet. */
export interface MediaJobView {
  id: string
  kind: MediaKind
  prompt: string
  state: 'running' | 'failed'
  provider: MediaProviderKind
  providerName: string
  modelName: string
  shape?: MediaShape
  root?: string
  project?: string
  startedAt: number
  /** What it is doing, for slow ones. */
  text?: string
  error?: string
  /** `limit`: the plan or the credits are used up, for about `reset`. */
  code?: 'limit' | 'signIn'
  reset?: string
}

/** Something that makes media and is connected here (no key leaves main). */
export interface MediaSourceView {
  id: string
  name: string
  provider: MediaProviderKind
  pays: 'plan' | 'credits' | 'each'
  signedOut?: boolean
  models: MediaModel[]
}

export interface MediaElevenLabs {
  state: 'off' | 'signingIn' | 'connecting' | 'ready' | 'error'
  error?: string
}

export interface MediaOptions {
  sources: MediaSourceView[]
  /** What each kind goes to now; a kind nothing here makes is left out. */
  use: Partial<Record<MediaKind, { providerId: string; model: string }>>
  /** The voice for speech there; null = its own first one. */
  voice: { id: string; name: string } | null
  elevenLabs: MediaElevenLabs
  defaults: { quality: MediaQuality; videoSeconds: number }
}

export interface MediaVoice {
  id: string
  name: string
  about?: string
  /** It has a sample to listen to. */
  sample?: boolean
}

export interface MediaCreateRequest {
  kind: MediaKind
  /** The description, or the words to say for speech. */
  prompt: string
  /** How many, for pictures. */
  count?: number
  shape?: MediaShape
  quality?: MediaQuality
  transparent?: boolean
  style?: string
  seconds?: number
  /** The item to change: the result becomes its next version. */
  from?: string
  /** Pictures that go along, or the first frame of a video: paths of items or picked files. */
  images?: string[]
  project?: string
}


export interface HarnessApi {
  getState(): Promise<AppState>
  /** Copies the Xarı profile in; `restart` then opens the app with it. */
  importXari(): Promise<ImportReport>
  restart(): Promise<void>
  settings: {
    set(settings: Settings): Promise<AppState>
    /** Defaults for everything; keys, chats and this machine's folders stay. */
    reset(): Promise<AppState>
    /** Saves settings to a file, without keys or folder paths. */
    export(): Promise<boolean>
    /** Validates a file and applies it; rejects with the invalid fields named (nothing changes). Null when cancelled. */
    import(): Promise<AppState | null>
  }
  /** The color themes. The app's own and yours are both named by id; a theme that is gone is ignored. */
  themes: {
    now(): Promise<ThemesNow>
    info(id: string): Promise<ThemeInfo | null>
    /** Keeps the theme on show and puts it on. */
    keep(): Promise<AppState>
    drop(): Promise<void>
    /** Shows one of yours to change it with Nino. */
    edit(id: string): Promise<void>
    rename(id: string, name: string): Promise<void>
    copy(id: string, name: string): Promise<string | null>
    remove(id: string): Promise<AppState>
    /** Saves a theme as a file to share; false when cancelled. `name` is for the app's own, whose names are translated. */
    export(id: string, name?: string): Promise<boolean>
    /** Picks a theme file; null when cancelled. */
    open(): Promise<ThemeOffer | null>
    /** Reads a theme file that was dropped on the window. */
    read(text: string): Promise<ThemeOffer>
    /** Opened with the app and not answered yet. */
    waiting(): Promise<ThemeOffer | null>
    /** Adds an offered theme and puts it on, or forgets it. */
    answer(ticket: string, yes: boolean): Promise<AppState | void>
  }
  keys: {
    set(providerId: string, key: string | null): Promise<AppState>
  }
  /** Named accounts (API keys) per provider. Rename, turn off, reorder and pick the active one through settings. */
  accounts: {
    add(providerId: string, label: string, key: string): Promise<AppState>
    setKey(providerId: string, accountId: string, key: string | null): Promise<AppState>
    remove(providerId: string, accountId: string): Promise<AppState>
  }
  /** Sign in with a ChatGPT plan instead of an API key. */
  chatgpt: {
    /** Opens the browser and resolves once signed in. `consent`: ask again to allow plan use. */
    signIn(consent?: boolean): Promise<AppState>
    cancel(): Promise<AppState>
    /** `revoked: false`: the local sign-in is gone but ChatGPT couldn't confirm the session ended. */
    signOut(): Promise<{ state: AppState; revoked: boolean }>
    dismissWelcome(): Promise<AppState>
  }
  providers: {
    test(providerId: string): Promise<ProviderTestResult>
    /** Tries an endpoint that isn't saved yet. */
    probe(input: EndpointProbeInput): Promise<EndpointProbe>
    /** The Synapse key's plan and today's tokens; null without a key or on an older server. */
    synapseAccount(): Promise<import('@harness/core/synapse').SynapseAccount | null>
  }
  browser: {
    /** Closes running browsers and deletes the kept profile with its site logins. */
    clearLogins(): Promise<AppState>
  }
  models: {
    list(providerId: string, refresh?: boolean): Promise<ModelInfo[]>
  }
  workspace: {
    pick(): Promise<AppState>
    set(path: string): Promise<AppState>
  }
  projects: {
    /** Makes a project; a folder that already has one returns that project instead. */
    create(input: { name?: string; description?: string; instructions?: string; folder?: string | null }): Promise<{ state: AppState; id: string }>
    update(id: string, patch: { name?: string; description?: string; instructions?: string; archived?: boolean }): Promise<AppState>
    /** Sets or (null) clears the code folder. Neither folder is changed, and chats and memory stay with the project. */
    setFolder(id: string, folder: string | null): Promise<AppState>
    /** Deletes the project and the app's copies of its files. Its chats stay, with no project; its code folder isn't touched. */
    remove(id: string): Promise<AppState>
    reorder(ids: string[]): Promise<AppState>
    /** Shows a fresh chat in a project, or (null) in none. */
    newChat(id: string | null): Promise<AppState>
    /** Native folder picker; null when cancelled. */
    pickFolder(): Promise<string | null>
    /** Native file picker, then copies the files into the project. */
    pickFiles(id: string): Promise<AppState>
    addFiles(id: string, paths: string[]): Promise<AppState>
    removeFile(id: string, name: string): Promise<AppState>
    addMemory(id: string, fact: string): Promise<AppState>
    removeMemory(id: string, fact: string): Promise<AppState>
  }
  sessions: {
    open(id: string): Promise<AppState>
    /** New chat in `cwd`, or in the current folder; with `botId`, a chat with that bot (it must be turned on). */
    create(cwd?: string, botId?: string): Promise<AppState>
    remove(id: string): Promise<AppState>
    removeAll(): Promise<AppState>
  }
  agent: {
    send(text: string, attachments?: AttachmentInput[]): Promise<void>
    stop(): Promise<void>
    setModel(ref: ModelRef): Promise<AppState>
    setMode(mode: PermissionMode): Promise<AppState>
    /** AFK mode for the chat on screen; turning it on needs the phrase, checked in the main process. */
    setAfk(on: boolean, phrase?: string): Promise<AppState>
    /** Mixture of Agents on or off for the chat on screen. */
    setMoa(on: boolean): Promise<AppState>
    compact(): Promise<boolean>
    respond(sessionId: string, callId: string, answer: PermissionAnswer): Promise<void>
    /** Answers an ask_user question ('' dismisses it). */
    answer(sessionId: string, callId: string, text: string): Promise<AppState>
    /** Runs the failed request of the chat on screen again. */
    retry(): Promise<void>
    /** Restores the files a turn changed (or just `file`), in the chat on screen. */
    revert(at: number, file?: string): Promise<AppState>
    /** Restores every file a turn changed (the latest turn with changes when `at` is left out), in the chat on screen. */
    undo(at?: number): Promise<UndoResult>
    /** Replaces an earlier message of the chat on screen and runs from there. */
    editMessage(index: number, text: string, revert: boolean): Promise<void>
  }
  /** Jobs in the background of a chat. */
  works: {
    stop(id: string): Promise<AppState>
    /** What it did so far; null when it's gone. */
    read(id: string): Promise<WorkSteps | null>
    /** Puts back every file it changed. */
    undo(id: string): Promise<AppState>
  }
  /** The live preview beside the chat on screen. */
  preview: {
    /** Opens or closes it; one that stopped starts again. */
    open(on: boolean): Promise<AppState>
    /** Brings back a page that the chat showed before. */
    show(what: { title?: string; url?: string; path?: string; command?: string }): Promise<AppState>
    /** Asks whether the page still answers. */
    check(): Promise<AppState>
    reload(): Promise<void>
    /** Waits for a click on a part of the page. `box`: where the page is in the window. Null when it was given up. */
    pick(box: Box): Promise<PreviewPick | null>
    stopPick(): Promise<void>
    /** Says in the chat what should change about a part. */
    ask(text: string, pick: PreviewPick): Promise<void>
  }
  /** Plans whose own program runs the chats on their models, such as Google's. */
  plans: {
    /** Looks whether its program is signed in, and opens the sign-in in the browser when it has only one way. */
    connect(id: string): Promise<AppState>
    signIn(id: string, methodId: string): Promise<AppState>
    cancel(id: string): Promise<AppState>
    signOut(id: string): Promise<AppState>
  }
  /** The one main chat, tied to no project. */
  main: {
    open(): Promise<AppState>
    /** Empties it; what was said stays under "Show earlier". */
    clear(): Promise<AppState>
    /** Messages that left its history, a page at a time, newest page first. */
    earlier(skip: number): Promise<{ messages: ChatMessage[]; more: boolean; next: number }>
  }
  /** The program behind the chat on screen, when one runs it. */
  external: {
    /** Runs one of the program's own sign-ins, which open its maker's page in the browser. */
    signIn(methodId: string): Promise<AppState>
    setOption(id: string, value: string): Promise<AppState>
    /** Tries to start the program of the chat on screen again. */
    retry(): Promise<AppState>
    /** Looks for the programs on this computer again. */
    find(): Promise<AppState>
  }
  fs: {
    /** One directory of an open folder (folders first; ignored and noisy entries skipped). Refuses paths outside open folders. */
    tree(dir: string): Promise<DirListing>
    /** The start of a file in an open folder, for a read-only preview. */
    read(path: string): Promise<FilePreview>
  }
  session: {
    /** Files the chat changed, diffed against what's on disk now. */
    diff(id: string): Promise<FileChange[]>
  }
  term: {
    /** Starts a shell, or the terminal program with this id, in `cwd` (an open folder); returns the terminal's id. */
    open(cwd: string, cols: number, rows: number, programId?: string): Promise<string>
    write(id: string, data: string): void
    resize(id: string, cols: number, rows: number): void
    kill(id: string): void
  }
  files: {
    /** Native file picker for attachments. */
    pick(): Promise<AttachmentInput[]>
    /** Absolute path of a dropped File (Electron removed File.path). Empty if it has none. */
    pathFor(file: File): string
  }
  usage: {
    exportCsv(): Promise<boolean>
    clear(): Promise<AppState>
    /** Looks for a newer price list now. `reached` is false when it can't be had. */
    updatePrices(): Promise<{ state: AppState; reached: boolean }>
    /** Settings > Stats. */
    stats(): Promise<UsageStatsView>
  }
  mcp: {
    restart(id: string): Promise<AppState>
    setToken(id: string, token: string | null): Promise<AppState>
    /** Opens the server's own sign-in in the browser, for one that wants your account there. */
    signIn(id: string): Promise<AppState>
    cancelSignIn(id: string): Promise<void>
    signOut(id: string): Promise<AppState>
  }
  plugins: {
    list(): Promise<PluginInfo[]>
    /** Downloads the reviewed files, checks each one's sha256 and turns the plugin on. Also updates to a new pin. */
    install(id: string, scope: 'user' | 'project'): Promise<AppState>
    /** Deletes the plugin's folder and its MCP servers. */
    remove(id: string): Promise<AppState>
    setEnabled(id: string, on: boolean): Promise<AppState>
  }
  memory: {
    remove(scope: 'project' | 'global', fact: string): Promise<AppState>
    clear(scope: 'project' | 'global'): Promise<AppState>
    /** Reverts what the memory review did after a turn in `sessionId`'s folder. */
    undo(sessionId: string, added: MemoryFact[], removed: MemoryFact[]): Promise<AppState>
  }
  extensions: {
    reload(): Promise<AppState>
    openDir(which: 'user' | 'project'): Promise<void>
  }
  skills: {
    /** Deletes the skill's folder. */
    remove(dir: string): Promise<AppState>
    /** Updates a learned skill to the reviewed version this app knows. */
    install(id: string): Promise<AppState>
  }
  schedules: {
    /** Adds an automation, or replaces the one with its id. */
    save(s: Settings['schedules'][number]): Promise<AppState>
    remove(id: string): Promise<AppState>
    /** Pauses all of them, or lets them go on. */
    pause(on: boolean): Promise<AppState>
    /** Starts the schedule in a new chat now, unless its last run is still going. */
    runNow(id: string): Promise<AppState>
    /** Turns the morning brief on or off, making it the first time. `time`: "HH:MM", kept as it was when left out. */
    setBrief(on: boolean, time?: string): Promise<AppState>
    /** Folder picker that only returns the path (doesn't open the folder). */
    pickFolder(): Promise<string | null>
  }
  automations: {
    /** Marks a run (or every run) as seen. */
    markRead(id: string | 'all'): Promise<AppState>
    removeRun(id: string): Promise<AppState>
    /** Sends one draft now; throws with the server's reason when it can't. */
    send(runId: string, draftId: string): Promise<AppState>
    /** Sends every waiting draft of a run. */
    sendAll(runId: string): Promise<AppState>
    /** `to` and `cc` as comma-separated addresses. */
    edit(runId: string, draftId: string, patch: { to?: string; cc?: string; subject?: string; body?: string; disclose?: boolean }): Promise<AppState>
    skip(runId: string, draftId: string): Promise<AppState>
  }
  mail: {
    /** Saves (or with null, removes) an account's password in the keychain. */
    setPassword(accountId: string, password: string | null): Promise<AppState>
    /** Logs in to IMAP and SMTP; throws with what failed. */
    test(accountId: string): Promise<AppState>
  }
  notes: {
    setToken(sourceId: string, token: string | null): Promise<AppState>
    /** How many notes the source returns; throws with why it can't be read. */
    test(sourceId: string): Promise<number>
    pickVault(): Promise<string | null>
  }
  imessage: {
    /** Texts "Nino is connected." to the first allowed sender. Throws with the reason when it can't. */
    test(): Promise<AppState>
    /** Reads chat.db again now (after granting Full Disk Access). */
    check(): Promise<AppState>
    /** Opens System Settings at Full Disk Access or Automation. */
    openPrivacy(pane: 'disk' | 'automation'): Promise<void>
    /** Folder picker that only returns the path. */
    pickFolder(): Promise<string | null>
  }
  whatsapp: {
    /** Starts the bridge again (Retry, Link again, Show a new code). */
    retry(): Promise<AppState>
    /** Asks for a pairing code for this phone number instead of the QR code. */
    pair(phone: string): Promise<AppState>
    /** Logs this computer out of WhatsApp and deletes the link. */
    unlink(): Promise<AppState>
    /** Sends "Nino is connected." to your "Message yourself" chat. */
    test(): Promise<AppState>
    /** Ends the current WhatsApp chat (kept in history); your next message starts a new one. */
    newChat(): Promise<AppState>
    /** Folder picker that only returns the path. */
    pickFolder(): Promise<string | null>
  }
  bots: {
    /** Picks an image and copies it into the data folder; the dialog saves the path with the bot. Null when cancelled. */
    pickAvatar(): Promise<{ path: string; url: string } | null>
    /** Folder picker for a bot's own folder; only returns the path. */
    pickFolder(): Promise<string | null>
    /** Opens the bot's ongoing chat (its latest), or starts one. */
    open(botId: string): Promise<AppState>
    /** Starts a fresh chat with the bot; its earlier chats stay in its history. */
    newThread(botId: string): Promise<AppState>
    /** Which provider would make an AI avatar (the first OpenAI or OpenRouter one with a key), or null if none can. */
    imageProvider(): Promise<{ id: string; name: string; model: string } | null>
    /** Makes a picture for a bot's avatar with that provider. The renderer pixelates it, then saves it with `saveAvatar`. */
    generateAvatar(input: BotAvatarRequest): Promise<{ dataUrl: string; provider: string; model: string }>
    /** Saves a pixel avatar's PNG bytes into the data folder; the dialog saves the path with the bot. */
    saveAvatar(png: Uint8Array): Promise<{ path: string; url: string }>
  }
  lobbies: {
    /** Opens the lobby's group chat (its latest transcript), or starts one. */
    open(lobbyId: string): Promise<AppState>
    /** More rounds of the bots on screen talking among themselves. Resolves when they stop. */
    keepTalking(): Promise<void>
  }
  voice: {
    /** Asks the OS for microphone access (macOS); true when recording may start. */
    prepare(): Promise<boolean>
    /** Turns a recording into text: WAV for the local engine, the recorder's format for a provider. */
    transcribe(audio: Uint8Array, mediaType: string): Promise<string>
    /** Downloads whisper.cpp (where a build is published and none is installed) and the `voice.localModel` model. Progress arrives as `voice_download` events. */
    download(): Promise<AppState>
    cancelDownload(): Promise<AppState>
    /** Deletes a downloaded model, or the downloaded whisper.cpp ('binary'). */
    remove(what: string): Promise<AppState>
  }
  tts: {
    /** One chunk of text → MP3 through the `voice.tts.openai` provider (the system voice plays in the page). */
    synthesize(text: string, botId?: string | null, preview?: { openai?: string | null; rate?: number | null; style?: string }): Promise<SpeechAudio>
  }
  local: {
    status(): Promise<LocalStatus>
    /** Downloads the pinned llama.cpp build. Progress arrives as `local_download` events. */
    installRuntime(): Promise<LocalStatus>
    removeRuntime(): Promise<LocalStatus>
    /** Downloads a curated model (resuming a partial one). */
    download(id: string): Promise<LocalStatus>
    /** Downloads a Hugging Face search result's picked quant. */
    downloadHf(result: HfResult): Promise<LocalStatus>
    cancelDownload(): Promise<LocalStatus>
    /** Deletes a model's downloaded files; an added file is only forgotten. */
    remove(id: string): Promise<LocalStatus>
    /** GGUF repos on Hugging Face, each with a quant sized to this machine. */
    search(query: string): Promise<HfResult[]>
    /** Picks a .gguf file and adds it; null when cancelled. */
    addFile(): Promise<LocalStatus | null>
    /** Makes the model the default for new chats and the chat on screen, and starts loading it. */
    use(id: string): Promise<AppState>
    /** Stops the running llama-server. */
    stop(): Promise<LocalStatus>
    /** Chooses a model's context size (null = automatic); reloads it if it's running. */
    setContext(id: string, ctx: number | null): Promise<LocalStatus>
    /** Minutes of idle time before llama-server is stopped (null = never). */
    setUnload(minutes: number | null): Promise<LocalStatus>
  }
  app: {
    /** Counts a feature use for share info; nothing is sent while it's off. */
    track(e: TrackEvent): Promise<void>
    /** Reports an uncaught error in the page: written to the app log, and for share info. */
    reportError(e: RendererError): Promise<void>
    openExternal(url: string): Promise<void>
    openPath(path: string): Promise<void>
    /** Shows a file in Finder / Explorer / the file manager. */
    showItem(path: string): Promise<void>
    checkForUpdates(): Promise<void>
    installUpdate(): Promise<void>
  }
  logs: {
    /** The newest entries, newest first. */
    read(): Promise<LogEntry[]>
    openFolder(): Promise<void>
    /** Saves every kept entry as a text file; false when cancelled. */
    export(): Promise<boolean>
  }
  media: {
    /** What is connected, its models with their prices, and what each kind goes to. */
    options(): Promise<MediaOptions>
    /** Everything made, newest first, and what is being made. Changes come as `media` events. */
    list(): Promise<{ items: MediaItem[]; jobs: MediaJobView[] }>
    /** Starts one or more. They go on when the page is left. */
    create(req: MediaCreateRequest): Promise<void>
    /** Stops one that runs, or puts a failed one away. */
    cancel(jobId: string): Promise<void>
    /** Makes this version the one that shows and that changes start from. */
    front(id: string): Promise<void>
    remove(id: string): Promise<void>
    /** Picks pictures to change or start a video from; empty when cancelled. */
    pickImages(): Promise<{ path: string; name: string }[]>
    /** Copies an item into the open folder's media folder; returns the new path. */
    saveToProject(id: string): Promise<string>
    /** Asks where to save a copy; false when cancelled. */
    download(id: string): Promise<boolean>
    /** A made sound's bytes, to draw its shape; null when it's gone, too long, or not one the app shows. */
    read(file: string): Promise<Uint8Array | null>
    /** A source's voices. */
    voices(sourceId: string): Promise<MediaVoice[]>
    /** The path of a voice's own sample; null when it has none. */
    sample(voiceId: string): Promise<string | null>
    /** Opens ElevenLabs' sign-in in the browser; ends when it's done or was left. */
    connectElevenLabs(): Promise<void>
    cancelElevenLabs(): Promise<void>
    disconnectElevenLabs(): Promise<void>
  }
  monitor: {
    /** Memory and CPU now. Call it only while a readout is on screen. */
    sample(): Promise<ResourceSample>
  }
  onEvent(cb: (e: UiEvent) => void): () => void
}

export const IPC_EVENT = 'harness:event'

/** Settings > Stats: everything from the usage log, plus the busiest chat's title (null once that chat is deleted). */
export interface UsageStatsView {
  stats: UsageStats
  topChatTitle: string | null
}

/** The URL the page shows a media file at: served by main, only from open folders and the Media tab's gallery. */
export function mediaUrl(file: string): string {
  return `nino-media://file/${encodeURIComponent(file)}`
}
