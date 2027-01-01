import { formatDate } from '@harness/core/i18n'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  AFK_PHRASE,
  Agent,
  AccountCooldowns,
  addProjectFile,
  chatProjectContext,
  foldersToProjects,
  listProjectFiles,
  MAX_PROJECT_FILE_BYTES,
  MAX_PROJECT_FILES,
  looseChatsDir,
  newProject,
  projectFilesDir,
  projectForDir,
  projectNameFor,
  projectOf,
  projectWorkDir,
  removeProjectFile,
  withFolderProject,
  type Project,
  ChatGptAuth,
  ChatGptAuthError,
  CHATGPT_PROVIDER_ID,
  accountKeyId,
  accountOrder,
  activeAccountKey,
  hasAccountKey,
  isAfkPhrase,
  sandboxSupport,
  providerAccounts,
  DEFAULT_ACCOUNT_ID,
  activeBot,
  avatarPrompt,
  botThreads,
  generateImage,
  hasAvatarFile,
  IMAGE_MODELS,
  imageProviderKind,
  chatBot,
  chatDefaults,
  chatPreview,
  isBotChat,
  latestBotThread,
  shownBots,
  LobbyChat,
  ACP_PROGRAMS,
  PriceUpdates,
  planCost,
  planPricing,
  pricesDate,
  briefContext,
  ScheduleSchema,
  automationTools,
  quietUntil,
  readRun,
  runNote,
  userAsked,
  type AutomationHost,
  taskBoard,
  TERMINAL_PROGRAMS,
  AcpChat,
  AcpPlan,
  acpProgram,
  ChatArchive,
  homePrompt,
  workPrompt,
  jobPrompt,
  jobTools,
  jobChanges,
  reviewText,
  afterFailure,
  checkMessage,
  goOnMessage,
  pickUpMessage,
  lookOverMessage,
  told,
  MAX_WENT,
  MAX_SENT,
  MAX_PICKED,
  PAIR,
  partnerOf,
  previewTool,
  type Job,
  type PreviewWhat,
  workTools,
  type WorkHost,
  type Aside,
  type AgentOptions,
  homeTools,
  LENT_TOOLS,
  ToolLender,
  workMessage,
  type HomeHost,
  findProgram,
  lobbyBots,
  lobbySpeakers,
  shownLobbies,
  McpManager,
  McpOAuth,
  ELEVENLABS_SERVER,
  MemoryStore,
  type MemoryFact,
  Permissions,
  ProviderRegistry,
  LEARN_SKILL_TOOL,
  SAVE_SKILL_TOOL,
  SEARCH_KEY_ID,
  closeBrowsers,
  findBrowser,
  IMessageGateway,
  WhatsAppGateway,
  SessionStore,
  USER_EXT_DIR,
  UsageTracker,
  assembleTools,
  builtinTools,
  expandSlashCommand,
  skillCommands,
  imageFromData,
  loadAttachment,
  loadExtensions,
  loadSettingsFile,
  newSession,
  ownWords,
  PROVIDER_PRESETS,
  ProviderError,
  BUILTIN_PROVIDERS,
  LOCAL_PROVIDER_ID,
  upsertLocalProvider,
  canTranscribe,
  checkpointChanges,
  listDir,
  readPreview,
  rootFor,
  chooseVoiceEngine,
  installWhisperBinary,
  installWhisperModel,
  localWhisperStatus,
  pickWhisperModel,
  providerReady,
  removeWhisper,
  runWhisperCli,
  transcribe,
  openaiSpeech,
  speechModelTakesSpeed,
  WHISPER_MODELS,
  whisperModelPath,
  pushRecent,
  parseSettings,
  patchLiveSettings,
  readLiveSettings,
  saveSettingsFile,
  exportSettings,
  importSettings,
  resetSettings,
  guessProviderApi,
  ProviderConfigSchema,
  projectExtDir,
  PLUGIN_CATALOG,
  SKILL_CATALOG,
  mcpToolName,
  skillTokens,
  installSkill,
  readInstalledSkills,
  writeInstalledSkills,
  type InstalledSkill,
  activePlugins,
  detectPlugins,
  detectSecretBackend,
  findXariProfile,
  hasOwnChats,
  importXariProfile,
  XARI_KEYCHAIN_SERVICE,
  type ImportReport,
  installPlugin,
  mergePluginServers,
  pluginDir,
  pluginMcpServers,
  pluginRoot,
  pluginTreeUrl,
  readInstalled,
  uninstallPlugin,
  writeInstalled,
  type InstalledPlugin,
  type PluginScope,
  type AgentEvent,
  type DirListing,
  type FileAttachment,
  type FileChange,
  type FilePreview,
  type ImageAttachment,
  type LoadedExtensions,
  type SlashCommand,
  type ModelRef,
  type PermissionAnswer,
  type PermissionMode,
  type PermissionRequest,
  type QuestionRequest,
  type Schedule,
  type RunTrigger,
  type TurnEndReason,
  type ChatMessage,
  mailSecretId,
  notesSecretId,
  parseAddressList,
  runSummary,
  type Session,
  type SessionMeta,
  type MediaKind,
  type MediaOutput,
  type ToolDisplay,
  type Usage,
  type Settings,
  type TelemetrySink,
  type SystemInfo,
  appSession,
  appSnapshot,
  installedModels,
  telemetryModel,
  telemetryProvider,
  type Tool,
  type WhisperModelId,
  settingsPath,
  computeStats,
} from '@harness/core'
import { fetchSynapseAccount, SYNAPSE_PROVIDER_ID, type SynapseAccount } from '@harness/core/synapse'
import type { AccountView, AppState, AttachmentInput, BotAvatarRequest, BotRow, LobbyRow, ProgramInfo, ProjectView, EndpointProbe, EndpointProbeInput, ExtensionsInfo, MemoryInfo, PluginInfo, ProviderTestResult, SessionView, UiEvent, UndoResult, SpeechAudio, VoiceDownload, VoiceState, UsageStatsView, PreviewPick, WorkSteps, WorkView } from '../shared/ipc'
import { LocalModels } from './local-models'
import type { PanelState } from '../shared/panel'
import type { QuickState } from '../shared/quick'
import { AppError, appName, mainLanguage, systemLanguages, tm } from './i18n'
import { log } from './logger'
import type { KnownChild } from './resources'
import { EDITION } from '../shared/edition'
import { Automations } from './automations'
import { Scheduler } from './scheduler'
import { settingsTools, type SettingsToolHost } from './settings-tools'
import type { ThemeStore } from './themes'
import { themeTools, type ThemeHost } from './theme-tools'
import { SecretStore } from './secrets'
import { Terminals } from './terminals'
import { isMediaFile, MediaStudio } from './media'
import { MediaAccounts } from './media-accounts'
import type { MessageKey } from '../shared/i18n/catalog'
import { LivePreviews, pickText } from './live-preview'
import { Previews, type Shrink } from './previews'

const MAX_ATTACHMENTS = 10

/** MCP bearer tokens live next to API keys, under their own prefix. */
/** The window needs only how many chats there are, not where. */
const pickChats = (p: { chats: number } | null) => p && { chats: p.chats }
const mcpSecretId = (serverId: string) => `mcp:${serverId}`
const mcpAccountId = (serverId: string) => `mcp-oauth:${serverId}`

/** Built-in slash commands; the composer shows their descriptions from `chat.slash.*` in the interface language. */
const BUILTIN_COMMANDS = [
  { name: 'compact', description: 'Summarize older messages to free up context', source: 'builtin' as const },
  { name: 'clear', description: 'Start a new chat', source: 'builtin' as const },
  { name: 'model', description: 'Open the model switcher', source: 'builtin' as const },
  { name: 'mode', description: 'Cycle the permission mode', source: 'builtin' as const },
  { name: 'undo', description: 'Put back the files the last turn changed', source: 'builtin' as const },
]

interface Running {
  agent: Agent
  permissions: Permissions
}

/** A chat on a plan's model: the plan's program runs it, and Nino's agent beside it holds the tools, rules and background it borrows. */
interface External {
  chat: AcpChat
  host: Running
  /** Takes back the tools it was lent. */
  close: () => void
}

/** What runs a chat: Nino's own agent, or a plan's program. */
type Talk = Agent | AcpChat

export interface BackgroundNotice {
  sessionId: string
  /** Which `app.notify` switch decides whether it's shown. */
  kind: keyof Settings['app']['notify']
  title: string
  body: string
}

const DAY_MS = 86_400_000
/** Background jobs one chat may have at a time, and how many may run at once in a plan's program: each has the program open for itself. */
const MAX_WORKS = 8
const MAX_PROGRAM_WORKS = 2
/** How long a job's check may take. */
const CHECK_SEC = 1200
/** A job cut off longer ago than this isn't picked up again by itself. */
const PICK_UP_MS = 7 * DAY_MS
/** A job in the background of another chat (`fromMain`: from before they belonged to it). */
const isWork = (meta: SessionMeta): boolean => !!meta.work || !!meta.fromMain

const BOT_IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }
const MAX_AVATAR_BYTES = 1_000_000

/**
 * Owns all engine state for the app. Every open chat has its own agent, so chats keep
 * working while you view another one. One chat is "active" (shown in the window).
 */
export class AppController {
  private settings: Settings
  private readonly secrets: SecretStore
  /** "Continue with ChatGPT": the user's ChatGPT plan pays for the `chatgpt` provider. */
  private readonly chatgpt: ChatGptAuth
  /** Provider accounts resting after a rate limit, quota or key error; kept across registry rebuilds. */
  private readonly cooldowns = new AccountCooldowns()
  /** The Media tab's gallery and jobs. */
  readonly media: MediaStudio
  /** The Gemini and ElevenLabs accounts, for media. */
  readonly mediaAccounts: MediaAccounts
  private readonly mcpOAuth: McpOAuth
  private registry!: ProviderRegistry
  private readonly usage: UsageTracker
  private readonly store: SessionStore
  private readonly memory: MemoryStore
  private readonly mcp: McpManager
  private mcpTimer: NodeJS.Timeout | null = null
  private readonly scheduler: Scheduler
  /** The Automations inbox, mail accounts, notes and new-mail triggers. */
  private readonly automations: Automations
  /** How each chat's last turn ended, for automation runs. */
  private lastTurnEnd = new Map<string, string>()
  private readonly imessage: IMessageGateway
  private readonly whatsapp: WhatsAppGateway
  private catchUpTimer: NodeJS.Timeout | null = null
  private voiceDownload: { ac: AbortController; progress: VoiceDownload } | null = null
  /** Local models (llama.cpp): runtime, downloads and the running llama-server. */
  readonly local: LocalModels
  private ext: LoadedExtensions = { tools: [], commands: [], skills: [], errors: [] }
  /** Plugins from the catalog that are installed (`<dataDir>/plugins.json`). */
  private plugins: InstalledPlugin[]
  /** Catalog plugins whose app was found at launch: id → the path that matched. */
  private detected: Record<string, string>
  /** The plugin being installed or removed. */
  private pluginBusy: string | null = null
  private installedSkills: InstalledSkill[] = []
  private skillBusy: string | null = null
  private readonly terminals: Terminals
  private tools: Tool[] = builtinTools()
  private workspace: string | null = null
  private agents = new Map<string, Running>()
  private activeId: string | null = null
  /** Chats deleted while their agent was still winding down; never save them again. */
  private removed = new Set<string>()
  private mode: PermissionMode
  /** Chats an automation is running right now: nobody is watching, so their questions are answered at once. */
  private unattended = new Set<string>()
  private pending = new Map<string, { sessionId: string; resolve: (a: PermissionAnswer) => void }>()
  /** Open ask_user questions, keyed like approvals. */
  private questions = new Map<string, { sessionId: string; request: QuestionRequest; resolve: (text: string) => void }>()
  /** Every saved chat's metadata, read from disk once and then kept current, so state pushes don't re-read every file. */
  private index: Map<string, SessionMeta> | null = null
  /** Bot image avatars read so far: path → data URL ('' when unreadable). */
  private avatarCache = new Map<string, string>()
  /** Bots that finished replying while another chat was on screen. */
  private unreadBots = new Set<string>()
  /** Open lobby transcripts by session id; they keep talking while another chat is on screen. */
  private lobbies = new Map<string, LobbyChat>()
  /** Open chats that another program runs, by session id. */
  private externals = new Map<string, External>()
  /** What models cost, kept current between versions (Settings › Usage). */
  private readonly prices: PriceUpdates
  private priceTimer: NodeJS.Timeout | null = null
  /** The plans whose programs can run a chat (acp/plan.ts), by program id. */
  private readonly plans: Map<string, AcpPlan>
  /** Lends those programs the app's own tools. */
  private readonly lender: ToolLender
  /** A model picked while a turn ran, for when it ends: another program or Nino's agent has to take over then. */
  private nextModel = new Map<string, ModelRef>()
  /** The one main chat's id, once it's known. */
  private mainId: string | null = null
  private readonly mainArchive: ChatArchive
  /** The main chat said something while another chat was on screen. */
  private unreadMain = false
  /** Chats whose turn another chat started, and that chat; their end is reported there. */
  private readonly reportTo = new Map<string, string>()
  /** Chats whose last message couldn't go out because the computer was offline. */
  private readonly offline = new Set<string>()
  private offlineTimer: NodeJS.Timeout | null = null
  /** Lobbies whose bots said something while another chat was on screen. */
  private unreadLobbies = new Set<string>()
  /** For share info's `app.session`: when the app started and which chats got a message since. */
  private readonly startedAt = Date.now()
  private readonly chatsSentIn = new Set<string>()
  readonly paths: AppState['paths']
  /** Pages that run beside the chats while they are worked on. */
  readonly livePreviews = new LivePreviews({
    start: (from, command, signal) => this.startServer(from, command, signal),
    busy: (id) => this.atWork(id),
    onChange: () => this.pushState(),
    onReload: (chat) => chat === this.activeId && this.opts.reloadPreview?.(),
  })
  readonly previews = new Previews((data) => this.opts.shrink?.(data) ?? null)

  constructor(
    private readonly dataDir: string,
    private readonly version: string,
    private readonly send: (e: UiEvent) => void,
    private readonly notify: (n: BackgroundNotice) => void = () => {},
    private readonly opts: {
      telemetry?: TelemetrySink
      shareInfoOff?: boolean
      /** The app's copy of the WhatsApp bridge source. */
      whatsappBridge?: string
      /** The color themes, and what draws new ones; without them chats can't make any. */
      themes?: { store: ThemeStore; artist: ThemeHost['artist'] }
      /** Makes the small copies of a chat's pictures. */
      shrink?: Shrink
      /** Called when the language or the character changes, so main's menus, dialogs and the app's name follow. */
      onLanguage?: () => void
      /** Called after settings changed from inside a chat (the agent's settings tool), so main can apply desktop-level ones. */
      onSettingsChanged?: () => void
      /** Whether the computer is online. */
      online?: () => boolean
      /** Whether the user can see the chat: the window shows, or for the main chat the quick entry box does. */
      watching?: (sessionId: string) => boolean
      /** What the live preview on screen shows has changed. */
      reloadPreview?: () => void
    } = {},
  ) {
    this.paths = {
      data: dataDir,
      sessions: path.join(dataDir, 'sessions'),
      usage: path.join(dataDir, 'usage.jsonl'),
    }
    this.settings = this.loadSettings()
    this.mode = this.settings.permissions.mode
    this.secrets = new SecretStore(path.join(dataDir, 'secrets.json'))
    // HARNESS_CHATGPT_ISSUER points sign-in at a fake server, for end-to-end tests only.
    this.chatgpt = new ChatGptAuth({ dataDir, secrets: this.secrets, appName: EDITION.asciiName, issuer: process.env.HARNESS_CHATGPT_ISSUER || undefined })
    this.markExistingInstallOnboarded()
    this.usage = new UsageTracker(this.paths.usage)
    // Every model request (chat steps, subagents, titles, memory review, compaction) counts toward share info's per-model totals.
    this.usage.onRecord((r) =>
      this.modelUsage({ providerId: r.providerId, modelId: r.modelId }, { turns: 1, input: r.promptTokens, output: r.completionTokens, cached: r.cachedTokens, cost: r.cost }),
    )
    this.prices = new PriceUpdates({
      file: path.join(dataDir, 'prices.json'),
      onChange: () => {
        this.registry?.expireModels()
        this.pushStateSoon()
      },
    })
    this.store = new SessionStore(this.paths.sessions)
    this.lender = new ToolLender(version)
    this.mainArchive = new ChatArchive(path.join(dataDir, 'main-chat-earlier.jsonl'))
    this.plans = new Map(
      ACP_PROGRAMS.map((p) => [
        p.id,
        new AcpPlan(p, { file: path.join(dataDir, `plan-${p.id}.json`), cwd: this.mainDir(), find: () => findProgram(p.command), version, onChange: () => this.pushStateSoon() }),
      ]),
    )
    this.memory = new MemoryStore(path.join(dataDir, 'memory'), this.settings.memory.maxChars)
    this.terminals = new Terminals(send)
    this.plugins = readInstalled(dataDir)
    this.installedSkills = readInstalledSkills(dataDir)
    // Stat only: nothing is started to look for apps.
    this.detected = detectPlugins(PLUGIN_CATALOG)
    this.mcpOAuth = new McpOAuth({ get: (id) => this.secrets.get(mcpAccountId(id)), set: (id, v) => this.secrets.set(mcpAccountId(id), v) })
    this.mcp = new McpManager({
      clientVersion: version,
      oauth: this.mcpOAuth,
      secret: (id) => this.secrets.get(mcpSecretId(id)),
      // Servers connect in the background; batch their updates into one tool refresh.
      onChange: () => {
        this.logMcp()
        if (this.mcpTimer) return
        this.mcpTimer = setTimeout(() => {
          this.mcpTimer = null
          this.applyTools()
          this.pushState()
          this.send({ type: 'media_options' })
        }, 50)
      },
    })
    this.mediaAccounts = new MediaAccounts({
      dir: path.join(dataDir, 'media'),
      antigravity: () => (this.isReady('antigravity') ? findProgram(acpProgram('antigravity')!.command) : null),
      knowsAntigravity: () => !!this.plans.get('antigravity')?.view().models.length,
      mcp: this.mcp,
      oauth: this.mcpOAuth,
      hasElevenLabs: () => this.settings.mcp.servers.some((s) => s.id === ELEVENLABS_SERVER.id),
      addElevenLabs: async () => {
        const { servers } = this.settings.mcp
        if (!servers.some((s) => s.id === ELEVENLABS_SERVER.id)) this.setSettings({ ...this.settings, mcp: { ...this.settings.mcp, servers: [...servers, ELEVENLABS_SERVER] } })
        await this.mcp.sync(this.settings.mcp.servers)
        this.pushState()
      },
      brain: () => this.mediaBrain(),
      usesOpenRouter: () => this.isReady('openrouter'),
      changed: () => this.send({ type: 'media_options' }),
    })
    this.media = new MediaStudio(path.join(dataDir, 'media'), {
      settings: () => this.settings,
      key: (id) => this.secrets.get(id),
      cooldowns: this.cooldowns,
      accounts: this.mediaAccounts,
      record: (r) => this.usage.record(r),
      changed: (jobs, items) => this.send({ type: 'media', jobs, ...(items && { items }) }),
    })
    this.scheduler = new Scheduler(
      path.join(dataDir, 'schedules.json'),
      () => this.settings.schedules,
      (s, why, extra) => (s.kind === 'reminder' ? this.remind(s, why) : this.runScheduled(s, why, extra)),
      () => this.pushState(),
      () => this.settings.schedulesPaused,
      (id, why) => void this.endAutomation(id, why).catch((e) => log.warn('automations', `Could not end an automation: ${(e as Error).message}`)),
    )
    this.automations = new Automations({
      dataDir,
      settings: () => this.settings,
      secret: (id) => this.secrets.get(id),
      trigger: (id, why, extra) => this.scheduler.trigger(id, why, extra),
      onChange: () => this.pushStateSoon(),
    })
    this.imessage = new IMessageGateway({
      stateFile: path.join(dataDir, 'gateways.json'),
      config: () => this.gatewayConfig('imessage'),
      name: appName,
      run: (sender, text) => this.runGatewayMessage('imessage', sender, text),
      onChange: () => this.pushState(),
    })
    this.whatsapp = new WhatsAppGateway({
      dataDir,
      bridgeSource: opts.whatsappBridge ?? path.join(dataDir, 'whatsapp-bridge-source'),
      config: () => this.gatewayConfig('whatsapp'),
      name: appName,
      run: (text) => this.runGatewayMessage('whatsapp', 'self', text),
      onChange: () => this.pushStateSoon(),
    })

    this.local = new LocalModels({
      dataDir,
      send,
      providers: () => this.settings.providers,
      setProviders: (providers, rebuild) => {
        this.settings = { ...this.settings, providers }
        this.saveSettings()
        if (rebuild) this.buildRegistry()
        this.pushState()
      },
      retries: () => this.settings.agent.requestRetries,
      options: () => this.settings.localModels,
    })
    // A llama-server must not outlive the app, even when quitting skips dispose().
    process.once('exit', () => this.local.server.killNow())
    this.buildRegistry()
  }

  /** Share-info counter (a no-op unless main passed a client and the user allows it). */
  private count(name: string, props?: Record<string, string | number | boolean>) {
    try {
      this.opts.telemetry?.count(name, props)
    } catch {
      /* never let share info break a feature */
    }
  }

  /** Share-info model totals, with custom providers and endpoints sent as 'custom'. */
  private modelUsage(ref: ModelRef, delta: Parameters<TelemetrySink['modelUsage']>[2]) {
    try {
      if (!this.opts.telemetry) return
      const { provider, model } = telemetryModel(ref, this.settings.providers)
      this.opts.telemetry.modelUsage(provider, model, delta)
    } catch {
      /* never let share info break a feature */
    }
  }

  /** A tool's kind for share info: MCP and extension tool names can carry the user's own names. */
  private toolKind(name: string): string {
    const tool = this.tools.find((t) => t.name === name)
    return tool?.source === 'mcp' ? 'mcp' : tool?.source && tool.source !== 'builtin' ? 'extension' : (tool?.kind ?? 'other')
  }

  /** Share info's `app.snapshot`: system buckets and the shape of the settings, never names, paths or contents. */
  telemetrySnapshot(system: SystemInfo, packaged: boolean) {
    return appSnapshot(this.settings, system, {
      connectedProviders: this.settings.providers.filter((p) => p.enabled && this.isReady(p.id)).length,
      plugins: this.plugins.length,
      skills: this.ext.skills.length,
      localModels: (() => {
        try {
          return installedModels(this.dataDir).length
        } catch {
          return 0
        }
      })(),
      voice: this.voiceState().engine != null,
      packaged,
    })
  }

  /** Share info's `app.session`: minutes the app has been open and how many chats got a message. */
  telemetrySession() {
    return appSession(this.startedAt, Date.now(), this.chatsSentIn.size)
  }

  /**
   * First-run setup is for new installs. A settings file from before it existed (no
   * `app.onboarded`) that shows the app was used (a saved key, chats, folders, a custom provider
   * or a layout choice) counts as onboarded, so existing users never see it.
   */
  /** Xarı's profile, while this one is new and has no chats to mix it with. */
  private xariProfile() {
    if (this.settings.app.onboarded || hasOwnChats(this.dataDir)) return null
    return findXariProfile()
  }

  importXari(): ImportReport {
    const from = this.xariProfile()
    if (!from) throw new AppError('main.error.noXari')
    const report = importXariProfile(from.dir, this.dataDir, {
      from: detectSecretBackend(from.dir, { service: XARI_KEYCHAIN_SERVICE }),
      to: { kind: 'keychain', get: (id) => this.secrets.get(id), set: (id, v) => this.secrets.set(id, v), delete: (id) => this.secrets.set(id, null) },
    })
    log.info('app', 'Brought in a Xarı profile', { chats: report.chats, keys: report.keys, missingKeys: report.missingKeys.length })
    return report
  }

  private markExistingInstallOnboarded() {
    if (this.settings.app.onboarded) return
    let raw: { app?: Record<string, unknown> } | null = null
    try {
      raw = JSON.parse(fs.readFileSync(settingsPath(this.dataDir), 'utf8'))
    } catch {
      return
    }
    if (!raw || typeof raw !== 'object' || (raw.app && 'onboarded' in raw.app)) return
    const s = this.settings
    const used =
      s.app.layoutChosen ||
      s.app.openWorkspaces.length > 0 ||
      s.app.recentWorkspaces.length > 0 ||
      s.providers.some((p) => !BUILTIN_PROVIDERS.some((b) => b.id === p.id) || this.hasKey(p)) ||
      (fs.existsSync(this.paths.sessions) && fs.readdirSync(this.paths.sessions).some((f) => f.endsWith('.json')))
    // Saved either way, so the check runs once: a new user who quits halfway through setup still sees it next time.
    this.settings = { ...s, app: { ...s.app, onboarded: used } }
    this.saveSettings()
  }

  /** Who answers you; the other one does the jobs. */
  private get face() {
    return this.settings.appearance.character
  }

  /** The agent for the chat shown in the window. */
  private get agent(): Agent | null {
    return (this.activeId && this.agents.get(this.activeId)?.agent) || null
  }

  /** The lobby shown in the window, if the chat on screen is one. */
  private get lobby(): LobbyChat | null {
    return (this.activeId && this.lobbies.get(this.activeId)) || null
  }

  /** The chat another program runs (acp/chat.ts), if the one on screen is one. */
  private get external(): AcpChat | null {
    return (this.activeId && this.externals.get(this.activeId)?.chat) || null
  }

  /** The chat on screen, whoever runs it. */
  private get shown(): Session | undefined {
    return (this.agent ?? this.lobby ?? this.external)?.session
  }

  // ---------- settings ----------

  private loadSettings(): Settings {
    return loadSettingsFile(this.dataDir)
  }

  private saveSettings() {
    saveSettingsFile(this.dataDir, this.settings)
  }

  getSettings(): Settings {
    return this.settings
  }

  /** What runs a chat, if it's open. */
  private talkOf(id: string | null): Talk | undefined {
    return id ? (this.agents.get(id)?.agent ?? this.externals.get(id)?.chat) : undefined
  }

  private talks(): Talk[] {
    return [...[...this.agents.values()].map((r) => r.agent), ...[...this.externals.values()].map((x) => x.chat)]
  }

  /** A chat's agent and rules; for a chat a program runs, the ones beside it. */
  private runningOf(id: string | null): Running | undefined {
    return id ? (this.agents.get(id) ?? this.externals.get(id)?.host) : undefined
  }

  private hosts(): Running[] {
    return [...this.agents.values(), ...[...this.externals.values()].map((x) => x.host)]
  }

  /** Settings as the window last saw them, saved. Projects and folders are kept by main, so an older copy can't undo a change to them. */
  async setSettingsFromWindow(next: unknown): Promise<AppState> {
    const { openWorkspaces, lastWorkspace, projectsMade } = this.settings.app
    const s = next as Settings
    // So are automations: chats make them, and they end by themselves.
    const { projects, schedules, schedulesPaused } = this.settings
    return this.setSettings({ ...s, projects, schedules, schedulesPaused, app: { ...s?.app, openWorkspaces, lastWorkspace, projectsMade } })
  }

  /** `prune: false` skips deleting old chats when the retention setting changed (import, reset). */
  async setSettings(next: unknown, opts: { prune?: boolean } = {}): Promise<AppState> {
    const prev = this.settings
    this.settings = parseSettings(next)
    this.saveSettings()
    this.memory.maxChars = this.settings.memory.maxChars
    if (JSON.stringify(prev.providers) !== JSON.stringify(this.settings.providers) || prev.agent.requestRetries !== this.settings.agent.requestRetries) {
      this.buildRegistry()
    }
    if (prev.tools.loadProjectExtensions !== this.settings.tools.loadProjectExtensions || prev.tools.loadUserExtensions !== this.settings.tools.loadUserExtensions) {
      await this.reloadExtensions()
    }
    if (JSON.stringify(prev.mcp) !== JSON.stringify(this.settings.mcp)) void this.mcp.sync(this.settings.mcp.servers)
    if (JSON.stringify([prev.media, prev.providers]) !== JSON.stringify([this.settings.media, this.settings.providers])) this.send({ type: 'media_options' })
    if (prev.schedulesPaused !== this.settings.schedulesPaused || JSON.stringify(prev.schedules) !== JSON.stringify(this.settings.schedules)) this.scheduler.arm()
    if (prev.schedulesPaused && !this.settings.schedulesPaused) this.scheduler.resume()
    const bots = prev.botOptions.enabled !== this.settings.botOptions.enabled
    if (bots || JSON.stringify(prev.gateways.imessage) !== JSON.stringify(this.settings.gateways.imessage)) this.imessage.sync()
    if (bots || JSON.stringify(prev.gateways.whatsapp) !== JSON.stringify(this.settings.gateways.whatsapp)) this.whatsapp.sync()
    if (prev.extras.localModels && !this.settings.extras.localModels) void this.local.server.stop()
    if (opts.prune !== false && prev.sessions.retentionDays !== this.settings.sessions.retentionDays) this.pruneSessions()
    if (JSON.stringify(prev.bots) !== JSON.stringify(this.settings.bots)) this.cleanBotImages()
    this.lobbiesChanged(prev)
    if (prev.appearance.language !== this.settings.appearance.language || prev.appearance.character !== this.settings.appearance.character) this.opts.onLanguage?.()
    for (const r of this.hosts()) {
      r.agent.updateSettings(this.settings)
      // A bot chat follows its bot's mode when that changes (the bot turned off or on, its mode edited).
      const id = r.agent.session.meta.botId
      const before = activeBot(prev, id)?.mode
      const after = activeBot(this.settings, id)?.mode
      // Gateway chats follow the gateway's mode instead.
      const gateway = r.agent.session.meta.gateway
      if (gateway) {
        const kind = gatewayKind(gateway)
        if (prev.gateways[kind].mode !== this.settings.gateways[kind].mode) r.permissions.setMode(this.settings.gateways[kind].mode)
      } else if (id && before !== after) r.permissions.setMode(after ?? this.mode)
    }
    return this.state()
  }

  /** The slice of settings an agent may read: see `readLiveSettings`. */
  getLiveSettings(): ReturnType<typeof readLiveSettings> {
    return readLiveSettings(this.settings)
  }

  /** Applies a live-settings patch like the Settings page would: validated, saved, agents updated, window told. Throws, changing nothing, on a bad patch. */
  async updateLiveSettings(patch: unknown): Promise<ReturnType<typeof readLiveSettings>> {
    const next = patchLiveSettings(this.settings, patch)
    await this.setSettings(next)
    this.pushState()
    this.opts.onSettingsChanged?.()
    return this.getLiveSettings()
  }

  /** Defaults for everything; keys, chats, this machine's folders and plugin MCP servers stay. */
  async resetSettings(): Promise<AppState> {
    return this.setSettings(resetSettings(this.settings), { prune: false })
  }

  /** Settings for a file: no keys (they never live in settings), folders or secret-looking MCP values. */
  exportSettings(): Record<string, unknown> {
    return exportSettings(this.settings)
  }

  /** Applies an imported file only if every field is valid; otherwise throws with the problems listed. */
  async importSettings(raw: unknown): Promise<AppState> {
    const r = importSettings(raw, this.settings)
    if (!r.ok) throw new AppError('main.error.invalidSettings', { detail: r.errors.join(' · ') })
    return this.setSettings(r.settings, { prune: false })
  }

  // ---------- retention ----------

  /** Deletes chats older than `sessions.retentionDays`, except open, running or waiting ones. */
  pruneSessions(now = Date.now()): number {
    const days = this.settings.sessions.retentionDays
    if (!days) return 0
    const gone = this.store.prune(now - days * DAY_MS, (id) => !!this.talkOf(id) || this.lobbies.has(id) || this.awaiting(id) || !!this.index?.get(id)?.main)
    for (const id of gone) this.index?.delete(id)
    if (gone.length) this.pushState()
    return gone.length
  }

  // ---------- browser logins ----------

  private get browserProfileDir(): string {
    return path.join(this.dataDir, 'browser-profile')
  }

  /** Closes every chat's browser and deletes the kept profile (cookies, saved site logins). */
  clearBrowserLogins(): AppState {
    for (const r of this.hosts()) r.agent.closeBrowserNow()
    closeBrowsers()
    fs.rmSync(this.browserProfileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    return this.state()
  }

  // ---------- providers / keys ----------

  private buildRegistry() {
    const snapshot = this.registry?.cacheSnapshot()
    this.registry = new ProviderRegistry(this.settings.providers, (id) => this.secrets.get(id), {
      retries: this.settings.agent.requestRetries,
      fillContext: true,
      cooldowns: this.cooldowns,
      tokenFor: (id) => (id === CHATGPT_PROVIDER_ID && this.chatgpt.status().signedIn ? () => this.chatgpt.accessToken() : undefined),
    })
    if (snapshot) this.registry.restoreCache(snapshot)
    this.local?.register(this.registry)
    for (const r of this.hosts()) r.agent.setRegistry(this.registry)
    for (const l of this.lobbies?.values() ?? []) l.setRegistry(this.registry)
  }

  setKey(providerId: string, key: string | null): AppState {
    this.secrets.set(providerId, key)
    this.cooldowns.clear(providerId, DEFAULT_ACCOUNT_ID)
    this.buildRegistry()
    return this.state()
  }

  /** Any enabled account of the provider has a key. */
  private hasKey(config: Settings['providers'][number]): boolean {
    if (config.auth === 'chatgpt') {
      const s = this.chatgpt.status()
      return s.signedIn && s.planEnabled
    }
    return hasAccountKey(config, (id) => this.secrets.has(id))
  }

  // ---------- ChatGPT plan sign-in ----------

  /** Opens the browser for "Continue with ChatGPT"; resolves when the sign-in finishes. `consent`: ask again for plan use. */
  async signInChatGpt(openUrl: (url: string) => void | Promise<void>, consent = false): Promise<AppState> {
    const done = this.chatgpt.signIn(openUrl, { consent })
    this.pushState() // shows "Waiting for the browser…"
    try {
      await done
    } catch (e) {
      if (e instanceof ChatGptAuthError && e.kind === 'cancelled') return this.state()
      this.pushState()
      if (e instanceof ChatGptAuthError && e.kind === 'denied') throw new AppError('main.error.chatgptDenied')
      throw new AppError('main.error.chatgptSignIn', { detail: (e as Error).message })
    }
    this.buildRegistry()
    return this.state()
  }

  cancelChatGptSignIn(): AppState {
    this.chatgpt.cancel()
    return this.state()
  }

  /** Signs out and revokes the session; `revoked: false` when only the local copy could be cleared. */
  async signOutChatGpt(): Promise<{ state: AppState; revoked: boolean }> {
    const { revoked } = await this.chatgpt.signOut()
    this.buildRegistry()
    return { state: this.state(), revoked }
  }

  dismissChatGptWelcome(): AppState {
    this.chatgpt.dismissWelcome()
    return this.state()
  }

  /** The Synapse key's plan and today's tokens, for Settings; null without a key or on an older server. */
  async synapseAccount(): Promise<SynapseAccount | null> {
    const config = this.settings.providers.find((p) => p.id === SYNAPSE_PROVIDER_ID)
    const key = this.activeKey(SYNAPSE_PROVIDER_ID)
    if (!config?.enabled || !key) return null
    try {
      return await fetchSynapseAccount(config.baseUrl, key, fetch, AbortSignal.timeout(10_000))
    } catch (e) {
      log.warn('synapse', `account: ${e instanceof Error ? e.message : String(e)}`)
      return null
    }
  }

  /** Key of the provider's active account, for one-off requests outside the registry (voice). */
  private activeKey(providerId: string): string | undefined {
    const config = this.settings.providers.find((p) => p.id === providerId)
    return config ? activeAccountKey(config, (id) => this.secrets.get(id), this.cooldowns) : undefined
  }

  private accountViews(config: Settings['providers'][number]): AccountView[] {
    const first = accountOrder(config)[0]?.id
    return providerAccounts(config).map((a) => {
      const cool = this.cooldowns.get(config.id, a.id)
      return { ...a, active: a.id === first, hasKey: this.secrets.has(accountKeyId(config.id, a.id)), cooling: cool ? { until: cool.until, reason: cool.reason } : null }
    })
  }

  /** Adds a named account with its own key. The first extra account turns the single key into the "Default" account. */
  async addAccount(providerId: string, label: string, key: string): Promise<AppState> {
    const config = this.settings.providers.find((p) => p.id === providerId)
    if (!config) throw new AppError('main.error.unknownProvider', { id: providerId })
    const name = String(label ?? '').trim()
    if (!name) throw new AppError('main.error.accountName')
    if (!String(key ?? '').trim()) throw new AppError('main.error.accountKey')
    const accounts = providerAccounts(config)
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'account'
    let id = base === DEFAULT_ACCOUNT_ID ? `${base}-2` : base
    for (let n = 2; accounts.some((a) => a.id === id); n++) id = `${base}-${n}`
    // Key first: if the keychain refuses, settings stay as they were.
    this.secrets.set(accountKeyId(providerId, id), key)
    this.cooldowns.clear(providerId, id)
    return this.setSettings({ ...this.settings, providers: this.settings.providers.map((p) => (p.id === providerId ? { ...p, accounts: [...accounts, { id, label: name, enabled: true }] } : p)) })
  }

  /** Replaces (or with null, removes) one account's key. */
  setAccountKey(providerId: string, accountId: string, key: string | null): AppState {
    this.secrets.set(accountKeyId(providerId, accountId), key)
    this.cooldowns.clear(providerId, accountId)
    this.buildRegistry()
    return this.state()
  }

  /** Removes an account and its stored key. The last account can't be removed; remove its key instead. */
  async removeAccount(providerId: string, accountId: string): Promise<AppState> {
    const config = this.settings.providers.find((p) => p.id === providerId)
    const accounts = config ? providerAccounts(config) : []
    if (!config || !accounts.some((a) => a.id === accountId)) throw new AppError('main.error.accountGone')
    if (accounts.length < 2) throw new AppError('main.error.lastAccount')
    this.secrets.set(accountKeyId(providerId, accountId), null)
    this.cooldowns.clear(providerId, accountId)
    const rest = accounts.filter((a) => a.id !== accountId)
    return this.setSettings({
      ...this.settings,
      providers: this.settings.providers.map((p) => (p.id === providerId ? { ...p, accounts: rest, activeAccount: p.activeAccount === accountId ? undefined : p.activeAccount } : p)),
    })
  }

  async listModels(providerId: string, refresh = false) {
    return this.registry.models(providerId, { refresh })
  }

  private isReady(providerId: string): boolean {
    const program = acpProgram(providerId)
    if (program) return !!this.plans.get(providerId)?.connected && !!findProgram(program.command)
    const config = this.settings.providers.find((p) => p.id === providerId)
    return providerReady(config, !!config && this.hasKey(config))
  }

  async testProvider(providerId: string): Promise<ProviderTestResult> {
    const config = this.settings.providers.find((p) => p.id === providerId)
    if (!config?.enabled) return { ok: false, message: tm('main.test.off') }
    if (config.requiresKey && !this.hasKey(config)) return { ok: false, message: tm('main.test.noKey') }
    try {
      const models = await this.registry.models(providerId, { refresh: true })
      // Anthropic and OpenAI refuse to list models without a valid key, so the list proves it
      // and the test costs nothing.
      if (config.api === 'anthropic' || /^https:\/\/api\.openai\.com\//.test(config.baseUrl)) {
        return { ok: true, message: tm('main.test.keyAccepted', { count: models.length }), models: models.length }
      }
      // OpenRouter tells about a key for nothing.
      if (/^https:\/\/openrouter\.ai\//.test(config.baseUrl)) {
        const r = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${this.activeKey(providerId) ?? ''}` }, signal: AbortSignal.timeout(20_000) })
        return r.ok ? { ok: true, message: tm('main.test.keyAccepted', { count: models.length }), models: models.length } : { ok: false, message: `OpenRouter: ${r.status} ${r.statusText}`.trim() }
      }
      // Elsewhere the model list is often public; a tiny completion proves the key works, on a free model when there is one.
      const model = models.find((m) => m.free)?.id ??
        (this.settings.models.default.providerId === providerId ? this.settings.models.default.modelId : models[0]?.id)
      if (!model) return { ok: true, message: tm('main.test.noModels'), models: 0 }
      const provider = this.registry.get(providerId)
      try {
        for await (const _ of provider.chat({ model, maxTokens: 5, messages: [{ role: 'user', content: 'Say OK' }] })) {
          /* drain */
        }
      } catch (e) {
        // A 404 for the model comes after the key was checked, so the key works; the model just isn't served.
        if (!(e instanceof ProviderError && e.status === 404)) throw e
        return { ok: true, message: tm('main.test.notServed', { count: models.length, model }), models: models.length }
      }
      return { ok: true, message: tm('main.test.ok', { count: models.length, model }), models: models.length }
    } catch (e) {
      return { ok: false, message: (e as Error).message }
    }
  }

  /**
   * Tries an endpoint that isn't saved yet: lists its models and, when a model is given, sends a
   * 5-token request. With api 'auto' the protocol the URL suggests is tried first, then the other.
   */
  async probeEndpoint(input: EndpointProbeInput): Promise<EndpointProbe> {
    if (!/^https?:\/\/\S+$/.test(input?.baseUrl?.trim() ?? '')) return { ok: false, message: tm('main.probe.badUrl'), models: [] }
    const id = input.id?.trim() || 'probe'
    // A blank key falls back to the one already saved for this id (editing an endpoint).
    const key = input.key?.trim() || this.secrets.get(id)
    const order: ('openai' | 'anthropic')[] = input.api === 'auto' ? (guessProviderApi(input.baseUrl) === 'anthropic' ? ['anthropic', 'openai'] : ['openai', 'anthropic']) : [input.api]
    let last = ''
    for (const api of order) {
      const config = ProviderConfigSchema.parse({ id, name: input.name?.trim() || id, baseUrl: input.baseUrl.trim(), requiresKey: false, api })
      const registry = new ProviderRegistry([config], () => key, { retries: 0 })
      try {
        const models = (await registry.models(id, { refresh: true })).map((m) => m.id)
        if (input.model?.trim()) {
          for await (const _ of registry.get(id).chat({ model: input.model.trim(), maxTokens: 5, messages: [{ role: 'user', content: 'Say OK' }] })) {
            /* drain */
          }
          return { ok: true, api, models, message: tm('main.probe.okModel', { count: models.length, model: input.model.trim() }) }
        }
        return { ok: true, api, models, message: models.length ? tm('main.probe.ok', { count: models.length }) : tm('main.probe.noModels') }
      } catch (e) {
        last = (e as Error).message
      }
    }
    return { ok: false, message: last || tm('main.probe.noAnswer'), models: [] }
  }

  // ---------- voice ----------

  private voiceState(): VoiceState {
    const ref = this.settings.models.transcription
    const config = ref && this.settings.providers.find((p) => p.id === ref.providerId)
    const provider = !!(ref?.modelId.trim() && canTranscribe(config || undefined) && this.isReady(ref.providerId))
    const status = localWhisperStatus(this.dataDir)
    const model = pickWhisperModel(status, this.settings.voice.localModel)
    return {
      engine: this.settings.voice.enabled ? chooseVoiceEngine(this.settings.voice.engine, { local: !!(status.binary && model), provider }) : null,
      provider,
      local: { ...status, model },
      download: this.voiceDownload?.progress ?? null,
    }
  }

  /** Recording bytes from the composer's mic button → text. Local transcription takes a 16 kHz WAV the renderer made. */
  async transcribe(audio: Uint8Array, mediaType: string): Promise<string> {
    if (!(audio instanceof Uint8Array)) throw new AppError('main.error.noRecording')
    const voice = this.voiceState()
    if (!this.settings.voice.enabled) throw new AppError('main.error.voiceOff')
    this.count('feature.voice_input', { engine: voice.engine === 'local' ? 'local' : 'provider' })
    if (voice.engine === 'local') {
      if (!/^audio\/(x-)?wav\b/.test(mediaType)) throw new AppError('main.error.needsWav')
      return runWhisperCli({ bin: voice.local.binary!.path, model: whisperModelPath(this.dataDir, voice.local.model as WhisperModelId), wav: audio, language: this.settings.voice.language.trim(), signal: AbortSignal.timeout(300_000) })
    }
    const ref = this.settings.models.transcription
    const config = ref && this.settings.providers.find((p) => p.id === ref.providerId)
    if (!ref?.modelId.trim() || !config) throw new AppError('main.error.noSttModel')
    if (!canTranscribe(config)) throw new AppError('main.error.noSttEndpoint', { name: config.name })
    if (!this.isReady(ref.providerId)) throw new AppError('main.error.addKey', { name: config.name })
    const language = this.settings.voice.language.trim() || undefined
    return transcribe({ provider: config, apiKey: this.activeKey(ref.providerId), model: ref.modelId.trim(), audio, mediaType, language }, { signal: AbortSignal.timeout(120_000) })
  }

  // ---------- text to speech ----------

  /**
   * One chunk of a reply → MP3 through an OpenAI-style provider (the system voice plays in the
   * renderer). `playbackRate` is what the renderer should play it at: 1 when the service
   * already applied `voice.tts.rate`.
   */
  async synthesizeSpeech(text: string, botId?: string | null, preview?: { openai?: string | null; rate?: number | null; style?: string }): Promise<SpeechAudio> {
    if (typeof text !== 'string' || !text.trim()) throw new AppError('main.error.nothingToSay')
    // A bot's own voice, or (from the bot editor) the voice being tried before it's saved.
    const own = preview ?? (botId ? this.settings.bots.find((b) => b.id === botId)?.voice : undefined)
    const base = this.settings.voice.tts
    const tts = { ...base, voice: own?.openai || base.voice, rate: own?.rate ?? base.rate }
    const input = text.slice(0, 2000)
    if (tts.provider !== 'openai') throw new AppError('main.error.ttsOpenAI')
    const providerId = tts.openai.providerId
    const config = this.settings.providers.find((p) => p.id === providerId)
    if (!config || config.api !== 'openai') throw new AppError('main.error.ttsProvider')
    if (!this.isReady(providerId)) throw new AppError('main.error.addKey', { name: config.name })
    const audio = await openaiSpeech(
      { provider: config, apiKey: this.activeKey(providerId), model: tts.openai.model, voice: tts.voice, text: input, rate: tts.rate, instructions: own?.style },
      { signal: AbortSignal.timeout(60_000) },
    )
    return { audio, mediaType: 'audio/mpeg', playbackRate: speechModelTakesSpeed(tts.openai.model) ? 1 : tts.rate }
  }

  /** Fetches whisper.cpp (if this platform has a published build and none is installed) and the chosen model. */
  async downloadWhisper(): Promise<AppState> {
    if (this.voiceDownload) throw new AppError('main.error.speechDownloadRunning')
    const model = this.settings.voice.localModel
    const ac = new AbortController()
    const status = localWhisperStatus(this.dataDir)
    const needBinary = !status.binary && status.canDownloadBinary
    const needModel = !status.models.find((m) => m.id === model)?.installed
    if (!needBinary && !needModel) return this.state()
    const modelSize = WHISPER_MODELS.find((m) => m.id === model)?.size ?? 0
    const progress: VoiceDownload = needBinary ? { step: 'binary', model, received: 0, total: status.binarySize ?? 0 } : { step: 'model', model, received: 0, total: modelSize }
    this.voiceDownload = { ac, progress }
    let last = 0
    const onProgress = (received: number, total: number) => {
      progress.received = received
      progress.total = total
      const now = Date.now()
      if (now - last < 200 && received !== total) return
      last = now
      this.send({ type: 'voice_download', download: { ...progress } })
    }
    this.pushState()
    try {
      if (needBinary) await installWhisperBinary(this.dataDir, { signal: ac.signal, onProgress })
      if (needModel) {
        Object.assign(progress, { step: 'model', received: 0, total: modelSize })
        this.send({ type: 'voice_download', download: { ...progress } })
        await installWhisperModel(this.dataDir, model, { signal: ac.signal, onProgress })
      }
    } catch (e) {
      if (!ac.signal.aborted) throw e
    } finally {
      this.voiceDownload = null
      this.pushState()
    }
    return this.state()
  }

  cancelWhisperDownload(): AppState {
    this.voiceDownload?.ac.abort()
    return this.state()
  }

  removeWhisper(what: string): AppState {
    if (this.voiceDownload) throw new AppError('main.error.downloadBusy')
    if (what !== 'binary' && !WHISPER_MODELS.some((m) => m.id === what)) throw new AppError('main.error.unknownSpeechModel', { id: what })
    removeWhisper(this.dataDir, what as 'binary' | WhisperModelId)
    return this.state()
  }

  // ---------- extensions ----------

  async reloadExtensions(): Promise<AppState> {
    this.detected = detectPlugins(PLUGIN_CATALOG)
    this.ext = this.workspace ? await this.loadExtensionsFor(this.workspace) : { tools: [], commands: [], skills: [], errors: [] }
    for (const name of assembleTools(this.ext.tools).conflicts) {
      this.ext.errors.push({ file: name, error: `Tool "${name}" conflicts with a built-in tool and was skipped.` })
    }
    this.applyTools()
    return this.state()
  }

  /** A folder's extensions: yours, its project's and the turned-on plugins that apply there. */
  private loadExtensionsFor(cwd: string): Promise<LoadedExtensions> {
    return loadExtensions(cwd, {
      user: this.settings.tools.loadUserExtensions,
      project: this.settings.tools.loadProjectExtensions,
      // Blender and Docker belong to an app: gone with it, back when it's back.
      plugins: activePlugins(this.plugins.filter((p) => this.detected[p.id] || !PLUGIN_CATALOG.some((c) => c.id === p.id)), cwd, USER_EXT_DIR),
    })
  }

  /** A chat the user types in themselves, on this machine: not a bot, gateway, lobby, automation or subagent. */
  private isLocalPrimaryChat(meta: SessionMeta): boolean {
    return !meta.botId && !meta.gateway && !meta.lobbyId && !this.unattended.has(meta.id) && !this.automations.runs.bySession(meta.id)?.automationId
  }

  private settingsHost(id: string): SettingsToolHost {
    const chat = () => {
      const r = this.runningOf(id)
      return r && !this.removed.has(id) && this.isLocalPrimaryChat(r.agent.session.meta) ? r : undefined
    }
    return {
      allowed: () => !!chat(),
      writeBlocked: () => (chat()?.permissions.afk ? 'Nobody is watching this chat (AFK mode), so settings are not changed.' : null),
      read: () => this.getLiveSettings(),
      patch: (patch) => this.updateLiveSettings(patch),
    }
  }

  /** Puts a theme on, from a chat or the bar that shows while one is being made. */
  async useTheme(id: string): Promise<AppState> {
    const state = await this.setSettings({ ...this.settings, appearance: { ...this.settings.appearance, theme: id } })
    this.pushState()
    this.opts.onSettingsChanged?.()
    return state
  }

  /** Making themes, for a chat you write in yourself. */
  private themeTools(id: string): Tool[] {
    const { themes } = this.opts
    if (!themes) return []
    const session = () => {
      const s = this.talkOf(id)?.session
      return s && !this.removed.has(id) && this.isLocalPrimaryChat(s.meta) ? s : undefined
    }
    return themeTools({
      ...themes,
      allowed: () => !!session(),
      current: () => this.settings.appearance.theme,
      use: async (theme) => void (await this.useTheme(theme)),
      attached: () => session()?.messages.flatMap((m) => (m.role === 'user' ? (m.images ?? []) : [])).at(-1) ?? null,
    })
  }

  private automationHost(id: string): AutomationHost {
    const chat = () => {
      const s = this.talkOf(id)?.session
      return s && !this.removed.has(id) && this.isLocalPrimaryChat(s.meta) && !isWork(s.meta) ? s : undefined
    }
    return {
      allowed: () => !!chat(),
      // What another program's agent has read isn't all known here, so its calls are always shown first.
      asked: () => {
        const s = chat()
        return !!s && !this.externals.has(id) && userAsked(s.messages, !this.projectOf(s.meta))
      },
      list: () => this.settings.schedules,
      paused: () => this.settings.schedulesPaused,
      save: async (s) => void (await this.saveAutomation(s)),
      remove: async (sid) => void (await this.removeAutomation(sid)),
      run: (sid) => this.scheduler.runNow(sid),
      accounts: () => this.automations.accounts().map(({ id, name, address }) => ({ id, name, address })),
      folder: (project) => {
        const p = project ? this.projectOf(chat()!.meta) : undefined
        return p ? this.workDir(p) : this.looseDir()
      },
      quietUntil: (at) => quietUntil(this.settings.app.quietHours, at),
    }
  }

  private looseDir(): string {
    const dir = looseChatsDir(this.dataDir)
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  /** `base` plus the tools for the app's settings and automations when `session` is a chat that may have them. */
  private withSettingsTools(session: SessionMeta, base: Tool[], schedule = false): Tool[] {
    if (schedule || !this.isLocalPrimaryChat(session)) return base
    const own = [...settingsTools(this.settingsHost(session.id)), ...this.themeTools(session.id), previewTool({ show: (what, signal) => this.showPreview(session, what, signal) }), ...(isWork(session) ? (session.work ? jobTools(this.jobHost(session)) : []) : [...automationTools(this.automationHost(session.id)), ...(session.main ? homeTools(this.homeHost(session.id)) : workTools(this.workHost(session.id)))])]
    return [...base.filter((t) => !own.some((o) => o.name === t.name)), ...own]
  }

  /** Built-in tools, then this folder's extensions, then MCP tools; later duplicates are skipped. */
  private applyTools() {
    this.tools = assembleTools(this.ext.tools, this.mcp.tools()).tools
    for (const r of this.hosts()) {
      // Extensions belong to a folder; chats in other folders keep theirs but get current MCP tools.
      if (r.agent.session.meta.cwd.normalize('NFC') === this.workspace) {
        r.agent.updateSettings(this.settings, this.withSettingsTools(r.agent.session.meta, this.tools))
        r.agent.setSkills(this.ext.skills)
      } else r.agent.updateSettings(this.settings, this.withSettingsTools(r.agent.session.meta, [...r.agent.availableTools.filter((t) => t.source !== 'mcp'), ...this.mcp.tools()]))
    }
  }

  // ---------- plugins ----------

  private pluginInfo(): PluginInfo[] {
    return PLUGIN_CATALOG.map((p) => {
      const rec = this.plugins.find((r) => r.id === p.id)
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        version: p.version,
        pin: p.pin,
        sourceUrl: `https://github.com/${p.repo}`,
        treeUrl: pluginTreeUrl(p),
        includes: p.includes,
        detected: this.detected[p.id] ?? null,
        installPaths: { user: pluginDir(USER_EXT_DIR, p.id), project: this.workspace ? pluginDir(projectExtDir(this.workspace), p.id) : null },
        installed: rec
          ? {
              pin: rec.pin,
              scope: rec.scope,
              cwd: rec.cwd ?? null,
              installedAt: rec.installedAt,
              enabled: rec.enabled,
              dir: pluginDir(pluginRoot(rec.scope, { userDir: USER_EXT_DIR, cwd: rec.cwd }), p.id),
            }
          : null,
        busy: this.pluginBusy === p.id,
      }
    })
  }

  listPlugins(): PluginInfo[] {
    return this.pluginInfo()
  }

  /** Installs (or updates to the catalog's pin) a plugin, turns it on and loads it. */
  async installPlugin(id: string, scope: PluginScope): Promise<AppState> {
    const entry = PLUGIN_CATALOG.find((p) => p.id === id)
    if (!entry) throw new AppError('main.error.unknownPlugin', { id })
    if (scope !== 'user' && scope !== 'project') throw new AppError('main.error.unknownScope', { scope })
    if (this.pluginBusy) throw new AppError('main.error.pluginBusy')
    const cwd = scope === 'project' ? this.workspace : null
    const root = pluginRoot(scope, { userDir: USER_EXT_DIR, cwd })
    const previous = this.plugins.find((p) => p.id === id)
    this.pluginBusy = id
    this.pushState()
    try {
      const files = await installPlugin(entry, { root, linkBase: cwd ?? root, signal: AbortSignal.timeout(120_000) })
      // Moving to the other scope leaves no copy behind.
      if (previous && (previous.scope !== scope || previous.cwd !== (cwd ?? undefined))) this.deletePluginFiles(previous)
      const record: InstalledPlugin = { id, pin: entry.pin, scope, ...(cwd ? { cwd } : {}), installedAt: Date.now(), enabled: true, files }
      this.plugins = [...this.plugins.filter((p) => p.id !== id), record]
      writeInstalled(this.dataDir, this.plugins)
      // Catalog ids only (checked above), never a path.
      this.count('feature.plugin_installed', { id })
    } finally {
      this.pluginBusy = null
    }
    return this.pluginsChanged(id)
  }

  /** Deletes a plugin's folder and its MCP servers. */
  async removePlugin(id: string): Promise<AppState> {
    const rec = this.plugins.find((p) => p.id === id)
    if (!rec) return this.state()
    this.deletePluginFiles(rec)
    this.plugins = this.plugins.filter((p) => p.id !== id)
    writeInstalled(this.dataDir, this.plugins)
    return this.pluginsChanged(id)
  }

  async setPluginEnabled(id: string, on: boolean): Promise<AppState> {
    const rec = this.plugins.find((p) => p.id === id)
    if (!rec) throw new AppError('main.error.pluginNotInstalled')
    this.plugins = this.plugins.map((p) => (p.id === id ? { ...p, enabled: !!on } : p))
    writeInstalled(this.dataDir, this.plugins)
    return this.pluginsChanged(id)
  }

  private deletePluginFiles(rec: InstalledPlugin) {
    try {
      const root = pluginRoot(rec.scope, { userDir: USER_EXT_DIR, cwd: rec.cwd })
      uninstallPlugin(root, rec.id, rec.scope === 'project' && rec.cwd ? rec.cwd : root)
    } catch {
      // The project folder is gone; nothing left to delete.
    }
  }

  /** Puts the plugin's MCP servers in settings while it's installed and on, then reloads tools and servers. */
  private async pluginsChanged(id: string): Promise<AppState> {
    const rec = this.plugins.find((p) => p.id === id)
    const dir = rec && pluginDir(pluginRoot(rec.scope, { userDir: USER_EXT_DIR, cwd: rec.cwd }), id)
    const servers = mergePluginServers(this.settings.mcp.servers, id, rec?.enabled && dir ? pluginMcpServers(dir, id) : [])
    if (JSON.stringify(servers) !== JSON.stringify(this.settings.mcp.servers)) {
      this.settings = { ...this.settings, mcp: { ...this.settings.mcp, servers } }
      this.saveSettings()
      for (const r of this.hosts()) r.agent.updateSettings(this.settings)
    }
    void this.mcp.sync(this.settings.mcp.servers)
    await this.reloadExtensions()
    this.pushState()
    return this.state()
  }

  // ---------- MCP ----------

  /** Starts the configured MCP servers in the background. */
  startMcp() {
    void this.mcp.sync(this.settings.mcp.servers)
  }

  async restartMcp(id: string): Promise<AppState> {
    await this.mcp.restart(id)
    return this.state()
  }

  /** Signs in to a server with the user's account there. */
  async signInMcp(id: string, openUrl: (url: string) => void | Promise<void>): Promise<AppState> {
    const s = this.settings.mcp.servers.find((x) => x.id === id)
    if (s?.transport !== 'http') return this.state()
    await this.mcpOAuth.signIn(id, s.url, { openUrl })
    await this.mcp.sync(this.settings.mcp.servers)
    return this.state()
  }

  cancelMcpSignIn(id: string): void {
    this.mcpOAuth.cancel(id)
  }

  async signOutMcp(id: string): Promise<AppState> {
    this.mcpOAuth.signOut(id)
    await this.mcp.sync(this.settings.mcp.servers)
    return this.state()
  }

  async setMcpToken(id: string, token: string | null): Promise<AppState> {
    this.secrets.set(mcpSecretId(id), token?.trim() || null)
    await this.mcp.sync(this.settings.mcp.servers)
    return this.state()
  }

  /** Stops running chats (so partial replies are saved) and MCP servers. */
  private closing = false

  async dispose() {
    this.closing = true
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer)
    this.media.dispose()
    this.scheduler.dispose()
    this.automations.dispose()
    this.imessage.dispose()
    this.whatsapp.dispose()
    this.voiceDownload?.ac.abort()
    this.cancelPending()
    for (const c of this.checking.values()) c.stop.abort(new Error('The app closes.'))
    this.terminals.dispose()
    this.livePreviews.dispose()
    if (this.offlineTimer) clearInterval(this.offlineTimer)
    if (this.priceTimer) clearInterval(this.priceTimer)
    for (const t of this.talks()) t.stop()
    for (const l of this.lobbies.values()) l.stop()
    for (const x of this.externals.values()) x.chat.dispose()
    for (const p of this.plans.values()) p.dispose()
    this.lender.dispose()
    const deadline = Date.now() + 1500
    while ([...this.agents.values()].some((r) => r.agent.running) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
    for (const r of this.hosts()) r.agent.dispose()
    closeBrowsers()
    await Promise.all([this.mcp.close(), this.local.dispose()])
  }

  // ---------- schedules ----------

  /** Arms the schedule timer; after MCP servers had a moment to connect, catches up runs missed while closed. */
  startSchedules() {
    this.scheduler.arm()
    this.automations.start()
    this.catchUpTimer = setTimeout(() => {
      this.catchUpTimer = null
      this.scheduler.catchUp()
      void this.pickUp()
    }, 5000)
  }

  /** Turns the morning brief on (it's made the first time) or off. It's an automation like any other, and uses the model you chose. */
  async setBrief(on: boolean, time?: string): Promise<AppState> {
    const list = this.settings.schedules
    const has = list.some((s) => s.brief)
    // Answered either way, so the main chat stops offering it.
    this.settings = { ...this.settings, app: { ...this.settings.app, offerBrief: false } }
    this.saveSettings()
    if (!has && !on) return this.state()
    const at = /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '') ? time! : undefined
    const cwd = looseChatsDir(this.dataDir)
    if (!has) fs.mkdirSync(cwd, { recursive: true })
    const schedules = has
      ? list.map((s) => (s.brief ? { ...s, enabled: on, when: { ...s.when, ...(at && { kind: 'daily' as const, time: at }) } } : s))
      : [...list, ScheduleSchema.parse({ id: `brief-${Date.now().toString(36)}`, brief: true, name: tm('main.brief.name'), prompt: tm('main.brief.prompt'), cwd, when: { time: at ?? '08:00' } })]
    return this.setSettings({ ...this.settings, schedules })
  }

  /** Saves an automation: a new one, or one that is there already. */
  async saveAutomation(next: unknown): Promise<AppState> {
    const s = ScheduleSchema.parse(next)
    if (s.kind !== 'reminder' && !s.cwd.trim()) s.cwd = this.looseDir()
    const { schedules } = this.settings
    const state = await this.setSettings({ ...this.settings, schedules: schedules.some((x) => x.id === s.id) ? schedules.map((x) => (x.id === s.id ? s : x)) : [...schedules, s] })
    this.pushState()
    return state
  }

  async removeAutomation(id: string): Promise<AppState> {
    const state = await this.setSettings({ ...this.settings, schedules: this.settings.schedules.filter((s) => s.id !== id) })
    this.pushState()
    return state
  }

  /** Stops everything from starting by itself, or lets it go on. */
  async pauseAutomations(on: boolean): Promise<AppState> {
    const state = await this.setSettings({ ...this.settings, schedulesPaused: on })
    this.pushState()
    return state
  }

  /** One ended by itself. It stays on the Automations page for a while, under what is over. */
  private async endAutomation(id: string, why: 'done' | 'found' | 'over') {
    const s = this.settings.schedules.find((x) => x.id === id)
    if (!s || s.ended) return
    const now = Date.now()
    const schedules = this.settings.schedules.filter((x) => !x.ended || x.ended.at > now - 30 * 86_400_000).map((x) => (x.id === id ? { ...x, enabled: false, ended: { at: now, why } } : x))
    await this.setSettings({ ...this.settings, schedules })
    if (why === 'over' && s.kind === 'watch' && s.after.chat) await this.addToMain({ role: 'assistant', content: tm('main.automation.watchOver', { name: s.name }), auto: { id, name: s.name, runId: '' } })
    this.pushState()
  }

  /** A reminder's time has come: its words are said in the main chat, with no model. */
  private async remind(s: Schedule, why: RunTrigger) {
    const late = why === 'time' && s.when.kind === 'once' && Date.now() - s.when.at > 5 * 60_000
    const at = new Date(s.when.at)
    const when = formatDate(mainLanguage(), s.when.at, { ...(at.toDateString() !== new Date().toDateString() && { weekday: 'long' }), hour: '2-digit', minute: '2-digit' })
    const text = late ? `${s.prompt}\n\n${tm('main.automation.late', { when })}` : s.prompt
    await this.addToMain({ role: 'assistant', content: text, auto: { id: s.id, name: s.name, runId: '' } })
    this.count('feature.schedule_run')
    await this.tellOutside(s, { sessionId: this.mainSession().meta.id, kind: 'finished', title: `⏰ ${s.name}`, body: s.prompt })
  }

  /** The note outside the app, as the automation says: on this computer, or a text to you. */
  private async tellOutside(s: Schedule, n: BackgroundNotice) {
    const how = s.after.notify
    if (how === 'desktop') this.notify({ ...n, body: n.body.slice(0, 240) })
    else if (how === 'whatsapp') await this.whatsapp.sendToSelf(`${n.title}\n${n.body}`)
    else if (how === 'imessage') await this.imessage.sendToSelf(`${n.title}\n${n.body}`)
  }

  private board() {
    const running = [...this.talks().filter((t) => t.running).map((t) => t.session.meta.id), ...this.checking.keys()]
    return taskBoard({ chats: [...this.plainChats(), ...this.workMetas()].map((m) => ({ ...m, projectId: this.projectOf(m)?.id })), running, awaiting: [...this.pending.values(), ...this.questions.values()].map((p) => p.sessionId), questions: [...this.questions.values()].map((x) => x.sessionId), runs: this.automations.runs.list(), main: this.mainId ?? undefined, now: Date.now() })
  }

  /** What's on the Tasks page, for the morning brief's prompt. */
  private briefTasks(s: Schedule): string {
    const runs = this.automations.runs.list()
    const own = new Set(runs.filter((r) => r.automationId === s.id).map((r) => r.id))
    return briefContext(this.board(), Date.now(), (x) => !!x.runId && own.has(x.runId))
  }

  runScheduleNow(id: string): AppState {
    this.scheduler.runNow(id)
    return this.state()
  }

  /**
   * Runs an automation's prompt in a new chat in its folder, in the background (the chat on screen
   * stays), with an entry in the Automations inbox. Then its chained actions: a note to you, the next automation.
   */
  private async runScheduled(s: Schedule, why: RunTrigger = 'time', extra?: string): Promise<void> {
    const cwd = path.resolve(s.cwd).normalize('NFC')
    if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new AppError('main.error.folderNotFound', { path: cwd })
    // Another folder's chat gets that folder's extensions, like it would when opened.
    const ext =
      cwd === this.workspace
        ? this.ext
        : await this.loadExtensionsFor(cwd)
    const tools = cwd === this.workspace ? this.tools : assembleTools(ext.tools, this.mcp.tools()).tools
    const session = newSession(cwd, s.model ?? this.settings.models.default)
    const name = s.name.trim() || 'Automation'
    session.meta.title = s.brief ? name : `⏰ ${name}`
    if (s.brief) session.meta.brief = true
    /** Its result is told in the main chat, so its own chat isn't listed. */
    const tells = s.after.chat && !s.brief
    if (tells) session.meta.auto = true
    // The folder's project shows the new chat.
    this.ensureProject(cwd)
    this.prune()
    if (s.brief) extra = [this.briefTasks(s), extra].filter(Boolean).join('\n\n')
    const { runs } = this.automations
    const before = runs.list().find((r) => r.automationId === s.id)
    if (tells) extra = [extra, runNote(s, before ? { at: before.startedAt, told: runs.latest(s.id)?.summary ?? '' } : null)].filter(Boolean).join('\n\n')
    const run = this.automations.runs.start({ automationId: s.id, name, sessionId: session.meta.id, trigger: why, ...(tells && { told: true }) })
    const talk = this.open(session, { tools: s.brief ? tools.filter((x) => x.readOnly) : tools, skills: ext.skills, schedule: s })
    this.count('feature.schedule_run')
    this.pushState()
    const prompt = expandSlashCommand(s.prompt, this.commandsOf(ext)) ?? s.prompt
    let error: string | undefined
    this.unattended.add(session.meta.id)
    try {
      await this.runOn(talk, extra ? `${prompt}\n\n${extra}` : prompt)
      const end = this.lastTurnEnd.get(session.meta.id)
      if (end && end !== 'done') error = tm(({ error: 'main.notify.error', aborted: 'main.notify.aborted', max_steps: 'main.notify.maxSteps', budget: 'main.notify.budget', repeating: 'main.notify.repeating' } as Record<string, Parameters<typeof tm>[0]>)[end] ?? 'main.notify.error')
    } catch (e) {
      error = (e as Error).message
    } finally {
      this.unattended.delete(session.meta.id)
    }
    const last = [...session.messages].reverse().find((m) => m.role === 'assistant' && m.content.trim())
    const said = tells ? readRun(last?.content ?? '') : { text: last?.content ?? '', found: false }
    const found = !error && s.kind === 'watch' && said.found
    if (found && !said.text) said.text = tm('main.automation.found', { name })
    const nothing = tells && !error && !said.text && !run.drafts.length
    runs.finish(run.id, { status: error ? 'failed' : 'done', summary: runSummary(said.text), error, nothing })
    // Of the runs that found nothing only the latest is kept, so a watch doesn't fill the list.
    for (const id of nothing ? runs.dropNothing(s.id, run.id) : []) {
      this.discard(id)
      this.store.delete(id)
    }
    if (tells) {
      if (error) {
        // A run that keeps failing (no network, no key) says so once.
        if (before?.status !== 'failed') await this.addToMain(workMessage({ sessionId: session.meta.id, title: name, ok: false, report: error }, true))
      } else if (said.text || run.drafts.length) await this.addToMain({ role: 'assistant', content: said.text || tm('main.notify.done'), auto: { id: s.id, name, runId: run.id } })
      runs.markRead(run.id)
      if (found) await this.endAutomation(s.id, 'found')
    }
    // The brief is told in the main chat, by the character. Its own chat isn't listed.
    if (s.brief) {
      this.automations.runs.markRead(run.id)
      const text = last?.content.trim()
      const work = { sessionId: session.meta.id, title: name, ok: !error, report: error ?? '' }
      await this.addToMain(text && !error ? { role: 'assistant', content: text, brief: true } : workMessage(work, true))
    }
    this.pushState()
    await this.afterRun(s, run.id, session.meta.id, error, nothing ? null : tells ? said.text : undefined).catch((e) => log.warn('automations', `After-run action failed: ${(e as Error).message}`))
    if (error) throw new Error(error)
  }

  /** The chained actions once a run ends. */
  private async afterRun(s: Schedule, runId: string, sessionId: string, error?: string, /** What it told in the main chat; null = nothing, so nobody is told. */ told?: string | null) {
    const run = this.automations.runs.get(runId)
    if (!run) return
    const waiting = run.drafts.filter((d) => d.status === 'pending').length
    const sent = run.drafts.filter((d) => d.status === 'sent').length
    const title = s.brief ? run.name : `⏰ ${run.name}`
    if (s.brief || told !== undefined) sessionId = this.mainSession().meta.id
    const lines = [error ? tm('main.automation.failed', { error }) : (told ? told.replace(/[*_`#]+/g, '').slice(0, 300) : run.summary.slice(-300)) || tm('main.notify.done')]
    if (sent) lines.push(tm('main.automation.sent', { count: sent }))
    if (waiting) lines.push(tm('main.automation.waiting', { count: waiting }))
    const body = lines.join('\n')
    if (told !== null) await this.tellOutside(s, { sessionId, kind: error ? 'failed' : 'finished', title, body })
    const next = s.after.runNext
    if (!error && next && next !== s.id) {
      const started = this.scheduler.trigger(next, 'chain', tm('main.automation.chainContext', { name: run.name, summary: run.summary || '—' }))
      if (!started) log.info('automations', 'Next automation did not start (missing, off, or still running)', { automation: next })
    }
  }

  // ---------- automations inbox ----------

  automationsMarkRead(id: string | 'all'): AppState {
    this.automations.runs.markRead(id)
    return this.state()
  }

  automationsRemoveRun(id: string): AppState {
    this.automations.runs.remove(id)
    return this.state()
  }

  /** Tells a chat's model, with your next message there, what you did with an email it wrote. */
  private tellMail(runId: string, draftId: string, did: 'sent' | 'not sent') {
    const run = this.automations.runs.get(runId)
    const d = run?.drafts.find((x) => x.id === draftId)
    const talk = run && !run.automationId ? this.talkOf(run.sessionId) : undefined
    if (!d || !talk) return
    const line = did === 'sent' ? `The user sent the email to ${d.to.join(', ')} ("${d.subject}"), as it stands in the app now.` : `The user decided not to send the email to ${d.to.join(', ')} ("${d.subject}").`
    talk.session.pendingNote = [talk.session.pendingNote, line].filter(Boolean).join('\n')
    this.saveChat(talk.session)
  }

  async draftSend(runId: string, draftId: string): Promise<AppState> {
    await this.automations.send(runId, draftId)
    this.tellMail(runId, draftId, 'sent')
    return this.state()
  }

  async draftSendAll(runId: string): Promise<AppState> {
    const waiting = (this.automations.runs.get(runId)?.drafts ?? []).filter((d) => d.status !== 'sent').map((d) => d.id)
    const failed = await this.automations.sendAll(runId)
    for (const d of this.automations.runs.get(runId)?.drafts ?? []) if (d.status === 'sent' && waiting.includes(d.id)) this.tellMail(runId, d.id, 'sent')
    if (failed) throw new AppError('main.automation.someFailed', { count: failed })
    return this.state()
  }

  draftEdit(runId: string, draftId: string, patch: { to?: string; cc?: string; subject?: string; body?: string; disclose?: boolean }): AppState {
    this.automations.edit(runId, draftId, {
      to: patch.to != null ? parseAddressList(patch.to) : undefined,
      cc: patch.cc != null ? parseAddressList(patch.cc) : undefined,
      subject: patch.subject,
      body: patch.body,
      disclose: patch.disclose,
    })
    return this.state()
  }

  draftSkip(runId: string, draftId: string): AppState {
    this.automations.skip(runId, draftId)
    this.tellMail(runId, draftId, 'not sent')
    return this.state()
  }

  mailSetPassword(accountId: string, password: string | null): AppState {
    // App passwords are often shown in groups of four; the spaces aren't part of them.
    this.secrets.set(mailSecretId(accountId), password?.trim() ? password.replace(/\s+/g, '') : null)
    return this.state()
  }

  async mailTest(accountId: string): Promise<AppState> {
    await this.automations.testAccount(accountId)
    return this.state()
  }

  notesSetToken(sourceId: string, token: string | null): AppState {
    this.secrets.set(notesSecretId(sourceId), token?.trim() || null)
    return this.state()
  }

  /** Searches one notes source for anything, to show it connects; resolves with how many notes it found. */
  async notesTest(sourceId: string): Promise<number> {
    const source = this.settings.notes.sources.find((s) => s.id === sourceId)
    if (!source) throw new AppError('main.automation.sourceGone')
    const hub = this.automations.notesFor({ notes: [sourceId] } as Schedule)
    if (!hub) throw new AppError('main.automation.sourceOff')
    return (await hub.search('', { source: sourceId, limit: 50 })).length
  }

  // ---------- gateways ----------

  /** A message app as it runs: off with the bots it comes with (Settings, Extras). */
  private gatewayConfig<K extends 'imessage' | 'whatsapp'>(id: K): Settings['gateways'][K] {
    const g = this.settings.gateways[id]
    return this.settings.botOptions.enabled ? g : { ...g, enabled: false }
  }

  /** Starts the iMessage gateway (macOS only) and the WhatsApp bridge if they're on. */
  startGateways() {
    if (!EDITION.features.gateways) return
    this.imessage.sync()
    this.whatsapp.sync()
  }

  /** Starts the WhatsApp bridge again: Retry, Link again, Show a new code. */
  whatsappRetry(): AppState {
    this.whatsapp.retry()
    return this.state()
  }

  async whatsappPair(phone: string): Promise<AppState> {
    await this.whatsapp.pairWithPhone(phone)
    return this.state()
  }

  async whatsappUnlink(): Promise<AppState> {
    await this.whatsapp.unlink()
    return this.state()
  }

  async whatsappTest(): Promise<AppState> {
    await this.whatsapp.sendTest()
    return this.state()
  }

  async imessageTest(): Promise<AppState> {
    await this.imessage.sendTest()
    return this.state()
  }

  /** Reads chat.db again now, e.g. right after Full Disk Access was granted. */
  async imessageCheck(): Promise<AppState> {
    this.imessage.sync()
    await this.imessage.poll()
    return this.state()
  }

  /**
   * Runs a text in the sender's chat (reused while it exists, else a new one in the gateway's
   * folder and bot), in the background like a schedule. Resolves with the reply to text back.
   * WhatsApp has one sender, you ("self"), so one chat.
   */
  private async runGatewayMessage(kind: 'imessage' | 'whatsapp', sender: string, text: string): Promise<string | null> {
    const cfg = this.settings.gateways[kind]
    const label = kind === 'imessage' ? 'iMessage' : 'WhatsApp'
    const tag = `${kind}:${sender}`
    // "/new" from the phone: the next message starts a fresh chat; this one stays in history.
    if (/^\/(new|reset)\s*$/i.test(text.trim())) {
      this.endGatewayChat(tag)
      this.pushState()
      return 'Started a new chat. Your next message begins it.'
    }
    // A daily reset: after enough quiet hours, this message starts a fresh chat.
    const quietMs = cfg.newChatAfterHours ? cfg.newChatAfterHours * 3_600_000 : 0
    if (quietMs) {
      const live = this.talks().find((t) => t.session.meta.gateway === tag && !t.session.meta.gatewayEnded)
      const last = live ? (live.running ? Date.now() : live.session.meta.updatedAt) : this.sessionMetas().find((m) => m.gateway === tag && !m.gatewayEnded && !this.removed.has(m.id))?.updatedAt
      if (last && Date.now() - last >= quietMs) this.endGatewayChat(tag)
    }
    let agent = this.talks().find((t) => t.session.meta.gateway === tag && !t.session.meta.gatewayEnded)
    if (!agent) {
      const meta = this.sessionMetas().find((m) => m.gateway === tag && !m.gatewayEnded && !this.removed.has(m.id))
      const saved = meta ? this.store.load(meta.id) : null
      if (saved) agent = this.open(saved, await this.toolsFor(saved.meta.cwd.normalize('NFC')))
    }
    if (!agent) {
      const cwd = path.resolve(cfg.cwd).normalize('NFC')
      if (!cfg.cwd.trim() || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) return `The folder for ${label} chats is missing. Choose one in ${appName()} › Settings › Bots › ${label}.`
      const bot = cfg.botId ? activeBot(this.settings, cfg.botId) : undefined
      const { model } = chatDefaults(this.settings, bot?.id, { model: this.settings.models.default, mode: this.mode })
      const session = newSession(cwd, model, { botId: bot?.id })
      session.meta.title = kind === 'imessage' ? `💬 iMessage · ${sender}` : '💬 WhatsApp'
      session.meta.gateway = tag
      // Show the folder in the sidebar so the chat is visible.
      this.ensureProject(cwd)
      agent = this.open(session, await this.toolsFor(cwd))
    }
    this.prune()
    const { providerId } = agent.session.meta.model
    const config = this.settings.providers.find((p) => p.id === providerId)
    if (!this.isReady(providerId)) return `The chat's model can't be reached (${config?.name ?? acpProgram(providerId)?.name ?? providerId} is off or not connected). Open ${appName()} to fix it.`
    // A turn you started in the app for this chat finishes first.
    while (agent.running) await new Promise((r) => setTimeout(r, 500))
    if (this.removed.has(agent.session.meta.id)) return null
    const from = agent.session.messages.length
    const reason = (await this.runOn(agent, text)) ?? 'error'
    const reply = agent.session.messages
      .slice(from)
      .filter((m) => m.role === 'assistant' && m.content.trim() && !m.content.endsWith('[interrupted]'))
      .at(-1)?.content
    if (reason === 'done') return reply ?? null
    const why = ({ error: 'stopped with an error', aborted: 'was stopped', max_steps: 'hit the step limit', budget: 'hit the budget limit', repeating: 'kept repeating itself' } as const)[reason]
    return `${reply ? `${reply}\n\n` : ''}(The turn ${why}. Open ${appName()} to see it.)`
  }

  /** Ends the gateway chat for `tag`, if there is one: it stays in history, and the next message starts a new one. */
  private endGatewayChat(tag: string): boolean {
    const now = Date.now()
    let ended = false
    for (const { session } of this.talks()) {
      const meta = session.meta
      if (meta.gateway !== tag || meta.gatewayEnded) continue
      meta.gatewayEnded = now
      if (session.messages.length) this.store.save(session)
      this.index?.set(meta.id, { ...meta })
      ended = true
    }
    for (const m of this.sessionMetas()) {
      if (m.gateway !== tag || m.gatewayEnded || this.talkOf(m.id)) continue
      const saved = this.store.load(m.id)
      if (!saved) continue
      saved.meta.gatewayEnded = now
      this.store.save(saved)
      this.index?.set(m.id, { ...saved.meta })
      ended = true
    }
    return ended
  }

  /** Settings › Bots › WhatsApp › New chat. */
  whatsappNewChat(): AppState {
    this.endGatewayChat('whatsapp:self')
    return this.state()
  }

  /** WhatsApp chats, newest first: the current one, then earlier ones. */
  private whatsappChats(): AppState['whatsappChats'] {
    const seen = new Set<string>()
    const out: AppState['whatsappChats'] = []
    const add = (m: SessionMeta, count: number) => {
      if (seen.has(m.id) || this.removed.has(m.id) || m.gateway !== 'whatsapp:self') return
      seen.add(m.id)
      out.push({ id: m.id, title: m.title, createdAt: m.createdAt, updatedAt: m.updatedAt, current: !m.gatewayEnded, messages: count })
    }
    for (const { session: x } of this.talks()) add(x.meta, x.messages.filter((m) => m.role === 'user' && !m.synthetic).length)
    for (const m of this.sessionMetas()) add(m, -1)
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  /** A folder's slash commands, plus one per turned-on skill whose name is free. */
  private commandsOf(ext: LoadedExtensions): SlashCommand[] {
    const off = new Set(this.settings.tools.disabledSkills)
    const taken = [...BUILTIN_COMMANDS.map((c) => c.name), ...ext.commands.map((c) => c.name)]
    return [...ext.commands, ...skillCommands(ext.skills.filter((sk) => !off.has(sk.name)), taken)]
  }

  /** The tools and skills a chat in `cwd` gets: that folder's extensions plus MCP tools. */
  private async toolsFor(cwd: string): Promise<{ tools: Tool[]; skills: LoadedExtensions['skills'] }> {
    if (cwd === this.workspace) return { tools: this.tools, skills: this.ext.skills }
    const ext = await this.loadExtensionsFor(cwd)
    return { tools: assembleTools(ext.tools, this.mcp.tools()).tools, skills: ext.skills }
  }

  /** A gateway chat waiting on an approval or question texts its sender once. */
  private gatewayAttention(meta: SessionMeta, subject: string) {
    const tag = meta.gateway
    if (tag?.startsWith('imessage:')) void this.imessage.needsAttention(tag.slice('imessage:'.length), subject.trim().slice(0, 200))
    else if (tag?.startsWith('whatsapp:')) void this.whatsapp.needsAttention(subject.trim().slice(0, 200))
  }

  private extensionsInfo(): ExtensionsInfo {
    return {
      // The settings tools are given per chat, but listed so they can be turned off like any other tool.
      tools: [...this.tools, ...settingsTools({ allowed: () => false, writeBlocked: () => null, read: () => null, patch: async () => {} })].map((t) => ({ name: t.name, description: t.description, source: t.source ?? 'builtin', readOnly: t.readOnly, kind: t.kind, plugin: t.plugin })),
      commands: [...BUILTIN_COMMANDS, ...this.commandsOf(this.ext).map((c) => ({ name: c.name, description: c.description, source: c.source, plugin: c.plugin, skill: c.skill }))],
      errors: this.ext.errors,
      userDir: USER_EXT_DIR,
      projectDir: this.workspace ? projectExtDir(this.workspace) : null,
    }
  }

  /** Deletes a skill folder, if it is one the loader found (Claude Code's own skills are left alone). */
  async removeSkill(dir: string): Promise<AppState> {
    const skill = this.ext.skills.find((s) => s.dir === dir)
    if (skill && skill.source !== 'claude' && !skill.plugin) {
      fs.rmSync(skill.dir, { recursive: true, force: true })
      const kept = this.installedSkills.filter((r) => path.join(this.skillsDir, r.id) !== skill.dir)
      if (kept.length !== this.installedSkills.length) writeInstalledSkills(this.dataDir, (this.installedSkills = kept))
    }
    return this.reloadExtensions()
  }

  // ---------- skills she learns ----------

  /** Learning in a chat the user is in: nobody else could say yes. */
  private learnSkillFor(meta: SessionMeta): AgentOptions['learnSkill'] {
    if (!this.isLocalPrimaryChat(meta) || meta.brief) return undefined
    return {
      apps: () => PLUGIN_CATALOG.filter((p) => this.detected[p.id] && !this.plugins.some((r) => r.id === p.id)).map((p) => p.id),
      learn: async (id) => {
        const plugin = PLUGIN_CATALOG.find((p) => p.id === id)
        if (plugin) await this.installPlugin(id, 'user')
        else await this.installCatalogSkill(id)
        // Every open chat knows it from here on, also those in other folders.
        for (const r of this.hosts()) {
          const at = r.agent.session.meta
          if (at.cwd.normalize('NFC') === this.workspace) continue
          const own = await this.toolsFor(at.cwd)
          r.agent.updateSettings(this.settings, this.withSettingsTools(at, own.tools))
          r.agent.setSkills(own.skills)
        }
        this.pushState()
        const here = path.join(this.skillsDir, id)
        const { skills } = await this.toolsFor(meta.cwd)
        const skill = skills.find((s) => (plugin ? s.plugin === id : s.dir === here))
        if (!skill) throw new Error('It was downloaded, but could not be read.')
        return skill
      },
    }
  }

  private get skillsDir(): string {
    return path.join(USER_EXT_DIR, 'skills')
  }

  /** Per server id: about how many tokens its tool definitions add to every request (3.5 characters a token for JSON). */
  private mcpToolTokens(): Record<string, number> {
    const out: Record<string, number> = {}
    const tools = this.mcp.tools()
    for (const srv of this.settings.mcp.servers) {
      const prefix = mcpToolName(srv.name, '')
      const chars = tools.filter((t) => t.name.startsWith(prefix)).reduce((n, t) => n + JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length, 0)
      if (chars) out[srv.id] = Math.ceil(chars / 3.5)
    }
    return out
  }

  /** Learned skills with a newer reviewed version: the skill folder → its catalog id. */
  private skillUpdates(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const r of this.installedSkills) {
      const now = r.reviewed && SKILL_CATALOG.find((s) => s.id === r.id && s.repo === r.repo)
      if (now && now.pin !== r.pin) out[path.join(this.skillsDir, r.id)] = r.id
    }
    return out
  }

  /** Installs a skill into ~/.harness/skills and records where it came from. */
  private async putSkill(s: (typeof SKILL_CATALOG)[number]): Promise<AppState> {
    if (this.skillBusy) throw new AppError('main.error.skillBusy')
    const ours = this.installedSkills.find((r) => r.id === s.id)
    // A folder the user made (or one from another source) is never overwritten.
    if (!ours && fs.existsSync(path.join(this.skillsDir, s.id))) throw new AppError('main.error.skillExists', { name: s.id })
    this.skillBusy = s.id
    this.pushState()
    try {
      const files = await installSkill(s, { skillsDir: this.skillsDir, replace: !!ours, signal: AbortSignal.timeout(120_000) })
      const rec: InstalledSkill = { id: s.id, repo: s.repo, path: s.path, pin: s.pin, reviewed: true, license: s.license, installedAt: Date.now(), files }
      writeInstalledSkills(this.dataDir, (this.installedSkills = [...this.installedSkills.filter((r) => r.id !== s.id), rec]))
      this.count('feature.skill_installed', { reviewed: 'true' })
    } finally {
      this.skillBusy = null
    }
    return this.reloadExtensions()
  }

  async installCatalogSkill(id: string): Promise<AppState> {
    const entry = SKILL_CATALOG.find((s) => s.id === id)
    if (!entry) throw new AppError('main.error.unknownSkill', { id })
    return this.putSkill(entry)
  }

  extensionDir(which: 'user' | 'project'): string | null {
    const dir = which === 'user' ? USER_EXT_DIR : this.workspace && projectExtDir(this.workspace)
    if (!dir) return null
    for (const sub of ['tools', 'commands', 'skills']) fs.mkdirSync(path.join(dir, sub), { recursive: true })
    return dir
  }

  // ---------- workspace & sessions ----------

  /** Opens a folder (as a project in the sidebar) and shows its most recent chat. */
  async setWorkspace(dir: string, opts: { resume?: boolean } = {}): Promise<AppState> {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new AppError('main.error.notAFolder', { path: dir })
    const cwd = await this.enterFolder(dir)
    this.ensureProject(cwd)
    const project = this.projectFor(cwd)
    // Bot chats live in the Bots tab; a folder resumes its latest plain chat.
    const latest = opts.resume === false ? undefined : this.plainChats().find((m) => (project ? this.projectOf(m)?.id === project.id : m.cwd.normalize('NFC') === cwd))
    const session = latest ? this.store.load(latest.id) : null
    if (session) return this.openSession(session.meta.id)
    this.activate(newSession(cwd, this.settings.models.default, { projectId: project?.id }))
    return this.state()
  }

  /**
   * Makes `dir` the current folder and loads its extensions. Chats in other folders keep running
   * with their own tools. Looking at a chat never makes a project: see `ensureProject`.
   */
  private async enterFolder(dir: string): Promise<string> {
    // NFC so the same folder isn't treated as two (macOS may return decomposed Unicode).
    const cwd = path.resolve(dir).normalize('NFC')
    const changed = cwd !== this.workspace
    this.workspace = cwd
    const app = this.settings.app
    const own = this.ownFolder(cwd)
    const recents = own ? app.recentWorkspaces : [cwd, ...app.recentWorkspaces.map((w) => w.normalize('NFC')).filter((w) => w !== cwd)].slice(0, 10)
    this.settings = { ...this.settings, app: { ...app, lastWorkspace: cwd, recentWorkspaces: recents } }
    this.saveSettings()
    if (changed) await this.reloadExtensions()
    return cwd
  }

  // ---------- projects ----------

  /** A folder the app keeps in its data folder: chats with no project, and projects without a code folder. */
  private ownFolder(cwd: string): boolean {
    const own = this.dataDir.normalize('NFC')
    return cwd === own || cwd.startsWith(own + path.sep)
  }

  private projectFor(dir: string): Project | undefined {
    return projectForDir(this.settings.projects, this.dataDir, dir)
  }

  private projectOf(meta: Pick<SessionMeta, 'cwd' | 'projectId'>): Project | undefined {
    return projectOf(this.settings.projects, this.dataDir, meta)
  }

  /** Folders the files panel, terminals and pictures may use: every project's, the one for chats with no project, and the chat on screen's. */
  private roots(): string[] {
    return [...new Set([...this.settings.app.openWorkspaces, looseChatsDir(this.dataDir), ...(this.workspace ? [this.workspace] : [])])]
  }

  /** Project memory is kept under this folder's name. */
  private memoryKey(meta: Pick<SessionMeta, 'cwd' | 'projectId'>): string {
    const p = this.projectOf(meta)
    return p ? projectWorkDir(this.dataDir, p) : meta.cwd
  }

  private getProject(id: unknown): Project {
    const p = this.settings.projects.find((x) => x.id === id)
    if (!p) throw new AppError('main.error.projectGone')
    return p
  }

  /** Saves the project list, and with it the open folders the panels and older versions go by. */
  private putProjects(projects: Project[]) {
    const open = projects.filter((p) => !p.archived).map((p) => projectWorkDir(this.dataDir, p))
    this.settings = { ...this.settings, projects, app: { ...this.settings.app, projectsMade: true, openWorkspaces: open } }
    this.saveSettings()
    // Running chats read the project through settings.
    for (const r of this.hosts()) r.agent.updateSettings(this.settings)
  }

  /** The folder's project, made if the folder has none yet and back in the sidebar if it was archived. */
  private ensureProject(cwd: string) {
    const found = this.projectFor(cwd)
    if (found && !found.archived) return
    if (found) return this.putProjects(this.settings.projects.map((p) => (p.id === found.id ? { ...p, archived: false } : p)))
    if (this.ownFolder(cwd)) return
    this.putProjects(withFolderProject(this.settings.projects, this.dataDir, cwd))
  }

  /** Every chat that shows in the sidebar's lists: no bot chats, no group chats, not the main chat. Newest first. */
  private plainChats(): SessionMeta[] {
    return this.sessionMetas().filter((m) => !this.inBotsTab(m) && !m.lobbyId && !m.main && !m.brief && !m.auto && !m.work)
  }

  /** The saved chats of the project `meta` is in (for a chat with no project: the ones in its folder). */
  private projectChats(meta: SessionMeta): SessionMeta[] {
    const p = this.projectOf(meta)
    return this.sessionMetas().filter((m) => (p ? this.projectOf(m)?.id === p.id : !this.projectOf(m) && m.cwd.normalize('NFC') === meta.cwd.normalize('NFC')))
  }

  /** The folder a project's chats run in; the app's own is made when needed, a missing code folder is an error. */
  private workDir(p: Project): string {
    const dir = projectWorkDir(this.dataDir, p)
    if (!p.folder) fs.mkdirSync(dir, { recursive: true })
    else if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new AppError('main.error.folderNotFound', { path: dir })
    return dir
  }

  createProject(input: { name?: unknown; description?: unknown; instructions?: unknown; folder?: unknown }): { state: AppState; id: string } {
    const folder = typeof input?.folder === 'string' && input.folder ? path.resolve(input.folder).normalize('NFC') : null
    if (folder && (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory())) throw new AppError('main.error.notAFolder', { path: folder })
    const taken = folder ? this.projectFor(folder) : undefined
    // One project per folder: its memory and older chats belong to that one.
    if (taken) {
      if (taken.archived) this.putProjects(this.settings.projects.map((p) => (p.id === taken.id ? { ...p, archived: false } : p)))
      return { state: this.state(), id: taken.id }
    }
    const name = String(input?.name ?? '').trim().slice(0, 80) || (folder ? projectNameFor(folder, this.settings.projects.map((p) => p.name)) : '')
    if (!name) throw new AppError('main.error.projectName')
    const project = newProject({ name, folder, description: String(input?.description ?? '').trim().slice(0, 300), instructions: String(input?.instructions ?? '').slice(0, 20_000) }, this.settings.projects)
    this.putProjects([project, ...this.settings.projects])
    return { state: this.state(), id: project.id }
  }

  updateProject(id: string, patch: { name?: unknown; description?: unknown; instructions?: unknown; archived?: unknown }): AppState {
    const p = this.getProject(id)
    const next: Project = { ...p }
    if (typeof patch?.name === 'string') {
      next.name = patch.name.trim().slice(0, 80)
      if (!next.name) throw new AppError('main.error.projectName')
    }
    if (typeof patch?.description === 'string') next.description = patch.description.trim().slice(0, 300)
    if (typeof patch?.instructions === 'string') next.instructions = patch.instructions.slice(0, 20_000)
    if (typeof patch?.archived === 'boolean') next.archived = patch.archived
    if (next.archived && !p.archived) this.terminals.killFolder(projectWorkDir(this.dataDir, p))
    this.putProjects(this.settings.projects.map((x) => (x.id === id ? next : x)))
    return this.state()
  }

  /**
   * Points a project at another code folder, or at none. Its chats, instructions, files and memory
   * stay with it; new chats work in the new folder, and earlier ones keep the folder they ran in.
   * Neither folder is changed.
   */
  setProjectFolder(id: string, dir: string | null): AppState {
    const p = this.getProject(id)
    const folder = dir ? path.resolve(dir).normalize('NFC') : null
    if (folder === p.folder) return this.state()
    if (folder) {
      if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new AppError('main.error.notAFolder', { path: folder })
      const other = this.projectFor(folder)
      if (other) throw new AppError('main.error.projectFolderTaken', { name: other.name })
    }
    // Chats found by their folder until now are tied to the project first.
    for (const m of this.sessionMetas()) if (!m.projectId && this.projectOf(m)?.id === id) this.fileChat(m.id, id)
    for (const { session } of this.talks()) if (this.projectOf(session.meta)?.id === id) session.meta.projectId = id
    const from = projectWorkDir(this.dataDir, p)
    const next = { ...p, folder }
    const to = projectWorkDir(this.dataDir, next)
    for (const fact of this.memory.list('project', from)) {
      try {
        this.memory.add('project', to, fact)
      } catch {
        // The new folder's memory is full; the fact stays where it was.
      }
    }
    this.putProjects(this.settings.projects.map((x) => (x.id === id ? next : x)))
    return this.state()
  }

  /** Records which project a saved chat is in, without changing its date. */
  private fileChat(chatId: string, projectId: string) {
    this.store.setProject(chatId, projectId)
    const meta = this.index?.get(chatId)
    if (meta) this.index!.set(chatId, { ...meta, projectId })
  }

  /**
   * Deletes a project: its name, instructions and the app's copies of its files. Its chats move to
   * "no project", and its code folder and anything an agent made are left on disk.
   */
  removeProject(id: string): AppState {
    const p = this.getProject(id)
    fs.rmSync(projectFilesDir(this.dataDir, id), { recursive: true, force: true })
    if (!p.folder) this.memory.clear('project', projectWorkDir(this.dataDir, p))
    this.terminals.killFolder(projectWorkDir(this.dataDir, p))
    this.putProjects(this.settings.projects.filter((x) => x.id !== id))
    return this.state()
  }

  /** Sets the sidebar order. Unknown ids are ignored; projects left out keep their place at the end. */
  reorderProjects(ids: string[]): AppState {
    const all = this.settings.projects
    const wanted = (Array.isArray(ids) ? ids : []).filter((x, i, a) => a.indexOf(x) === i).flatMap((x) => all.find((p) => p.id === x) ?? [])
    this.putProjects([...wanted, ...all.filter((p) => !wanted.includes(p))])
    return this.state()
  }

  addProjectFiles(id: string, files: string[]): AppState {
    this.getProject(id)
    const wanted = (Array.isArray(files) ? files : []).filter((f) => typeof f === 'string' && path.isAbsolute(f))
    // Checked before any is copied, so a refused file leaves the list as it was.
    if (listProjectFiles(this.dataDir, id).length + wanted.length > MAX_PROJECT_FILES) throw new AppError('main.error.projectFileCount', { max: MAX_PROJECT_FILES })
    for (const f of wanted) {
      const stat = fs.statSync(f)
      if (!stat.isFile()) throw new AppError('main.error.projectFileFolder', { name: path.basename(f) })
      if (stat.size > MAX_PROJECT_FILE_BYTES) throw new AppError('main.error.projectFileSize', { name: path.basename(f), max: MAX_PROJECT_FILE_BYTES / 1024 / 1024 })
    }
    for (const f of wanted) addProjectFile(this.dataDir, id, f)
    return this.state()
  }

  removeProjectFile(id: string, name: string): AppState {
    this.getProject(id)
    removeProjectFile(this.dataDir, id, String(name))
    return this.state()
  }

  addProjectMemory(id: string, fact: string): AppState {
    this.memory.add('project', projectWorkDir(this.dataDir, this.getProject(id)), String(fact))
    return this.state()
  }

  removeProjectMemory(id: string, fact: string): AppState {
    this.memory.delete('project', projectWorkDir(this.dataDir, this.getProject(id)), String(fact))
    return this.state()
  }

  /** A fresh chat in a project, or with `null` one that belongs to none. It's saved once something is sent. */
  async newProjectChat(id: string | null): Promise<AppState> {
    const model = this.plainModel()
    if (id === null) {
      const dir = looseChatsDir(this.dataDir)
      fs.mkdirSync(dir, { recursive: true })
      this.activate(newSession(await this.enterFolder(dir), model))
      return this.state()
    }
    const p = this.getProject(id)
    if (p.archived) this.updateProject(id, { archived: false })
    const cwd = await this.enterFolder(this.workDir(p))
    this.activate(newSession(cwd, model, { projectId: id }))
    return this.state()
  }

  private projectViews(chats: Map<string, SessionMeta[]>): ProjectView[] {
    return this.settings.projects.map((p) => {
      const dir = projectWorkDir(this.dataDir, p)
      const sessions = chats.get(p.id) ?? []
      return {
        ...p,
        folderMissing: !!p.folder && !fs.existsSync(dir),
        sessions,
        files: listProjectFiles(this.dataDir, p.id).map(({ name, bytes, kind, path: file }) => ({ name, bytes, kind, path: file })),
        memory: this.memory.list('project', dir),
      }
    })
  }

  // ---------- startup ----------

  async restoreWorkspace(): Promise<void> {
    const metas = this.sessionMetas()
    // Bot and group chats aren't in the sidebar, so a folder with only those needs no project.
    const next = foldersToProjects(this.settings, this.dataDir, metas.filter((m) => !m.botId && !m.lobbyId))
    if (next !== this.settings) {
      const before = this.settings.projects.length
      this.settings = next
      log.info('app', 'Folders became projects', { made: next.projects.length - before })
    }
    this.putProjects(this.settings.projects)
    const app = this.settings.app
    if (app.startAt === 'home') return void (await this.openMain())
    const last = app.lastWorkspace?.normalize('NFC') ?? null
    if (last === this.mainDir()) return void (await this.openMain())
    const project = (last && this.projectFor(last)) || (last ? undefined : this.settings.projects.find((p) => !p.archived))
    try {
      if (project && !project.archived) return void (await this.setWorkspace(this.workDir(project), { resume: app.resumeLastChat }))
    } catch {
      // Its folder is gone or unmounted: start without a project.
    }
    const loose = app.resumeLastChat && last === looseChatsDir(this.dataDir) ? this.plainChats().find((m) => !this.projectOf(m)) : undefined
    if (loose) await this.openSession(loose.id).catch(() => this.newProjectChat(null))
    else await this.newProjectChat(null).catch(() => {})
  }

  private activate(session: Session) {
    this.activeId = session.meta.id
    this.open(session)
    this.prune()
    // A plan's program starts with the chat, so it's ready before the first message.
    void this.external?.start()
  }

  /** Gets a chat ready to go on, on screen or not: with Nino's agent, or a plan's program when that is its model. */
  private open(session: Session, own?: { tools: Tool[]; skills: LoadedExtensions['skills']; schedule?: Schedule }): Talk {
    const id = session.meta.id
    const { providerId } = session.meta.model
    const agent = this.agents.get(id)
    if (agent) {
      // Re-insert so the map stays in most-recently-used order.
      this.agents.delete(id)
      this.agents.set(id, agent)
    } else if (!this.externals.has(id)) {
      const made = this.createAgent(session, own)
      if (acpProgram(providerId)) this.externals.set(id, this.createExternal(session, made))
      else this.agents.set(id, made)
    }
    // Warm the model cache so context size and pricing are known.
    if (!acpProgram(providerId)) this.registry.models(providerId).catch(() => {})
    return this.talkOf(id)!
  }

  /** A saved chat, ready to go on without being shown. */
  private async openQuietly(id: string): Promise<Talk> {
    const open = this.talkOf(id)
    if (open) return open
    const s = this.store.load(id)
    if (!s) throw new AppError('main.error.chatNotFound')
    const own = await this.toolsFor(s.meta.cwd.normalize('NFC'))
    return this.talkOf(id) ?? this.open(s, own)
  }

  /** One turn, start to end. Resolves to null when the message joined a running turn. */
  private async runOn(talk: Talk, text: string, attach?: { files: FileAttachment[]; images: ImageAttachment[] }) {
    this.offline.delete(talk.session.meta.id)
    if (talk instanceof AcpChat && !talk.running) {
      await talk.start()
      const { state, error } = talk.view()
      const name = acpProgram(talk.view().program)!.name
      if (state === 'signIn' || state === 'signingIn') throw new AppError('main.error.signInFirst', { name })
      if (state !== 'ready') {
        log.warn('agent', `${name} did not start: ${error ?? ''}`)
        throw new AppError('main.error.programNotReady', { name })
      }
    }
    return talk.send(text, attach)
  }

  /** The mode a chat opens in. A job has the one of the chat that started it, also when it opens again. */
  private modeFor(meta: SessionMeta): PermissionMode {
    if (meta.work) {
      const by = this.runningOf(meta.work.chat)?.permissions.mode
      if (by) return by
      const from = this.index?.get(meta.work.chat)
      if (from && !from.work) return this.modeFor(from)
    }
    return meta.gateway ? this.settings.gateways[gatewayKind(meta.gateway)].mode : (activeBot(this.settings, meta.botId)?.mode ?? this.mode)
  }

  /** What you said yourself in the chat a job was started from: the job's own instructions are a model's words. */
  private saidFor(meta: SessionMeta): string[] {
    const chat = meta.work && (this.talkOf(meta.work.chat)?.session ?? this.store.load(meta.work.chat))
    return chat ? ownWords(chat.messages) : []
  }

  private createAgent(session: Session, own?: { tools: Tool[]; skills: LoadedExtensions['skills']; schedule?: Schedule }): Running {
    const id = session.meta.id
    const schedule = own?.schedule ?? null
    // An automation's chats run in its mode; a bot's chats start in the bot's mode; gateway chats in the gateway's.
    const mode = schedule?.mode ?? this.modeFor(session.meta)
    const permissions = new Permissions({ ...this.settings.permissions, mode }, session.meta.cwd)
    const { automations } = this
    const agent = new Agent({
      session,
      registry: this.registry,
      tools: this.withSettingsTools(session.meta, own?.tools ?? this.tools, !!schedule),
      settings: this.settings,
      usage: this.usage,
      permissions,
      memory: this.memory,
      project: () => chatProjectContext(this.settings, this.dataDir, session.meta),
      skills: own?.skills ?? this.ext.skills,
      learnSkill: this.learnSkillFor(session.meta),
      sessions: { list: (opts) => (opts?.cwd && !session.meta.main ? this.projectChats(session.meta) : this.sessionMetas()), load: (sid) => this.store.load(sid) },
      secret: (id) => this.secrets.get(id),
      media: this.chatMedia(session.meta),
      browserProfileDir: this.browserProfileDir,
      // Read each time, so mail and notes connected later work in chats that are open already.
      get mail() {
        return automations.mailFor(id, schedule, () => session.meta.title)
      },
      get notes() {
        return automations.notesFor(schedule)
      },
      cancelAsks: () => this.cancelPending(id),
      ...(session.meta.work && { words: () => this.saidFor(session.meta) }),
      confined: () => !!session.meta.work && this.settings.tools.sandbox.jobs,
      ...(session.meta.main ? { extraPrompt: () => homePrompt(this.face), onArchive: (m) => this.mainArchive.add(m) } : session.meta.work ? { extraPrompt: () => jobPrompt(this.face) } : !schedule && this.isLocalPrimaryChat(session.meta) && !isWork(session.meta) ? { extraPrompt: () => workPrompt(this.face) } : {}),
      onSave: (s) => this.saveChat(s),
      onEvent: (event) => this.onAgentEvent(id, event),
      askPermission: (request) => this.askPermission(session, request),
      askUser: (request) =>
        // An automation run has nobody watching: answer at once so it doesn't wait forever.
        this.unattended.has(id)
          ? Promise.resolve('Nobody is watching this automation run, so there is no answer. Decide yourself, carry on, and say in your final reply what you chose.')
          : new Promise<string>((resolve) => {
              this.questions.set(`${id}:${request.callId}`, { sessionId: id, request, resolve })
              if (!this.watched(this.shownIn(session.meta))) this.notify({ sessionId: this.shownIn(session.meta), kind: 'question', title: this.titleOf(session.meta), body: tm('main.notify.question', { question: request.question }) })
              this.gatewayAttention(session.meta, `a question: ${request.question}`)
              this.pushState()
            }),
    })
    return { agent, permissions }
  }

  private askPermission(session: Session, request: PermissionRequest): Promise<PermissionAnswer> {
    const { id } = session.meta
    // The morning brief only reads, and nobody is there to answer.
    if (session.meta.brief) return Promise.resolve({ type: 'deny', feedback: 'The morning brief only reads. Write it with what you have.' })
    return new Promise((resolve) => {
      // Call ids are only unique within a chat (providers reuse ids like "call_0").
      this.pending.set(`${id}:${request.callId}`, { sessionId: id, resolve })
      this.count('feature.approval', { outcome: 'asked' })
      this.send({ type: 'permission', sessionId: id, request })
      if (!this.watched(this.shownIn(session.meta))) this.notify({ sessionId: this.shownIn(session.meta), kind: 'approval', title: this.titleOf(session.meta), body: request.tool === LEARN_SKILL_TOOL ? tm('main.notify.learn', { skill: tm(`skills.name.${request.subject}` as MessageKey) }) : tm('main.notify.approval', { tool: request.tool, subject: request.subject ?? '' }).trim() })
      this.gatewayAttention(session.meta, `${request.tool} ${request.subject}`)
      this.pushState()
    })
  }

  private saveChat(s: Session) {
    const { id } = s.meta
    if ((!s.messages.length && !s.meta.main) || this.removed.has(id)) return
    // Lists of chats show a line of the last message.
    s.meta.preview = chatPreview(s.messages)
    this.store.save(s)
    this.index?.set(id, { ...s.meta })
  }

  /** Keep a handful of idle chats warm (they remember "allow for this session" rules); drop the rest. */
  private prune(keep = 8) {
    const idle = [...this.agents.entries()].filter(
      ([id, r]) => id !== this.activeId && id !== this.mainId && !this.atWork(id) && !this.awaiting(id) && !r.agent.jobs.list().some((j) => !j.done),
    )
    for (const [id, r] of idle.slice(0, Math.max(0, idle.length - keep))) {
      r.agent.dispose()
      this.agents.delete(id)
    }
    this.pruneExternals()
  }

  /** The chat waits for you to approve something or answer. */
  awaiting(sessionId: string): boolean {
    for (const p of [...this.pending.values(), ...this.questions.values()]) if (p.sessionId === sessionId || this.talkOf(p.sessionId)?.session.meta.work?.chat === sessionId) return true
    return false
  }

  /** Each MCP server's last logged state, so the log gets changes only. */
  private mcpLogged = new Map<string, string>()

  /** Logs MCP servers connecting, failing and going away. */
  private logMcp() {
    try {
      const seen = new Set<string>()
      for (const s of this.mcp.status()) {
        seen.add(s.id)
        const key = `${s.state}:${s.error ?? ''}`
        if (this.mcpLogged.get(s.id) === key) continue
        this.mcpLogged.set(s.id, key)
        if (s.state === 'error') log.error('mcp', `${s.name} failed: ${s.error ?? 'unknown error'}`, { server: s.id })
        else if (s.state === 'ready') log.info('mcp', `${s.name} connected`, { server: s.id, tools: s.toolCount })
        else if (s.state === 'off') log.info('mcp', `${s.name} turned off`, { server: s.id })
      }
      for (const id of [...this.mcpLogged.keys()]) {
        if (seen.has(id)) continue
        this.mcpLogged.delete(id)
        log.info('mcp', 'Server removed', { server: id })
      }
    } catch {
      /* logging only */
    }
  }

  /** The programs the app started on purpose, named for the resource monitor. */
  knownProcesses(): KnownChild[] {
    const out: KnownChild[] = this.mcp.processes().map((p) => ({ pid: p.pid, label: tm('main.process.mcp', { name: p.name }), kind: 'mcp' }))
    for (const pid of this.terminals.pids()) out.push({ pid, label: tm('main.process.terminal'), kind: 'terminal' })
    const llama = this.local.server.pid
    if (llama) out.push({ pid: llama, label: tm('main.process.llama'), kind: 'local' })
    return out
  }

  /** Writes errors, retries, fallbacks and failed tools to the app log: ids and codes, never prompts or replies. */
  private logAgentEvent(sessionId: string, event: AgentEvent) {
    const model = () => {
      const m = this.talkOf(sessionId)?.session.meta.model
      return m ? { provider: m.providerId, model: m.modelId } : {}
    }
    const chat = sessionId.slice(0, 8)
    if (event.type === 'error') log.error('provider', event.message, { ...model(), chat })
    else if (event.type === 'fallback') log.warn('provider', `Switched models: ${event.reason}`, { from: `${event.from.providerId}/${event.from.modelId}`, to: `${event.to.providerId}/${event.to.modelId}`, chat })
    // Retries are notices ("… Retrying (1/3)…"); other notices can quote the user's checklist, so they stay out.
    else if (event.type === 'notice' && /Retrying \(\d+\/\d+\)/.test(event.text)) log.warn('provider', event.text, { ...model(), chat })
    else if (event.type === 'tool_end' && event.result.isError && !event.denied) {
      // The first line only: tool output can be long and quote file contents.
      const first = String(event.result.content ?? '').split('\n', 1)[0].slice(0, 200)
      log.warn('tool', `${event.name} failed: ${first}`, { kind: this.toolKind(event.name), ms: Math.round(event.durationMs), chat })
    } else if (event.type === 'turn_end' && event.reason !== 'done' && event.reason !== 'aborted') log.info('agent', `Turn ended: ${event.reason}`, { ...model(), chat })
  }

  /** An event as the window needs it, without the pictures only the model looks at. */
  private lightEvent(e: AgentEvent): AgentEvent {
    if (e.type === 'message') return { ...e, message: this.previews.light(e.message) }
    if (e.type === 'tool_end' && e.result.images?.length) return { ...e, result: { ...e.result, images: undefined } }
    if (e.type === 'asides') return { ...e, asides: e.asides.map(lightAside) }
    return e
  }

  private onAgentEvent(sessionId: string, event: AgentEvent) {
    if (this.removed.has(sessionId)) return
    this.send({ type: 'agent', sessionId, event: this.lightEvent(event) })
    try {
      this.logAgentEvent(sessionId, event)
    } catch {
      /* logging never breaks a chat */
    }
    // What it changed shows in the live preview.
    if (event.type === 'tool_end' && (event.result.display?.kind === 'diff' || event.name === 'bash')) this.livePreviews.touched(sessionId)
    // A saved skill shows up in Settings and in the folder's other chats.
    if (event.type === 'tool_end' && event.name === SAVE_SKILL_TOOL && !event.result.isError) void this.reloadExtensions().then(() => this.pushState())
    // Share info gets the tool's kind only: MCP and extension tool names can carry the user's own names.
    if (event.type === 'tool_start') {
      this.count('feature.tool', { kind: this.toolKind(event.name) })
      if (event.name === 'task') this.count('feature.subagent')
    }
    if (event.type === 'tool_end' && event.result.isError && !event.denied) this.count('feature.tool_failed', { kind: this.toolKind(event.name) })
    if (event.type === 'compacted') this.count('feature.compaction')
    if (event.type === 'mixing' && event.phase === 'proposing') this.count('feature.moa_turn')
    if (event.type === 'fallback') {
      this.count('feature.fallback', { from: telemetryProvider(event.from.providerId, this.settings.providers), to: telemetryProvider(event.to.providerId, this.settings.providers) })
      this.modelUsage(event.from, { errors: 1 })
    }
    if (event.type === 'turn_end' && event.reason === 'error') {
      const model = this.talkOf(sessionId)?.session.meta.model
      if (model) this.modelUsage(model, { errors: 1 })
      if (this.opts.online?.() === false) this.waitForNetwork(sessionId)
    }
    if (event.type === 'turn_end') {
      this.cancelPending(sessionId)
      this.lastTurnEnd.set(sessionId, event.reason)
      const next = this.nextModel.get(sessionId)
      if (next) this.whenIdle(sessionId, () => this.nextModel.delete(sessionId) && this.switchModel(sessionId, next))
      if (sessionId === this.mainId && !this.watched(sessionId)) this.unreadMain = true
      // Work cut off by the network goes on once it's back, and reports then.
      const teller = this.offline.has(sessionId) ? undefined : this.reportTo.get(sessionId)
      if (teller) {
        this.reportTo.delete(sessionId)
        void this.afterWork(sessionId, teller, event.reason)
      }
      this.looked(sessionId, event.reason)
      // Automation runs tell you about themselves once they end (or not), as each automation says.
      const automationRun = !!this.automations.runs.bySession(sessionId)?.automationId
      if (!this.watched(sessionId) && !automationRun && !this.reportTo.has(sessionId) && !teller) {
        const session = this.talkOf(sessionId)?.session
        const body = tm(({ done: 'main.notify.done', error: 'main.notify.error', aborted: 'main.notify.aborted', max_steps: 'main.notify.maxSteps', budget: 'main.notify.budget', repeating: 'main.notify.repeating' } as const)[event.reason])
        const kind = event.reason === 'done' ? 'finished' : 'failed'
        const bot = session && !session.meta.gateway ? activeBot(this.settings, session.meta.botId) : undefined
        if (bot) {
          // A bot's reply: an unread dot on its row, and a notification with the reply unless muted.
          if (event.reason !== 'aborted') this.unreadBots.add(bot.id)
          if (!bot.muted && !this.settings.botOptions.muted) this.notify({ sessionId, kind, title: bot.name, body: (event.reason === 'done' && chatPreview(session!.messages, 160)) || body })
        } else if (session?.meta.main) this.notify({ sessionId, kind, title: appName(), body: (event.reason === 'done' && chatPreview(session.messages, 160)) || body })
        else this.notify({ sessionId, kind, title: session?.meta.title ?? tm('main.notify.untitled'), body })
      }
    }
    // Titles, session lists and running indicators change at these points.
    if (event.type === 'turn_start' || event.type === 'turn_end' || (event.type === 'message' && event.index === 0)) this.pushState()
    // Compaction rewrites history; resync the renderer's copy.
    if (event.type === 'compacted' || event.type === 'title' || event.type === 'memory') this.pushState()
  }

  private cancelPending(sessionId?: string) {
    for (const [key, p] of this.pending) {
      if (sessionId && p.sessionId !== sessionId) continue
      this.pending.delete(key)
      p.resolve({ type: 'deny', feedback: 'Cancelled.' })
      this.send({ type: 'permission_cancelled', sessionId: p.sessionId, callId: key.slice(p.sessionId.length + 1) })
    }
    for (const [key, q] of this.questions) {
      if (sessionId && q.sessionId !== sessionId) continue
      this.questions.delete(key)
      q.resolve('')
    }
  }

  async openSession(id: string): Promise<AppState> {
    if (this.lobbies.has(id) || this.index?.get(id)?.lobbyId) return this.showLobby(id)
    const session = this.talkOf(id)?.session ?? this.store.load(id)
    if (!session) throw new AppError('main.error.chatNotFound')
    if (session.meta.lobbyId) return this.showLobby(id, session)
    // Background work shows in the chat it belongs to, and a run that tells its result in the main chat goes on there.
    if (session.meta.work || (session.meta.auto && this.talkOf(id)?.running)) return this.openSession(this.shownIn(session.meta))
    this.activate(session)
    if (session.meta.main) this.unreadMain = false
    // A chat in another folder switches folders (and that folder's extensions).
    await this.enterFolder(session.meta.cwd)
    const botId = session.meta.botId
    if (botId) this.unreadBots.delete(botId)
    return this.state()
  }

  // ---------- bot chats ----------

  /** A chat that belongs in the Bots tab (not the Sessions list). Gateway chats stay with the sessions. */
  private inBotsTab(meta: SessionMeta): boolean {
    return !meta.gateway && isBotChat(this.settings, meta)
  }

  /** Bot chats: the saved ones plus fresh ones not saved yet (a new conversation before its first message). */
  private botMetas(): SessionMeta[] {
    const saved = this.sessionMetas().filter((m) => m.botId && !m.gateway)
    const ids = new Set(saved.map((m) => m.id))
    const fresh = [...this.agents.values()].map((r) => r.agent.session.meta).filter((m) => m.botId && !m.gateway && !ids.has(m.id) && !this.removed.has(m.id))
    return [...saved, ...fresh]
  }

  /** Opens a bot's ongoing chat (its most recent), or starts its first. */
  async openBot(botId: string): Promise<AppState> {
    if (!chatBot(this.settings, botId)) throw new AppError('main.error.botGone')
    const latest = latestBotThread(this.botMetas(), botId)
    if (latest) return this.openSession(latest.id)
    return this.newBotThread(botId)
  }

  /** A fresh chat with a bot, in its own folder when it has one, else the folder on screen. */
  async newBotThread(botId: string): Promise<AppState> {
    const bot = activeBot(this.settings, botId)
    if (!bot) throw new AppError(chatBot(this.settings, botId) ? 'main.error.botOff' : 'main.error.botGone')
    const dir = bot.cwd && fs.existsSync(bot.cwd) ? bot.cwd : (this.workspace ?? this.botHome())
    if (!dir) throw new AppError('main.error.botNeedsFolder')
    this.unreadBots.delete(botId)
    return this.createSession(dir, botId)
  }

  private botRows(): BotRow[] {
    const bots = shownBots(this.settings)
    if (!bots.length) return []
    const metas = this.botMetas()
    const running = new Set([...this.agents.entries()].filter(([, r]) => r.agent.running).map(([id]) => id))
    const awaiting = new Set([...this.pending.values(), ...this.questions.values()].map((p) => p.sessionId))
    return bots.map((b) => {
      const threads = botThreads(metas, b.id)
      return {
        id: b.id,
        threads: threads.map((m) => ({ id: m.id, title: m.title, updatedAt: m.updatedAt, preview: m.preview ?? '' })),
        unread: this.unreadBots.has(b.id),
        running: threads.some((m) => running.has(m.id)),
        awaiting: threads.some((m) => awaiting.has(m.id)),
      }
    })
  }

  /** Without coding there are no project folders: bots without their own folder work in one inside the data folder. */
  private botHome(): string | null {
    if (EDITION.features.coding) return null
    const dir = path.join(this.dataDir, 'home')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  /** A new chat in `cwd` (or the current folder), with `botId`'s persona, model and mode when given. */
  async createSession(cwd?: string, botId?: string): Promise<AppState> {
    const dir = cwd ?? this.currentWorkDir()
    // Beside a chat with no project, a new one has none either.
    if (!dir && !botId) return this.newProjectChat(null)
    if (!dir) throw new AppError('main.error.openFolder')
    const bot = botId ? activeBot(this.settings, botId) : undefined
    if (botId && !bot) throw new AppError('main.error.botOffSettings')
    const { model } = chatDefaults(this.settings, botId, { model: this.plainModel(), mode: this.mode })
    const folder = await this.enterFolder(dir)
    if (cwd && !bot) this.ensureProject(folder)
    this.activate(newSession(folder, model, { botId: bot?.id, projectId: bot ? undefined : (this.projectFor(folder)?.id ?? this.currentProject()?.id) }))
    return this.state()
  }

  /** A new plain chat keeps the model of the chat on screen, unless that one's model came from its bot. */
  private plainModel(): ModelRef {
    const meta = this.talkOf(this.activeId)?.session.meta
    return meta && !activeBot(this.settings, meta.botId)?.model ? meta.model : this.settings.models.default
  }

  /** The project of the chat on screen. */
  private currentProject(): Project | undefined {
    const meta = this.shown?.meta
    return meta && !meta.lobbyId ? this.projectOf(meta) : undefined
  }

  /** Where a new chat beside the one on screen runs: its project's folder now, which may have changed since. */
  private currentWorkDir(): string | undefined {
    const p = this.currentProject()
    return p && this.workDir(p)
  }

  private discard(id: string) {
    const lobby = this.lobbies.get(id)
    lobby?.stop()
    this.lobbies.delete(id)
    const r = this.agents.get(id)
    this.removed.add(id)
    this.livePreviews.forget(id)
    this.cancelPending(id)
    this.dropExternal(id)
    r?.agent.dispose()
    this.agents.delete(id)
    this.offline.delete(id)
    this.nextModel.delete(id)
    this.index?.delete(id)
  }

  removeSession(id: string): AppState {
    // The main chat is emptied, never deleted.
    if (this.index?.get(id)?.main || id === this.mainId) throw new AppError('main.error.chatNotFound')
    const model = this.plainModel()
    const projectId = this.currentProject()?.id
    for (const w of [id, ...this.workMetas(id).map((m) => m.id)]) {
      this.discard(w)
      this.store.delete(w)
    }
    if (this.activeId === id) {
      this.activeId = null
      if (this.workspace) this.activate(newSession(this.workspace, model, { projectId }))
    }
    return this.state()
  }

  removeAllSessions(): AppState {
    const model = this.plainModel()
    for (const id of [...this.agents.keys(), ...this.lobbies.keys(), ...this.externals.keys()]) this.discard(id)
    this.store.deleteAll()
    this.index = null
    this.activeId = null
    this.mainId = null
    this.unreadMain = false
    this.mainArchive.clear()
    if (this.workspace === this.mainDir()) this.activate(this.mainSession())
    else if (this.workspace) this.activate(newSession(this.workspace, model))
    return this.state()
  }

  // ---------- chats other programs run ----------

  private programs: { at: number; list: ProgramInfo[] } | null = null

  /** The programs Nino can be the window for, and whether each is on this computer (looked up every few seconds at most). */
  private programList(): ProgramInfo[] {
    if (!this.programs || Date.now() - this.programs.at > 3000)
      this.programs = {
        at: Date.now(),
        list: [...ACP_PROGRAMS, ...TERMINAL_PROGRAMS].map((p) => ({ id: p.id, name: p.name, maker: p.maker, installUrl: p.installUrl, command: p.command, runs: acpProgram(p.id) ? ('chat' as const) : ('terminal' as const), found: !!findProgram(p.command) })),
      }
    return this.programs.list
  }

  /** Looks for the programs again, after installing one. */
  findPrograms(): AppState {
    this.programs = null
    return this.state()
  }

  /** Programs of idle chats off screen end; their chats open again where they were. */
  private pruneExternals() {
    for (const [id, x] of this.externals) if (id !== this.activeId && !this.atWork(id) && !x.chat.engaged && !this.toLookOver.get(id)?.length && !this.awaiting(id)) this.dropExternal(id, true)
  }

  private dropExternal(id: string, host = true) {
    const x = this.externals.get(id)
    if (!x) return
    this.externals.delete(id)
    x.close()
    x.chat.dispose()
    if (host) x.host.agent.dispose()
  }

  private createExternal(session: Session, host: Running): External {
    const id = session.meta.id
    const program = acpProgram(session.meta.model.providerId)!
    const lent = () => host.agent.lent(LENT_TOOLS)
    const x: External = {
      host,
      close: () => {},
      chat: new AcpChat({
        session,
        program,
        find: () => findProgram(program.command),
        version: this.version,
        permissions: host.permissions,
        weigh: (what, signal, by) => host.agent.weigh(what, signal, by),
        background: () => host.agent.background(program.name, lent()),
        tools: {
          names: () => lent().map((t) => t.name),
          server: async (can) => {
            x.close()
            if (!lent().length) return null
            const { entry, close } = await this.lender.open({ list: lent, call: async (callId, name, input, signal) => {
              const result = await host.agent.lend(callId, name, input, signal)
              if (result.display) x.chat.showResult(name, result.display)
              return result
            } }, can)
            x.close = close
            return entry
          },
        },
        ...(program.id === 'antigravity' && { picture: (conversation: string, since: number) => this.programPicture(session.meta, conversation, since) }),
        onSave: (s) => this.saveChat(s),
        onView: () => {
          const now = this.externals.get(id)?.chat
          if (now) this.plans.get(program.id)?.learn(now.view())
          this.pushStateSoon()
        },
        onEvent: (event) => this.onAgentEvent(id, event),
        onUsage: (modelId, u) => {
          const apiCost = u && planCost(modelId, u)
          this.usage.record({
            ts: Date.now(),
            sessionId: id,
            providerId: program.id,
            modelId: modelId || program.name,
            promptTokens: u?.promptTokens ?? 0,
            completionTokens: u?.completionTokens ?? 0,
            cachedTokens: u?.cachedTokens ?? 0,
            cost: null,
            ...(apiCost != null && { apiCost }),
          })
          this.pushStateSoon()
        },
        askPermission: (request) => this.askPermission(session, request),
      }),
    }
    return x
  }

  // ---------- plans (Settings › Models › Plans and accounts) ----------

  private plan(id: string): AcpPlan {
    const p = this.plans.get(id)
    if (!p) throw new AppError('main.error.chatNotFound')
    return p
  }

  /** A plan with its models' prices on the API, and what went through it. */
  private planView(id: string) {
    const view = this.plans.get(id)!.view()
    const models = view.models.map((m) => {
      const apiPricing = planPricing(m.id)
      return apiPricing ? { ...m, apiPricing } : m
    })
    return { ...view, models, usage: this.usage.forProvider(id, 30) }
  }

  /** Looks whether a plan's program is signed in, and signs in when it isn't: with its only way, or the one you pick next. */
  async connectPlan(id: string): Promise<AppState> {
    this.programs = null
    const plan = this.plan(id)
    await plan.check()
    const { state, signIns } = plan.view()
    if (state === 'signIn' && signIns.length === 1) return this.signInPlan(id, signIns[0].id)
    return this.planChanged(id)
  }

  async signInPlan(id: string, methodId: string): Promise<AppState> {
    const wait = this.plan(id).signIn(methodId)
    this.pushState() // shows "Waiting for the browser…"
    await wait
    return this.planChanged(id)
  }

  cancelPlan(id: string): AppState {
    this.plan(id).cancel()
    return this.state()
  }

  async signOutPlan(id: string): Promise<AppState> {
    await this.plan(id).signOut()
    // Its chats ask for the sign-in again when they go on.
    for (const [chat, x] of this.externals) if (x.chat.view().program === id && !x.chat.running) x.chat.dispose(), chat === this.activeId && void x.chat.start()
    return this.state()
  }

  /** A first plan is also what chats without a model of their own use. */
  private async planChanged(id: string): Promise<AppState> {
    const { state, models } = this.plan(id).view()
    if (state === 'connected' && models[0]) {
      const ref = { providerId: id, modelId: models[0].id }
      if (!this.isReady(this.settings.models.default.providerId)) {
        this.settings = { ...this.settings, models: { ...this.settings.models, default: ref } }
        this.saveSettings()
      }
      const shown = this.talkOf(this.activeId)?.session
      if (shown && !shown.messages.length && !this.isReady(shown.meta.model.providerId)) return this.setModel(this.settings.models.default)
    }
    return this.state()
  }

  /** The chat on screen's program: runs one of its own sign-ins. */
  signInExternal(methodId: string): AppState {
    void this.external?.signIn(methodId)
    return this.state()
  }

  /** Changes one of the program's own settings (model, thinking, mode) for the chat on screen. */
  async setExternalOption(id: string, value: string): Promise<AppState> {
    await this.external?.setOption(id, value)
    return this.state()
  }

  /** Tries to start the chat's program again. */
  async retryExternal(): Promise<AppState> {
    this.programs = null
    await this.external?.start()
    return this.state()
  }

  // ---------- lobbies ----------

  /** A lobby's transcripts, newest first: saved ones plus an open one not saved yet. */
  private lobbyMetas(lobbyId: string): SessionMeta[] {
    const saved = this.sessionMetas().filter((m) => m.lobbyId === lobbyId && !this.removed.has(m.id))
    const ids = new Set(saved.map((m) => m.id))
    const fresh = [...this.lobbies.values()].map((l) => l.session.meta).filter((m) => m.lobbyId === lobbyId && !ids.has(m.id) && !this.removed.has(m.id))
    return [...fresh, ...saved].sort((a, b) => b.updatedAt - a.updatedAt)
  }

  /** Opens a lobby's ongoing group chat (its latest transcript), or starts one. */
  async openLobby(lobbyId: string): Promise<AppState> {
    const lobby = shownLobbies(this.settings).find((l) => l.id === lobbyId)
    if (!lobby) throw new AppError('main.error.lobbyGone')
    const latest = this.lobbyMetas(lobbyId)[0]
    if (latest) return this.showLobby(latest.id)
    const first = lobbySpeakers(this.settings, lobby)[0]
    // Lobbies use no tools, so the folder only matters for where the transcript says it lives.
    const session = newSession(this.workspace ?? this.dataDir, first?.model ?? this.settings.models.default, { lobbyId })
    session.meta.title = lobby.name
    this.lobbies.set(session.meta.id, this.createLobby(session))
    return this.showLobby(session.meta.id)
  }

  /** Puts a lobby transcript on screen, loading it if needed. */
  private showLobby(id: string, loaded?: Session): AppState {
    if (!this.lobbies.has(id)) {
      const s = loaded ?? this.store.load(id)
      if (!s?.meta.lobbyId) throw new AppError('main.error.chatNotFound')
      this.lobbies.set(id, this.createLobby(s))
    }
    this.activeId = id
    const lobbyId = this.lobbies.get(id)!.session.meta.lobbyId!
    this.unreadLobbies.delete(lobbyId)
    // Idle lobbies off screen are dropped; their transcripts are saved.
    for (const [other, l] of this.lobbies) if (other !== id && !l.running) this.lobbies.delete(other)
    // Warm the members' model lists so context sizes and prices are known.
    const conf = this.lobbies.get(id)!.lobby
    for (const m of conf ? lobbySpeakers(this.settings, conf) : []) {
      const ref = m.model ?? this.settings.models.default
      if (this.registry.has(ref.providerId)) this.registry.models(ref.providerId).catch(() => {})
    }
    return this.state()
  }

  private createLobby(session: Session): LobbyChat {
    const id = session.meta.id
    return new LobbyChat({
      session,
      settings: this.settings,
      registry: this.registry,
      usage: this.usage,
      onSave: (s) => {
        if (!s.messages.length || this.removed.has(id)) return
        s.meta.preview = this.lobbyPreview(s)
        this.store.save(s)
        this.index?.set(id, { ...s.meta })
      },
      onEvent: (event) => this.onLobbyEvent(id, event),
    })
  }

  /** One line of the last thing said in a lobby, with who said it. */
  private lobbyPreview(s: Session): string {
    const last = s.messages.findLast((m) => (m.role === 'user' && !m.synthetic) || (m.role === 'assistant' && m.content.trim()))
    const line = chatPreview(last ? [last] : [], 100)
    if (!line) return ''
    if (last?.role === 'assistant' && last.speaker) {
      const name = this.settings.bots.find((b) => b.id === last.speaker!.id)?.name.trim() || last.speaker.name
      return `${name}: ${line}`
    }
    return `You: ${line}`
  }

  private onLobbyEvent(sessionId: string, event: AgentEvent) {
    if (this.removed.has(sessionId)) return
    this.send({ type: 'agent', sessionId, event: this.lightEvent(event) })
    try {
      this.logAgentEvent(sessionId, event)
    } catch {
      /* logging never breaks a chat */
    }
    if (event.type === 'fallback') this.modelUsage(event.from, { errors: 1 })
    if (event.type === 'turn_end' && sessionId !== this.activeId && event.reason !== 'aborted') {
      const lobby = this.lobbies.get(sessionId)
      const conf = lobby?.lobby
      if (lobby && conf) {
        this.unreadLobbies.add(conf.id)
        // Quiet when every member is muted, or all bots are.
        const members = lobbyBots(this.settings, conf)
        const muted = this.settings.botOptions.muted || (members.length > 0 && members.every((b) => b.muted))
        const body = event.reason === 'done' ? this.lobbyPreview(lobby.session) || tm('main.notify.newReplies') : tm('main.notify.error')
        if (!muted) this.notify({ sessionId, kind: event.reason === 'done' ? 'finished' : 'failed', title: conf.name, body: body.slice(0, 160) })
      }
    }
    if (event.type === 'turn_start' || event.type === 'turn_end' || (event.type === 'message' && event.index === 0)) this.pushState()
  }

  /** Sends to a lobby. Speaking while the bots talk interrupts them: the reply streaming now stops first. */
  private async sendToLobby(lobby: LobbyChat, text: string): Promise<void> {
    if (!shownLobbies(this.settings).some((l) => l.id === lobby.session.meta.lobbyId)) throw new AppError('main.error.lobbyGone')
    if (lobby.running) {
      lobby.stop()
      await lobby.idle()
    }
    this.count('feature.chat_sent', { bot: true })
    this.chatsSentIn.add(lobby.session.meta.id)
    await lobby.send(text)
  }

  /** More rounds of the bots on screen talking among themselves. */
  async keepTalking(): Promise<void> {
    const lobby = this.lobby
    if (!lobby) throw new AppError('main.error.openLobby')
    if (lobby.running) return
    await lobby.keepTalking()
  }

  /** Lobby settings changed: open transcripts follow, and a deleted lobby's transcripts go with it. */
  private lobbiesChanged(prev: Settings) {
    for (const l of this.lobbies.values()) l.updateSettings(this.settings)
    const gone = prev.lobbies.filter((l) => !this.settings.lobbies.some((n) => n.id === l.id)).map((l) => l.id)
    if (!gone.length) return
    for (const meta of this.sessionMetas()) if (meta.lobbyId && gone.includes(meta.lobbyId)) this.dropLobbySession(meta.id)
    for (const [id, l] of [...this.lobbies]) if (gone.includes(l.session.meta.lobbyId!)) this.dropLobbySession(id)
    for (const id of gone) this.unreadLobbies.delete(id)
  }

  private dropLobbySession(id: string) {
    this.discard(id)
    this.store.delete(id)
    if (this.activeId === id) {
      this.activeId = null
      if (this.workspace) this.activate(newSession(this.workspace, this.settings.models.default))
    }
  }

  private lobbyRows(): LobbyRow[] {
    return shownLobbies(this.settings).map((l) => {
      const latest = this.lobbyMetas(l.id)[0]
      return {
        id: l.id,
        sessionId: latest?.id ?? null,
        preview: latest?.preview ?? '',
        updatedAt: latest?.updatedAt ?? 0,
        unread: this.unreadLobbies.has(l.id),
        running: !!latest && !!this.lobbies.get(latest.id)?.running,
      }
    })
  }

  // ---------- agent ----------

  /** The chat on screen, after checking its model can take a request. */
  private readyTalk(talk = this.talkOf(this.activeId)): Talk {
    if (!talk) throw new AppError('main.error.openFolder')
    // A plan's program says itself what it needs (see `runOn`).
    if (talk instanceof AcpChat) return talk
    // Check before the prompt is posted, so a missing key never leaves an orphaned message.
    const { providerId } = talk.model
    const config = this.settings.providers.find((p) => p.id === providerId)
    if (!config) throw new AppError('main.error.providerGone', { id: providerId })
    if (!config.enabled) throw new AppError('main.error.providerOff', { name: config.name })
    if (!this.isReady(providerId)) throw new AppError('main.error.needsKey', { name: config.name })
    return talk
  }

  async retry(): Promise<void> {
    const talk = this.readyTalk()
    this.offline.delete(talk.session.meta.id)
    await talk.retry()
  }

  async editMessage(index: number, text: string, revert: boolean): Promise<void> {
    const agent = this.readyTalk()
    if (revert) this.count('feature.checkpoint_revert', { scope: 'edit' })
    this.chatsSentIn.add(agent.session.meta.id)
    await agent.editAndResend(index, expandSlashCommand(text, this.commandsOf(this.ext)) ?? text, { revert })
  }

  revert(at: number, file?: string): AppState {
    const talk = this.talkOf(this.activeId)
    if (talk) this.count('feature.checkpoint_revert', { scope: file ? 'file' : 'all' })
    talk?.revert(at, file)
    return this.state()
  }

  /**
   * Reverts every file a turn changed (the latest turn that has changes when `at` is left out), in
   * the chat on screen. Returns the files put back, relative to the chat's folder.
   */
  undo(at?: number): UndoResult {
    const agent = this.talkOf(this.activeId)
    if (!agent) throw new AppError('main.error.nothingToUndo')
    const checkpoints = agent.session.checkpoints ?? []
    if (agent.running) throw new AppError('main.error.undoWhileRunning')
    const cp = at === undefined ? checkpoints.filter((c) => Object.keys(c.files).length).sort((a, b) => b.at - a.at)[0] : checkpoints.find((c) => c.at === at)
    if (!cp) throw new AppError('main.error.nothingToUndo')
    this.count('feature.checkpoint_revert', { scope: at === undefined ? 'latest' : 'turn' })
    const cwd = agent.session.meta.cwd
    const restored = agent.revert(cp.at).map((f) => {
      const rel = path.relative(cwd, f)
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : f
    })
    return { state: this.state(), at: cp.at, restored }
  }

  answer(sessionId: string, callId: string, text: string): AppState {
    const key = `${sessionId}:${callId}`
    const q = this.questions.get(key)
    this.questions.delete(key)
    q?.resolve(text)
    return this.state()
  }

  async sendMessage(text: string, attachments: AttachmentInput[] = []): Promise<void> {
    if (this.lobby) return this.sendToLobby(this.lobby, text)
    await this.sendTo(this.readyTalk(), text, attachments)
  }

  /**
   * Sends to a chat, on screen or not. It always takes the message: a chat that waits for an answer
   * to its question gets this one, and one that is working answers beside the work.
   */
  private async sendTo(talk: Talk, text: string, attachments: AttachmentInput[] = []): Promise<void> {
    if (attachments.length > MAX_ATTACHMENTS) throw new AppError('main.error.tooManyAttachments', { count: MAX_ATTACHMENTS })
    const { id, botId } = talk.session.meta
    // Read everything first so one bad file fails the send without posting a half message.
    const files: FileAttachment[] = []
    const images: ImageAttachment[] = []
    for (const a of attachments) {
      if (a.text !== undefined) files.push({ name: a.name, text: a.text })
      else if (a.data && a.mediaType) images.push(imageFromData(a.name, a.mediaType, a.data))
      else if (a.path) {
        const loaded = loadAttachment(a.path)
        if (loaded.kind === 'image') images.push(loaded.image)
        // A plan's program opens files itself, so only their paths go along.
        else files.push(talk instanceof AcpChat ? { name: a.name, path: a.path, text: '' } : loaded.file)
      }
    }
    const question = [...this.questions.values()].find((q) => q.sessionId === id)
    if (question && text.trim() && !attachments.length) {
      this.answer(id, question.request.callId, text)
      return this.pushState()
    }
    const expanded = expandSlashCommand(text, this.commandsOf(this.ext)) ?? text
    this.count('feature.chat_sent', { bot: !!activeBot(this.settings, botId) })
    this.chatsSentIn.add(id)
    if (talk instanceof Agent && talk.running) return talk.interject(expanded, { files, images })
    await this.runOn(talk, expanded, { files, images })
  }

  /** The turn failed with no network: the message waits, and goes out once when the network is back. */
  private waitForNetwork(id: string) {
    this.offline.add(id)
    this.offlineTimer ??= setInterval(() => {
      if (this.offline.size && !this.opts.online?.()) return
      clearInterval(this.offlineTimer!)
      this.offlineTimer = null
      const ids = [...this.offline]
      this.offline.clear()
      for (const chat of ids) {
        const talk = this.talkOf(chat)
        if (talk && !talk.running) talk.retry().catch(() => {})
      }
      this.pushState()
    }, 3000)
  }

  /** Runs `then` once the chat's turn has wound down. */
  private whenIdle(id: string, then: () => void) {
    setTimeout(() => (this.talkOf(id)?.running ? this.whenIdle(id, then) : then()), 10)
  }

  // ---------- the main chat ----------

  private mainDir(): string {
    return path.join(this.dataDir, 'main').normalize('NFC')
  }

  /** The one chat that is always there: tied to no project, made the first time it's needed. */
  private mainSession(): Session {
    this.mainId ??= this.sessionMetas().find((m) => m.main)?.id ?? null
    const known = this.mainId ? (this.talkOf(this.mainId)?.session ?? this.store.load(this.mainId)) : null
    if (known) return known
    fs.mkdirSync(this.mainDir(), { recursive: true })
    const session = newSession(this.mainDir(), this.settings.models.default)
    session.meta.main = true
    session.meta.title = appName()
    this.mainId = session.meta.id
    this.saveChat(session)
    return session
  }

  async openMain(): Promise<AppState> {
    fs.mkdirSync(this.mainDir(), { recursive: true })
    return this.openSession(this.mainSession().meta.id)
  }

  private async mainTalk(): Promise<Talk> {
    const { id } = this.mainSession().meta
    fs.mkdirSync(this.mainDir(), { recursive: true })
    return this.openQuietly(id)
  }

  /** The chat is on screen, and the screen shows. */
  private watched(id: string): boolean {
    return this.opts.watching ? this.opts.watching(id) : id === this.activeId
  }

  /** The chat the window shows, if any. */
  get shownId(): string | null {
    return this.activeId
  }

  get mainChatId(): string {
    return this.mainSession().meta.id
  }

  /** The window came back: what it shows has been seen. */
  seen() {
    if (!this.unreadMain || this.activeId !== this.mainId) return
    this.unreadMain = false
    this.pushState()
  }

  /** Who a notification is from: in the main chat it's always the character, also for what works in its background. */
  private titleOf(meta: SessionMeta): string {
    return meta.main || this.isMains(meta) ? appName() : meta.title
  }

  /** Background work of the main chat, which the user only hears about from the character. */
  private isMains(meta: SessionMeta): boolean {
    return !!meta.work && meta.work.chat === this.mainId
  }

  /** Asks the main chat from the quick entry box. The reply comes as that chat's events. Resolves to why it couldn't go out, or null. */
  async askMain(text: string): Promise<string | null> {
    try {
      const talk = this.readyTalk(await this.mainTalk())
      const turn = this.sendTo(talk, text)
      turn.catch(() => {})
      await Promise.race([turn, new Promise((r) => setTimeout(r, 200))])
      return null
    } catch (e) {
      return (e as Error).message
    }
  }

  /** Something that arrives there by itself: a report, the morning brief. */
  private async addToMain(message: ChatMessage) {
    await this.addTo(this.mainSession().meta.id, message)
  }

  private async addTo(chat: string, message: ChatMessage) {
    const talk = await (chat === this.mainId ? this.mainTalk() : this.openQuietly(chat))
    talk.add(message)
    if (chat === this.mainId && !this.watched(chat)) this.unreadMain = true
    this.pushState()
  }

  /** Empties it. What was said stays readable under "Show earlier". */
  async clearMain(): Promise<AppState> {
    const talk = await this.mainTalk()
    const { session } = talk
    talk.stop()
    while (talk.running) await new Promise((r) => setTimeout(r, 20))
    this.mainArchive.add(session.messages)
    const { id } = session.meta
    this.dropExternal(id)
    this.agents.get(id)?.agent.dispose()
    this.agents.delete(id)
    const { acp: _acp, acpOptions: _options, preview: _preview, ended: _ended, ...meta } = session.meta
    const empty: Session = { meta, messages: [], todos: [] }
    this.saveChat(empty)
    if (this.activeId === id) this.activate(empty)
    return this.state()
  }

  /** Earlier messages of the main chat, a page at a time. */
  mainEarlier(skip: number) {
    return this.mainArchive.page(Math.max(0, Math.floor(Number(skip)) || 0))
  }

  // ---------- work in the background of a chat ----------

  /** Jobs whose check runs right now, with what stops it. */
  private readonly checking = new Map<string, { command: string; stop: AbortController }>()

  /** A turn runs in it, or it's a job whose check does. */
  private atWork(id: string): boolean {
    return !!this.talkOf(id)?.running || this.checking.has(id)
  }

  /** The jobs of one chat, or of all, newest first. */
  private workMetas(chat?: string): SessionMeta[] {
    const saved = this.sessionMetas()
    const ids = new Set(saved.map((m) => m.id))
    const fresh = this.talks().map((x) => x.session.meta).filter((m) => m.work && !ids.has(m.id) && !this.removed.has(m.id))
    return [...fresh, ...saved].filter((m) => m.work && (!chat || m.work.chat === chat))
  }

  /** The chat on screen that shows this one: itself, or for background work and an automation's run the chat that is told. */
  private shownIn(meta: SessionMeta): string {
    return meta.work?.chat ?? (meta.auto ? this.mainSession().meta.id : meta.id)
  }

  private works(): WorkView[] {
    const jobs = this.workMetas()
      .filter((m) => m.work!.chat === this.activeId || Date.now() - m.updatedAt < 7 * DAY_MS)
      .map((m) => ({
        id: m.id,
        chat: m.work!.chat,
        title: m.title,
        projectId: this.projectOf(m)?.id,
        startedAt: this.talkOf(m.id)?.session.turn?.at ?? m.createdAt,
        updatedAt: m.updatedAt,
        ended: m.ended,
        ...(m.work!.undone && { undone: true }),
        ...(this.checking.has(m.id) && { checking: this.checking.get(m.id)!.command }),
      }))
    return [...jobs, ...this.runsNow()]
  }

  /** Automations that run right now and tell their result in the main chat: they show there like its other work. */
  private runsNow(): WorkView[] {
    return this.automations.runs.list().flatMap((r) => {
      const talk = r.told && r.status === 'running' ? this.talkOf(r.sessionId) : undefined
      return talk?.running ? [{ id: r.sessionId, chat: this.mainSession().meta.id, title: r.name, startedAt: r.startedAt, updatedAt: r.startedAt, run: true }] : []
    })
  }

  private workHost(id: string): WorkHost {
    return {
      allowed: () => !!this.talkOf(id) && !this.removed.has(id),
      face: () => this.face,
      works: () => this.workMetas(id).map((m) => ({ id: m.id, title: m.title, running: this.atWork(m.id) })),
      start: (work) => this.startWork(id, work),
      message: (work, text) => this.messageWork(id, work, text),
      stop: (work) => this.stopWork(work),
      review: (work, file) => {
        const s = this.workMetas(id).some((m) => m.id === work) ? (this.talkOf(work)?.session ?? this.store.load(work)) : null
        return s && reviewText(s, file)
      },
    }
  }

  /** What a job says about itself. */
  private jobHost(meta: SessionMeta) {
    return {
      check: () => meta.work?.check,
      setCheck: (command: string) => {
        const { work } = meta
        if (!work) return
        if (work.check && work.check !== command) work.given ??= work.check
        work.check = command
      },
    }
  }

  /** More for a job, or for another chat, from the chat that started it. */
  private async messageWork(chat: string, id: string, text: string): Promise<void> {
    const talk = this.readyTalk(await this.openQuietly(id))
    const { work } = talk.session.meta
    if (work) {
      // Sent back after a look, without you: that ends somewhere.
      const alone = !!this.talkOf(chat)?.session.meta.owes
      if (alone && (work.sent ?? 0) >= MAX_SENT) throw new Error(`It was sent back ${MAX_SENT} times already. Tell the user where it stands instead.`)
      Object.assign(work, { open: true, sent: alone ? (work.sent ?? 0) + 1 : 0, tries: 0, went: 0, picked: 0, failure: undefined })
    }
    const rules = this.runningOf(id)?.permissions
    if (work && rules) work.mode = rules.mode
    this.reportTo.set(id, chat)
    if (talk instanceof Agent && talk.running) talk.interject(text)
    else void this.runOn(talk, text).catch((e: Error) => this.reportTo.delete(id) && void this.afterWork(id, chat, 'error', e.message))
  }

  // ---------- the live preview ----------

  /** A chat, or one of its jobs, shows a page. A job's waits behind a button: the window never changes by itself. */
  private showPreview(meta: SessionMeta, what: PreviewWhat, signal: AbortSignal) {
    const chat = meta.work?.chat ?? meta.id
    return this.livePreviews.show({ chat, from: meta.id, cwd: meta.cwd, what, open: chat === meta.id }, signal)
  }

  /** Starts what serves a page, by the rules that commands of that chat go by. */
  private async startServer(from: string, command: string, signal: AbortSignal): Promise<Job> {
    await this.openQuietly(from)
    const { agent } = this.runningOf(from)!
    const { content, isError } = await agent.lend(`preview-${Date.now()}`, 'bash', { command, run_in_background: true }, signal)
    const id = /\b(job\d+)\b/.exec(content)?.[1]
    const job = isError || !id ? undefined : agent.jobs.release(id)
    if (!job) throw new Error(content)
    return job
  }

  async openPreview(on: boolean): Promise<AppState> {
    if (this.activeId) await this.livePreviews.setOpen(this.activeId, on)
    return this.state()
  }

  /** From the card of a page that this chat showed. */
  async againPreview(what: PreviewWhat): Promise<AppState> {
    const meta = this.shown?.meta
    if (meta) await this.livePreviews.show({ chat: meta.id, from: meta.id, cwd: meta.cwd, what, open: true }, new AbortController().signal)
    return this.state()
  }

  async checkPreview(): Promise<AppState> {
    if (this.activeId) await this.livePreviews.check(this.activeId)
    return this.state()
  }

  /** What should change about a part of the page, as your next message in its chat. */
  async askPreview(text: string, pick: PreviewPick): Promise<void> {
    const view = this.livePreviews.view(this.activeId)
    if (!view || !text.trim()) return
    const work = view.work ? this.index?.get(view.work) : undefined
    const by = work && { name: PAIR[partnerOf(this.face)].name, title: work.title, id: work.id }
    const label = pick.label.replace(/\s+/g, ' ').slice(0, 60) || view.title
    await this.sendMessage(text.trim(), [
      { name: label, text: pickText(pick, by) },
      ...(pick.picture ? [{ name: `${label}.png`, mediaType: 'image/png', data: pick.picture }] : []),
    ])
  }

  /** Stops one job. The chat it belongs to goes on. */
  private stopWork(id: string): boolean {
    const talk = this.talkOf(id)
    this.offline.delete(id)
    const check = this.checking.get(id)
    if (check) {
      this.cancelPending(id)
      check.stop.abort(new Error('Interrupted by user'))
      return true
    }
    if (!talk?.running) return false
    this.cancelPending(id)
    talk.stop()
    return true
  }

  endWork(id: string): AppState {
    const meta = this.talkOf(id)?.session.meta ?? this.index?.get(id)
    if (meta?.work || meta?.auto) this.stopWork(id)
    return this.state()
  }

  /** What a job did so far, for its card. */
  readWork(id: string): WorkSteps | null {
    const s = this.talkOf(id)?.session ?? this.store.load(id)
    if (!s || !(isWork(s.meta) || s.meta.auto)) return null
    return { messages: s.messages, displays: s.displays ?? {}, denied: s.denied ?? [], checkpoints: s.checkpoints ?? [], cwd: s.meta.cwd }
  }

  /** Puts back every file a job changed, and tells its chat. */
  async undoWork(id: string): Promise<AppState> {
    const talk = await this.openQuietly(id)
    const { meta } = talk.session
    if (!meta.work) throw new AppError('main.error.nothingToUndo')
    if (this.atWork(id)) throw new AppError('main.error.undoWhileRunning')
    const turns = (talk.session.checkpoints ?? []).filter((c) => Object.keys(c.files).length).sort((a, b) => b.at - a.at)
    if (!turns.length) throw new AppError('main.error.nothingToUndo')
    const files = new Set(turns.flatMap((c) => talk.revert(c.at)))
    meta.work.undone = true
    this.saveChat(talk.session)
    await this.noteTo(meta.work.chat, `The user reverted the changes that the background job "${meta.title}" made: ${[...files].join(', ')}.`)
    return this.state()
  }

  /** Something a chat's model learns with your next message. Nothing shows. */
  private async noteTo(id: string, note: string) {
    const chat = (await this.openQuietly(id).catch(() => null))?.session
    if (!chat) return
    chat.pendingNote = [chat.pendingNote, note].filter(Boolean).join('\n')
    this.saveChat(chat)
  }

  private homeHost(id: string): HomeHost {
    return {
      ...this.workHost(id),
      allowed: () => id === this.mainId,
      projects: () => this.settings.projects.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, description: p.description, folder: p.folder })),
      board: () => this.board(),
      chats: () => this.plainChats(),
      load: (chat) => (chat === this.mainId ? null : (this.talkOf(chat)?.session ?? this.store.load(chat))),
      automations: () => {
        const next = new Map(this.scheduler.status().map((x) => [x.id, x.nextRun]))
        return this.settings.schedules.map((x) => ({ name: x.name, enabled: x.enabled, next: next.get(x.id) ?? null }))
      },
      mail: () => this.automations.accounts().map((a) => `${a.name} (${a.address})`),
    }
  }

  /** Work in the background of `chat`, on its model. From the main chat it may run in a project; otherwise it runs where the chat does. */
  private async startWork(chat: string, { title, instructions, projectId, check }: { title: string; instructions: string; projectId?: string | null; check?: string }): Promise<string> {
    const from = this.talkOf(chat)?.session.meta
    if (!from) throw new AppError('main.error.chatNotFound')
    if (this.workMetas(chat).filter((m) => this.atWork(m.id)).length >= MAX_WORKS) throw new Error(`${MAX_WORKS} jobs of this chat are running already. Wait until one ends.`)
    const program = acpProgram(from.model.providerId)
    if (program && this.workMetas().filter((m) => m.model.providerId === program.id && this.atWork(m.id)).length >= MAX_PROGRAM_WORKS) throw new Error(`${MAX_PROGRAM_WORKS} jobs run on this plan already, as many as it takes at once. Start this one when one of them has come back to you.`)
    const project = projectId ? this.getProject(projectId) : undefined
    const cwd = projectId === undefined ? from.cwd : project ? this.workDir(project) : this.looseDir()
    const own = await this.toolsFor(cwd.normalize('NFC'))
    const session = newSession(cwd.normalize('NFC'), from.model, { projectId: projectId === undefined ? from.projectId : project?.id })
    session.meta.title = title
    session.meta.work = { chat, open: true, ...(check && { check }) }
    const { id } = session.meta
    const talk = this.open(session, own)
    const by = this.runningOf(chat)?.permissions
    const rules = this.runningOf(id)?.permissions
    if (by && rules) (rules.setMode(by.mode), by.afk && rules.setAfk(true))
    if (rules) session.meta.work.mode = rules.mode
    this.reportTo.set(id, chat)
    void this.runOn(talk, instructions).catch((e: Error) => this.reportTo.delete(id) && void this.afterWork(id, chat, 'error', e.message))
    this.prune()
    this.pushState()
    return id
  }

  /** A job's turn ended: it goes on by itself, its check runs, or it goes back to the chat that started it. */
  private async afterWork(id: string, chat: string, reason: TurnEndReason, why?: string): Promise<void> {
    try {
      const session = this.talkOf(id)?.session ?? this.store.load(id)
      if (!session || this.removed.has(chat) || this.removed.has(id)) return
      const { work } = session.meta
      // Closing the app cut it off: it stays open, and is picked up when the app is back.
      if (this.closing) return
      if (!work) return await this.reportWork(id, chat, reason, why)
      if (reason === 'max_steps' && (work.went ?? 0) < MAX_WENT) {
        work.went = (work.went ?? 0) + 1
        return await this.goOn(id, chat, goOnMessage())
      }
      let check: { command: string; ok: boolean; output: string; tries: number } | undefined
      if (reason === 'done' && work.check) {
        const ran = await this.runCheck(id, work.check)
        if (this.closing) return
        if (ran === 'stopped') return await this.reportWork(id, chat, 'aborted')
        if (ran) {
          const again = !ran.ok && afterFailure(work, ran.output) === 'again'
          const message = checkMessage(work.check, ran.ok, ran.output)
          if (again) return await this.goOn(id, chat, message)
          ;(await this.openQuietly(id)).add(message)
          check = { command: work.check, ...ran, tries: work.tries ?? 0 }
        }
      }
      await this.reportWork(id, chat, reason, why, check, reason === 'done' && !!work.check && !check)
    } catch (e) {
      log.warn('agent', `A job could not go on: ${(e as Error).message}`)
      await this.reportWork(id, chat, 'error', (e as Error).message)
    }
  }

  /** Lets a job go on with something the app has to say to it. */
  private async goOn(id: string, chat: string, message: ChatMessage) {
    const talk = this.readyTalk(await this.openQuietly(id))
    this.reportTo.set(id, chat)
    const end = await talk.wake(message)
    // A plan's program that didn't start: no turn ran, so none ended.
    if (end === null && talk instanceof AcpChat && this.reportTo.delete(id)) throw new AppError('main.error.programNotReady', { name: acpProgram(talk.view().program)!.name })
  }

  /** Runs a job's check in its folder, by the rules its own commands run by. Null when it wasn't allowed to run. */
  private async runCheck(id: string, command: string): Promise<{ ok: boolean; output: string } | 'stopped' | null> {
    await this.openQuietly(id)
    const { agent } = this.runningOf(id)!
    if (!agent.lent(new Set(['bash'])).some((t) => t.name === 'bash')) return null
    const stop = new AbortController()
    this.checking.set(id, { command, stop })
    this.pushState()
    try {
      const { denied, content, isError } = await agent.lend(`check-${Date.now()}`, 'bash', { command, timeout_sec: CHECK_SEC }, stop.signal)
      if (stop.signal.aborted) return 'stopped'
      return denied ? null : { ok: !isError, output: content }
    } finally {
      this.checking.delete(id)
      this.pushState()
    }
  }

  /** Brings a job that ended back to the chat that started it, which looks it over before you hear of it. */
  private async reportWork(id: string, chat: string, reason: TurnEndReason, why?: string, check?: { command: string; ok: boolean; output: string; tries: number }, refused = false) {
    try {
      const session = this.talkOf(id)?.session ?? this.store.load(id)
      if (!session || this.removed.has(chat)) return
      const last = [...session.messages].reverse().find((m) => m.role === 'assistant' && m.content.trim())?.content.trim() ?? ''
      const stopped = tm(({ done: 'main.notify.done', error: 'main.notify.error', aborted: 'main.notify.aborted', max_steps: 'main.notify.maxSteps', budget: 'main.notify.budget', repeating: 'main.notify.repeating' } as const)[reason])
      const ok = reason === 'done' && check?.ok !== false
      const report = (reason === 'done' ? last : [why ?? stopped, last].filter(Boolean).join('\n\n')).slice(0, 8000)
      const { title, work } = session.meta
      const changes = work ? jobChanges(session) : []
      const files = changes.filter((c) => !c.shell).length
      const home = chat === this.mainId
      if (work) {
        delete work.open
        this.saveChat(session)
      }
      // You stopped it yourself: nothing to tell. The main chat only knows it with your next message.
      if (home && reason === 'aborted') return await this.noteTo(chat, `The user stopped the work "${title}" before it was finished.${files ? ` It had changed ${files} file${files === 1 ? '' : 's'}.` : ''}`)
      const said = { sessionId: id, title, ok, report, ...(files && { files }), ...(reason === 'aborted' && { stopped: true }) }
      // A model that just failed, or has no budget left, can't look it over either.
      if (work && reason !== 'aborted' && reason !== 'error' && reason !== 'budget') {
        const asked = session.messages.find((m) => m.role === 'user')?.content ?? ''
        const by = PAIR[partnerOf(this.face)].name
        const instead = check && work.given && work.given !== check.command ? work.given : undefined
        const message = lookOverMessage(said, { by, asked: String(asked), changes, check: check && { ...check, ...(instead && { instead }) }, refused, ...(reason !== 'done' && { why: why ?? stopped }), sent: work.sent ?? 0, quiet: home })
        if (await this.lookOver(chat, message)) return
      }
      await this.addTo(chat, workMessage(said, home))
      if (!this.watched(chat) && reason !== 'aborted') this.notify({ sessionId: chat, kind: ok ? 'finished' : 'failed', title: home ? appName() : title, body: (ok && chatPreview(session.messages, 160)) || stopped })
    } catch (e) {
      log.warn('agent', `A report did not reach its chat: ${(e as Error).message}`)
    } finally {
      // What it left running goes too; the page it shows is looked after by the preview.
      if (this.index?.get(id)?.work) this.runningOf(id)?.agent.jobs.killAll()
      // A plan's program is only kept open for work.
      this.pruneExternals()
    }
  }

  /** The chat's own turn about a job that is done. False when the chat can't take one, so the report has to go to you as it is. */
  private async lookOver(chat: string, message: ChatMessage): Promise<boolean> {
    let talk: Talk
    try {
      talk = this.readyTalk(await (chat === this.mainId ? this.mainTalk() : this.openQuietly(chat)))
    } catch {
      return false
    }
    const { meta } = talk.session
    meta.owes = true
    this.toLookOver.set(chat, [...(this.toLookOver.get(chat) ?? []), message])
    // It may wait behind a running turn, or for a plan's program to start.
    const failed = (e?: Error) => {
      if (e) log.warn('agent', `Work was not looked over: ${e.message}`)
      this.toLookOver.set(chat, (this.toLookOver.get(chat) ?? []).filter((m) => m !== message))
      delete meta.owes
      if (message.role === 'user' && message.work) return this.addTo(chat, told(message))
    }
    void talk.wake(message).then((reason) => (reason === null && talk instanceof AcpChat ? failed() : undefined), failed)
    return true
  }

  /** Jobs that are done and that a chat has still to look over, until the turn that does has ended. */
  private readonly toLookOver = new Map<string, ChatMessage[]>()

  /** A turn ended in a chat that had a job to look over. When it got nowhere, you get the job's own report. */
  private looked(id: string, reason: TurnEndReason) {
    const waiting = this.toLookOver.get(id)
    const session = this.talkOf(id)?.session
    if (!waiting?.length || !session || this.closing || this.offline.has(id)) return
    // One that came too late for this turn gets the next.
    const left = waiting.filter((w) => !session.messages.some((m) => m.content === w.content))
    if (left.length === waiting.length) return
    this.toLookOver.set(id, left)
    if (!left.length) delete session.meta.owes
    if (reason !== 'done') {
      const answered = session.messages.findLastIndex((m) => m.role === 'assistant' && !m.toolCalls?.length && !!m.content.trim() && !m.content.endsWith('[interrupted]'))
      const from = session.messages.findIndex((m, i) => i > answered && told(m) !== m)
      if (from >= 0) {
        for (let i = from; i < session.messages.length; i++) session.messages[i] = told(session.messages[i])
        for (let i = from; i < session.messages.length; i++) this.send({ type: 'agent', sessionId: id, event: { type: 'message', message: this.previews.light(session.messages[i]), index: i } })
      }
    }
    this.saveChat(session)
  }

  /** Jobs that closing the app (or a crash) cut off go on where they stopped, and so do looks at finished ones. */
  async pickUp(): Promise<void> {
    for (const m of this.workMetas()) {
      const { work } = m
      if (!work?.open || work.undone || this.atWork(m.id)) continue
      const { chat } = work
      try {
        const talk = await this.openQuietly(m.id)
        const mine = talk.session.meta.work!
        if (Date.now() - m.updatedAt > PICK_UP_MS || (mine.picked ?? 0) >= MAX_PICKED) {
          await this.reportWork(m.id, chat, 'error', tm('main.notify.closed'))
          continue
        }
        mine.picked = (mine.picked ?? 0) + 1
        // The mode picked below the message box ends with the app; the job goes on in the one it was given.
        if (mine.mode) this.runningOf(m.id)?.permissions.setMode(mine.mode)
        // Its own part was done, and only the check or the report was missing.
        const done = talk.session.turn?.state === 'done'
        void (done ? this.afterWork(m.id, chat, 'done') : this.goOn(m.id, chat, pickUpMessage())).catch((e: Error) => void this.reportWork(m.id, chat, 'error', e.message))
      } catch (e) {
        log.warn('agent', `A job was not picked up: ${(e as Error).message}`)
      }
    }
    for (const m of this.sessionMetas().filter((x) => x.owes && !this.atWork(x.id)))
      if (!(await this.lookOver(m.id, pickUpMessage(true)))) log.info('agent', 'A finished job could not be looked over yet')
    this.pushState()
  }

  quickEntryTaken = false

  /** What the quick entry box shows. */
  quickState({ theme, dress }: Pick<QuickState, 'theme' | 'dress'>): QuickState {
    const { appearance, projects } = this.settings
    return {
      theme,
      dress,
      language: appearance.language,
      systemLanguages: systemLanguages(),
      platform: process.platform,
      nino: { show: appearance.nino.show, move: appearance.nino.move && appearance.motion, character: appearance.character },
      fontFamily: appearance.fontFamily,
      projects: projects.filter((p) => !p.archived).map(({ id, name }) => ({ id, name })),
      model: this.mainSession().meta.model.modelId.split('/').at(-1) ?? '',
    }
  }

  /** Chats at work and chats that wait for you, for the menu bar icon. */
  busy(): { working: number; waiting: number } {
    const { needsYou, working } = this.goingOn()
    return { working: working.length, waiting: needsYou.length }
  }

  /** The board with the main chat on it, which its own page leaves out. */
  private goingOn() {
    const board = this.board()
    const id = this.mainSession().meta.id
    const asks = [...this.pending.values()].some((p) => p.sessionId === id) ? 'approval' : [...this.questions.values()].some((p) => p.sessionId === id) ? 'question' : null
    const item = (state: 'approval' | 'question' | 'working') => ({ sessionId: id, title: appName(), state, at: Date.now() })
    const others = (list: typeof board.working) => list.filter((x) => x.sessionId !== id || x.workId || x.runId)
    return {
      needsYou: [...(asks ? [item(asks)] : []), ...others(board.needsYou)],
      working: [...(!asks && this.talkOf(id)?.running ? [item('working')] : []), ...others(board.working)],
    }
  }

  /** What the panel at the menu bar icon shows. */
  panelState(worn: Pick<PanelState, 'theme' | 'dress'>): PanelState {
    const { projects: _projects, model: _model, ...look } = this.quickState(worn)
    const times = this.settings.schedulesPaused ? [] : this.scheduler.status().flatMap((x) => (x.nextRun ? [{ id: x.id, at: x.nextRun }] : []))
    const soon = times.sort((a, b) => a.at - b.at)[0]
    const s = soon && this.settings.schedules.find((x) => x.id === soon.id)
    const { enabled, shortcut } = this.settings.app.quickEntry
    return { ...look, ...this.goingOn(), next: s ? { ...soon, name: s.name } : null, shortcut: enabled && !this.quickEntryTaken ? shortcut : null }
  }

  /** Starts a chat in a project from the quick entry box and shows it. Resolves to why it couldn't, or null once it runs. */
  async quickStart(text: string, projectId: string): Promise<string | null> {
    try {
      // Without a project it's for the main chat, and the window stays as it is.
      if (!this.settings.projects.some((p) => p.id === projectId)) return await this.askMain(text)
      const state = await this.newProjectChat(projectId)
      this.send({ type: 'state', state, show: true })
      const turn = this.sendMessage(text)
      // The turn goes on by itself; only what stops it from starting (no key, no folder) is told in the box.
      turn.catch(() => {})
      await Promise.race([turn, new Promise((r) => setTimeout(r, 200))])
      return null
    } catch (e) {
      return (e as Error).message
    }
  }

  /** Stops the chat shown in the window; other chats keep going. */
  stop() {
    if (!this.activeId) return
    this.cancelPending(this.activeId)
    this.talkOf(this.activeId)?.stop()
    this.lobby?.stop()
  }

  respond(sessionId: string, callId: string, answer: PermissionAnswer) {
    const key = `${sessionId}:${callId}`
    const p = this.pending.get(key)
    this.pending.delete(key)
    if (p) this.count('feature.approval', { outcome: answer?.type === 'deny' ? 'denied' : answer?.type === 'allowAlways' ? 'allowed_always' : 'allowed' })
    p?.resolve(answer)
    if (p) this.pushState()
  }

  async setModel(ref: ModelRef): Promise<AppState> {
    if (this.talkOf(this.activeId)) this.switchModel(this.activeId!, ref)
    if (!acpProgram(ref.providerId)) this.registry.models(ref.providerId).catch(() => {})
    const recent = pushRecent(this.settings.models.recent, ref)
    this.settings = { ...this.settings, models: { ...this.settings.models, recent } }
    this.saveSettings()
    return this.state()
  }

  /** Another model for an open chat. Between a plan and Nino's own models the chat stays the same; only what runs it changes, after a running turn. */
  private switchModel(id: string, ref: ModelRef) {
    const agent = this.agents.get(id)
    const x = this.externals.get(id)
    const talk = agent?.agent ?? x?.chat
    if (!talk) return
    const plan = acpProgram(ref.providerId)
    if (agent && !plan) {
      this.nextModel.delete(id)
      return agent.agent.setModel(ref)
    }
    if (talk.running) return void this.nextModel.set(id, ref)
    this.nextModel.delete(id)
    const { session } = talk
    if (x && plan && x.chat.view().program === plan.id) void x.chat.setModel(ref.modelId).catch(() => {})
    else {
      session.meta.model = ref
      if (x) this.dropExternal(id, false)
      else this.agents.delete(id)
      const host = agent ?? x!.host
      if (plan) this.externals.set(id, this.createExternal(session, host))
      else this.agents.set(id, host)
      if (id === this.activeId) void this.external?.start()
    }
    this.saveChat(session)
    this.pushStateSoon()
  }

  /** Mixture of Agents for the chat on screen; new chats follow `moa.enabled`. */
  setMoa(on: boolean): AppState {
    this.agent?.setMoa(!!on)
    return this.state()
  }

  /** Makes a downloaded local model the default for new chats and the chat on screen, and starts loading it. */
  /** Chooses a local model's context (null = automatic) and reloads it if it's running. */
  async setLocalContext(id: string, ctx: number | null) {
    const context = { ...this.settings.localModels.context }
    if (ctx == null) delete context[id]
    else if (Number.isInteger(ctx) && ctx >= 2048 && ctx <= 1_048_576) context[id] = ctx
    else throw new AppError('main.error.contextSize')
    this.settings = { ...this.settings, localModels: { ...this.settings.localModels, context } }
    this.saveSettings()
    this.local.contextChanged(id)
    // The picker shows each model's context, and compaction follows it.
    await this.registry.models(LOCAL_PROVIDER_ID, { refresh: true }).catch(() => [])
    this.pushState()
    return this.local.status()
  }

  async setLocalUnload(minutes: number | null) {
    const unloadAfterMin = minutes == null ? null : Math.min(1440, Math.max(1, Math.round(Number(minutes)) || 15))
    this.settings = { ...this.settings, localModels: { ...this.settings.localModels, unloadAfterMin } }
    this.saveSettings()
    return this.local.status()
  }

  async useLocalModel(id: string): Promise<AppState> {
    if (!this.local.hasModel(id)) throw new AppError('main.error.notDownloaded', { id })
    const ref = { providerId: LOCAL_PROVIDER_ID, modelId: id }
    if (!this.settings.providers.some((p) => p.id === LOCAL_PROVIDER_ID)) {
      this.settings = { ...this.settings, providers: upsertLocalProvider(this.settings.providers) }
      this.buildRegistry()
    }
    this.settings = { ...this.settings, models: { ...this.settings.models, default: ref } }
    this.count('feature.local_model')
    // Loading takes a while; chats wait for it through the provider.
    this.local.ensure(id).catch(() => {})
    return this.setModel(ref)
  }

  /**
   * Changes the mode of the chat on screen. In a plain chat it's the mode for every chat whose bot
   * doesn't set one; a bot with its own mode keeps the change to that chat.
   */
  setMode(mode: PermissionMode): AppState {
    const shown = this.runningOf(this.activeId)
    if (shown && (this.botMode(shown.agent) || shown.agent.session.meta.gateway)) {
      shown.permissions.setMode(mode)
      return this.state()
    }
    this.mode = mode
    for (const r of this.hosts()) {
      const { meta } = r.agent.session
      if (this.botMode(r.agent) || meta.gateway) continue
      r.permissions.setMode(mode)
      if (meta.work) meta.work.mode = mode
    }
    return this.state()
  }

  /** Why AFK mode can't be on for the chat on screen, or null when it can. */
  private afkBlocked(): AppState['afkBlocked'] {
    const r = this.activeId ? this.agents.get(this.activeId) : undefined
    if (!r) return 'chat'
    const meta = r.agent.session.meta
    if (meta.botId || meta.gateway || meta.lobbyId || this.unattended.has(meta.id) || this.automations.runs.bySession(meta.id)?.automationId) return 'chat'
    if (r.permissions.mode !== 'auto' || this.mode !== 'auto') return 'mode'
    return null
  }

  /** AFK mode for the chat on screen: kept only in memory, so closing the chat or quitting ends it. */
  setAfk(on: boolean, phrase?: string): AppState {
    const r = this.activeId ? this.agents.get(this.activeId) : undefined
    if (!on) {
      r?.permissions.setAfk(false)
      this.pushState()
      return this.state()
    }
    if (!isAfkPhrase(phrase)) throw new AppError('main.error.afkPhrase')
    const blocked = this.afkBlocked()
    if (blocked === 'chat' || !r) throw new AppError('main.error.afkChat')
    if (blocked === 'mode') throw new AppError('main.error.afkMode')
    r.permissions.setAfk(true)
    log.info('agent', 'AFK mode turned on', { session: r.agent.session.meta.id })
    this.pushState()
    return this.state()
  }

  private botMode(agent: Agent): PermissionMode | undefined {
    return activeBot(this.settings, agent.session.meta.botId)?.mode
  }

  // ---------- bots ----------

  private get botImageDir(): string {
    return path.join(this.dataDir, 'bots')
  }

  /** Copies a picture into `<data>/bots/` for a bot's avatar; the bot dialog saves the path. */
  importBotAvatar(file: string): { path: string; url: string } {
    const ext = path.extname(file).toLowerCase()
    if (!BOT_IMAGE_TYPES[ext]) throw new AppError('main.error.imageType')
    if (fs.statSync(file).size > MAX_AVATAR_BYTES) throw new AppError('main.error.imageSize')
    const dir = this.botImageDir
    fs.mkdirSync(dir, { recursive: true })
    // A new name each time, so the renderer never shows a cached old picture.
    const target = path.join(dir, `avatar-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${ext}`)
    fs.copyFileSync(file, target)
    return { path: target, url: this.avatarUrl(target) }
  }

  // ---------- media ----------

  /** Whether the page may show this file: a media file in an open folder, or one the Media tab made or was given. */
  mediaFileAllowed(file: string): boolean {
    if (!path.isAbsolute(file) || !isMediaFile(file)) return false
    if (this.media.owns(file)) return true
    return this.roots().some((root) => {
      const rel = path.relative(root, file)
      return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
    })
  }

  /** Copies a Media tab item into the open folder's media folder (Settings › Tools › Media). */
  mediaSaveToProject(id: string): string {
    if (!this.workspace) throw new AppError('main.error.mediaNoFolder')
    const folder = path.resolve(this.workspace, this.settings.media.folder || 'media')
    const rel = path.relative(this.workspace, folder)
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new AppError('main.error.mediaNoFolder')
    return this.media.copyTo(String(id), folder)
  }

  /** A chat model that can be asked directly, for what an account's tools want filled in. */
  private mediaBrain() {
    const { default: chosen, recent, favorites, title } = this.settings.models
    const ref = [chosen, ...recent, ...favorites, ...(title ? [title] : [])].find((r) => !acpProgram(r.providerId) && this.isReady(r.providerId))
    if (!ref) return null
    return {
      provider: this.registry.get(ref.providerId),
      model: ref.modelId,
      used: (u: Usage) => this.usage.record({ ts: Date.now(), sessionId: 'media', providerId: ref.providerId, modelId: ref.modelId, promptTokens: u.promptTokens, completionTokens: u.completionTokens, cachedTokens: u.cachedTokens ?? 0, cost: u.cost ?? null }),
    }
  }

  /** Media in a chat: the accounts, and what it makes shows on the Media page too. */
  private chatMedia(meta: SessionMeta) {
    return {
      sources: this.mediaAccounts.sources,
      accounts: this.mediaAccounts.run,
      keep: (bytes: Uint8Array, type: string, name: string) => this.media.keep(bytes, type, name, 'tools'),
      made: (x: { kind: MediaKind; prompt: string; file: string; out: MediaOutput; provider: string; modelName?: string }) => void this.media.add({ ...x, chat: this.shownIn(meta), project: this.projectOf(meta)?.id }),
    }
  }

  /** A picture the Gemini program made by itself in one of its chats: kept, listed and shown there. */
  private programPicture(meta: SessionMeta, conversation: string, since: number): ToolDisplay | undefined {
    const found = this.mediaAccounts.picture(conversation, since)
    if (!found) return undefined
    const mediaType = path.extname(found).toLowerCase() === '.png' ? 'image/png' : path.extname(found).toLowerCase() === '.webp' ? 'image/webp' : 'image/jpeg'
    const bytes = new Uint8Array(fs.readFileSync(found))
    const words = path.basename(found, path.extname(found)).replace(/_\d+$/, '').replaceAll('_', ' ')
    const file = this.media.keep(bytes, mediaType, words)
    this.media.add({ kind: 'image', prompt: words, file, out: { bytes, mediaType, model: 'nano-banana', cost: null, paid: 'plan' }, provider: 'Gemini', modelName: 'Nano Banana', chat: this.shownIn(meta), project: this.projectOf(meta)?.id })
    return { kind: 'media', media: 'image', path: file, mediaType, bytes: bytes.length, model: 'nano-banana', provider: 'Gemini', cost: null, paid: 'plan' }
  }

  /** The provider an AI avatar would use: the first enabled OpenAI, then OpenRouter, with a key. */
  private imageProviderConfig() {
    const ready = this.settings.providers.filter((p) => p.enabled && imageProviderKind(p) && this.isReady(p.id))
    return ready.find((p) => imageProviderKind(p) === 'openai') ?? ready.find((p) => imageProviderKind(p) === 'openrouter') ?? null
  }

  botImageProvider(): { id: string; name: string; model: string } | null {
    const p = this.imageProviderConfig()
    return p ? { id: p.id, name: p.name, model: IMAGE_MODELS[imageProviderKind(p)!][0] } : null
  }

  /** A picture for a bot's avatar from its name and personality. Keys stay here; the renderer pixelates the result. */
  async generateBotAvatar(input: BotAvatarRequest): Promise<{ dataUrl: string; provider: string; model: string }> {
    const p = this.imageProviderConfig()
    if (!p) throw new AppError('main.error.noPainter')
    const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
    const prompt = avatarPrompt({ name: str(input?.name, 40), tagline: str(input?.tagline, 120), persona: str(input?.persona, 2000) }, str(input?.prompt, 600))
    const img = await generateImage({
      kind: imageProviderKind(p)!,
      baseUrl: p.baseUrl,
      apiKey: this.activeKey(p.id) ?? '',
      headers: p.headers,
      prompt,
      signal: AbortSignal.timeout(120_000),
    }).catch((e: Error) => {
      throw e.name === 'TimeoutError' ? new AppError('main.error.paintTimeout', { name: p.name }) : new Error(`${p.name}: ${e.message}`)
    })
    return { dataUrl: `data:${img.mediaType};base64,${img.base64}`, provider: p.name, model: img.model }
  }

  /** Saves a pixel avatar the renderer drew (PNG bytes) into `<data>/bots/`; the bot dialog saves the path. */
  saveBotAvatar(png: Uint8Array): { path: string; url: string } {
    const bytes = png instanceof Uint8Array ? Buffer.from(png) : null
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    if (!bytes || bytes.length < PNG.length || !bytes.subarray(0, 8).equals(PNG)) throw new AppError('main.error.avatarNotPng')
    if (bytes.length > MAX_AVATAR_BYTES) throw new AppError('main.error.avatarTooLarge')
    const dir = this.botImageDir
    fs.mkdirSync(dir, { recursive: true })
    const target = path.join(dir, `pixel-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.png`)
    fs.writeFileSync(target, bytes)
    return { path: target, url: this.avatarUrl(target) }
  }

  /** Deletes pictures no bot uses any more. Only day-old ones, so a picture picked in an open dialog stays. */
  private cleanBotImages() {
    const dir = this.botImageDir
    const used = new Set(this.settings.bots.map((b) => (hasAvatarFile(b.avatar) ? b.avatar.image : undefined)).filter(Boolean))
    let names: string[] = []
    try {
      names = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const file = path.join(dir, name)
      try {
        if (!used.has(file) && BOT_IMAGE_TYPES[path.extname(name).toLowerCase()] && Date.now() - fs.statSync(file).mtimeMs > DAY_MS) fs.rmSync(file, { force: true })
      } catch {
        /* gone already */
      }
    }
  }

  /** A picture as a data URL (the renderer can't read files). Cached by path; '' when unreadable. */
  private avatarUrl(file: string): string {
    let url = this.avatarCache.get(file)
    if (url === undefined) {
      try {
        const type = BOT_IMAGE_TYPES[path.extname(file).toLowerCase()]
        const data = fs.readFileSync(file)
        url = type && data.length <= MAX_AVATAR_BYTES ? `data:${type};base64,${data.toString('base64')}` : ''
      } catch {
        url = ''
      }
      this.avatarCache.set(file, url)
    }
    return url
  }

  /** Picture avatars by bot id. */
  private botAvatars(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const b of this.settings.bots) {
      const url = hasAvatarFile(b.avatar) ? this.avatarUrl(b.avatar.image!) : ''
      if (url) out[b.id] = url
    }
    return out
  }

  async compact(): Promise<boolean> {
    if (!this.agent || this.agent.running) return false
    return this.agent.compact()
  }

  // ---------- files, changes, terminals (Elite layout panels) ----------

  /** The open folder that contains `p`; anything outside the open folders is refused. */
  private openRoot(p: unknown): string {
    if (typeof p !== 'string' || !path.isAbsolute(p)) throw new AppError('main.error.absolutePath')
    const root = rootFor(this.roots(), p.normalize('NFC'))
    if (!root) throw new AppError('main.error.outsideFolders')
    return root
  }

  listDir(dir: string): Promise<DirListing> {
    return listDir(this.openRoot(dir), path.resolve(dir).normalize('NFC'))
  }

  readFile(file: string): Promise<FilePreview> {
    this.openRoot(file)
    return readPreview(path.resolve(file))
  }

  sessionDiff(id: string): FileChange[] {
    const session = this.talkOf(id)?.session ?? this.store.load(id)
    if (!session) throw new AppError('main.error.chatNotFound')
    return checkpointChanges(session.checkpoints ?? [], session.meta.cwd)
  }

  /** A shell in `cwd`, or one of `TERMINAL_PROGRAMS` by its id. */
  termOpen(cwd: string, cols: number, rows: number, programId?: string): string {
    this.openRoot(cwd)
    if (!fs.statSync(cwd).isDirectory()) throw new AppError('main.error.notAFolder', { path: cwd })
    const program = programId === undefined ? undefined : TERMINAL_PROGRAMS.find((p) => p.id === programId)
    const file = program && findProgram(program.command)
    if (programId !== undefined && !file) throw new AppError('main.error.programMissing', { name: program?.name ?? programId })
    return this.terminals.open(cwd.normalize('NFC'), cols, rows, program && file ? (/\.(cmd|bat)$/i.test(file) ? { file: process.env.ComSpec || 'cmd.exe', args: ['/c', file, ...program.args] } : { file, args: program.args }) : undefined)
  }

  termWrite(id: string, data: string) {
    if (typeof data === 'string') this.terminals.write(id, data)
  }

  termResize(id: string, cols: number, rows: number) {
    this.terminals.resize(id, cols, rows)
  }

  termKill(id: string) {
    this.terminals.kill(id)
  }

  // ---------- usage ----------

  usageCsv(): string {
    return this.usage.toCsv()
  }

  /** Settings > Stats: streaks, a year of days, habits and models from the usage log, and the busiest chat's title. */
  usageStats(): UsageStatsView {
    const stats = computeStats(this.usage.all())
    const id = stats.topSession?.id
    return { stats, topChatTitle: id ? (this.store.list().find((m) => m.id === id)?.title ?? null) : null }
  }

  /** Looks for newer prices now, and every hour whether a day has passed since the last look. */
  startPriceUpdates() {
    const look = () => void (this.settings.usage.updatePrices && this.prices.daily())
    look()
    this.priceTimer ??= setInterval(look, 3_600_000)
    this.priceTimer.unref()
  }

  async updatePrices(): Promise<{ state: AppState; reached: boolean }> {
    const reached = await this.prices.update()
    return { state: this.state(), reached }
  }

  clearUsage(): AppState {
    this.usage.clear()
    return this.state()
  }

  // ---------- state ----------

  private sessionView(): SessionView | null {
    const s = this.shown
    if (!s) return null
    const next = this.nextModel.get(s.meta.id)
    return { meta: next ? { ...s.meta, model: next } : s.meta, messages: s.messages.map((m) => this.previews.light(m)), asides: (s.asides ?? []).map(lightAside), todos: s.todos, displays: s.displays ?? {}, denied: s.denied ?? [], checkpoints: s.checkpoints ?? [], undone: s.undone ?? [] }
  }

  // ---------- memory ----------

  /** Which project memory the chat on screen uses. */
  private shownMemoryKey(): string {
    const p = this.currentProject()
    return p ? projectWorkDir(this.dataDir, p) : (this.workspace ?? '')
  }

  private memoryInfo(): MemoryInfo {
    const cwd = this.shownMemoryKey()
    return {
      global: this.memory.list('global', cwd),
      project: cwd ? this.memory.list('project', cwd) : [],
      globalFile: this.memory.file('global', cwd),
      projectFile: cwd ? this.memory.file('project', cwd) : null,
    }
  }

  removeMemory(scope: 'project' | 'global', fact: string): AppState {
    const key = this.shownMemoryKey()
    if (scope === 'global' || key) this.memory.delete(scope, key, fact)
    return this.state()
  }

  undoMemory(sessionId: string, added: MemoryFact[], removed: MemoryFact[]): AppState {
    const meta = this.talkOf(sessionId)?.session.meta ?? this.store.load(sessionId)?.meta
    if (!meta) return this.state()
    const cwd = this.memoryKey(meta)
    for (const f of added) this.memory.delete(f.scope, cwd, f.fact)
    for (const f of removed) {
      try {
        this.memory.add(f.scope, cwd, f.fact)
      } catch {
        // Memory filled up since; the fact stays removed.
      }
    }
    return this.state()
  }

  clearMemory(scope: 'project' | 'global'): AppState {
    const key = this.shownMemoryKey()
    if (scope === 'global' || key) this.memory.clear(scope, key)
    return this.state()
  }

  /** Saved chats newest first, from the index instead of re-reading every file; only `cwd`'s when given. */
  private sessionMetas(cwd?: string): SessionMeta[] {
    this.index ??= new Map(this.store.list().map((m) => [m.id, m]))
    const want = cwd?.normalize('NFC')
    return [...this.index.values()].filter((m) => !want || m.cwd.normalize('NFC') === want).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  /** Every project with its chats, and the chats with no project, from one pass over the store. */
  private sessionLists(): Pick<AppState, 'sessions' | 'projects' | 'looseChats' | 'projectId'> {
    const chats = new Map<string, SessionMeta[]>()
    const looseChats: SessionMeta[] = []
    for (const meta of this.plainChats()) {
      const p = this.projectOf(meta)
      if (!p) looseChats.push(meta)
      else if (chats.has(p.id)) chats.get(p.id)!.push(meta)
      else chats.set(p.id, [meta])
    }
    const projectId = this.currentProject()?.id ?? null
    return { sessions: projectId ? (chats.get(projectId) ?? []) : looseChats, projects: this.projectViews(chats), looseChats, projectId }
  }

  state(): AppState {
    const keys: Record<string, boolean> = {}
    const ready: Record<string, boolean> = {}
    const accounts: Record<string, AccountView[]> = {}
    for (const p of this.settings.providers) {
      keys[p.id] = this.hasKey(p)
      ready[p.id] = providerReady(p, keys[p.id])
      accounts[p.id] = this.accountViews(p)
    }
    // Models she runs herself show nowhere until they're switched on in Extras.
    if (!this.settings.extras.localModels) ready[LOCAL_PROVIDER_ID] = false
    for (const p of ACP_PROGRAMS) ready[p.id] = this.isReady(p.id)
    const main = this.mainSession()
    // Web search keys live next to API keys.
    for (const id of Object.values(SEARCH_KEY_ID)) keys[id] = this.secrets.has(id)
    return {
      version: this.version,
      xari: pickChats(this.xariProfile()),
      platform: process.platform,
      systemLanguages: systemLanguages(),
      home: os.homedir(),
      settings: this.settings,
      shareInfoOff: !!this.opts.shareInfoOff,
      keys,
      ready,
      accounts,
      keyStorage: this.secrets.storage,
      chatgpt: {
        ...this.chatgpt.status(),
        pending: this.chatgpt.signingIn,
        welcomeSeen: this.chatgpt.welcomeSeen,
        usage: this.usage.forProvider(CHATGPT_PROVIDER_ID, 30),
      },
      providerPresets: PROVIDER_PRESETS,
      builtinProviders: BUILTIN_PROVIDERS.map((p) => p.id),
      workspace: this.workspace,
      ownFolder: !!this.workspace && this.ownFolder(this.workspace),
      roots: this.roots(),
      git: this.workspace ? gitBranch(this.workspace) : null,
      session: this.sessionView(),
      ...this.sessionLists(),
      usage: this.usage.summary(this.shown?.meta.id),
      pricesDate: pricesDate(),
      // The chat on screen may run in its bot's mode.
      mode: this.runningOf(this.activeId)?.permissions.mode ?? this.mode,
      afk: (this.activeId && this.agents.get(this.activeId)?.permissions.afk) || false,
      afkBlocked: this.afkBlocked(),
      afkPhrase: AFK_PHRASE,
      sandbox: sandboxSupport(),
      running: (this.talkOf(this.activeId) ?? this.lobby)?.running ?? false,
      works: this.works(),
      preview: this.livePreviews.view(this.activeId),
      runningSessions: [...this.talks().filter((t) => t.running).map((t) => t.session.meta.id), ...[...this.checking.keys()].filter((id) => !this.talkOf(id)?.running), ...[...this.lobbies.entries()].filter(([, l]) => l.running).map(([id]) => id)],
      external: this.external?.view() ?? null,
      quickEntryTaken: this.quickEntryTaken,
      programs: this.programList(),
      plans: ACP_PROGRAMS.map(({ id, name, maker, installUrl, command }) => ({ id, name, maker, installUrl, command, found: !!this.programList().find((p) => p.id === id)?.found, ...this.planView(id) })),
      main: { id: main.meta.id, unread: this.unreadMain, earlier: this.mainArchive.size > 0 },
      offlineSessions: [...this.offline],
      awaitingSessions: [...new Set([...this.pending.values(), ...this.questions.values()].map((p) => p.sessionId))],
      questions: [...this.questions.values()].map(({ sessionId, request }) => ({ sessionId, request })),
      extensions: this.extensionsInfo(),
      skills: this.ext.skills.map((s) => ({ name: s.name, description: s.description, source: s.source, dir: s.dir, plugin: s.plugin, tokens: skillTokens(s.name, s.description, fileSize(s.file)) })),
      skillUpdates: this.skillUpdates(),
      plugins: this.pluginInfo(),
      memory: this.memoryInfo(),
      schedules: this.scheduler.status(),
      automations: {
        runs: this.automations.runs.list().slice(0, 100),
        unread: this.automations.runs.unread(),
        passwords: Object.fromEntries(this.settings.mail.accounts.map((a) => [a.id, this.secrets.has(mailSecretId(a.id))])),
        tokens: Object.fromEntries(this.settings.notes.sources.map((n) => [n.id, this.secrets.has(notesSecretId(n.id))])),
      },
      browser: findBrowser(this.settings.tools.browser.path),
      browserLogins: fs.existsSync(this.browserProfileDir),
      voice: this.voiceState(),
      mcp: {
        servers: this.mcp.status(),
        tokens: Object.fromEntries(this.settings.mcp.servers.map((s) => [s.id, this.secrets.has(mcpSecretId(s.id))])),
        accounts: Object.fromEntries(this.settings.mcp.servers.map((s) => [s.id, this.secrets.has(mcpAccountId(s.id))])),
        toolTokens: this.mcpToolTokens(),
      },
      botAvatars: this.botAvatars(),
      bots: this.botRows(),
      lobbies: this.lobbyRows(),
      imessage: this.imessage.status(),
      whatsapp: this.whatsapp.status(),
      whatsappChats: this.whatsappChats(),
      paths: this.paths,
    }
  }

  pushState() {
    this.send({ type: 'state', state: this.state() })
  }

  private pushTimer: NodeJS.Timeout | null = null

  /** One state push for a burst of changes (WhatsApp install progress, connection updates). */
  private pushStateSoon() {
    if (this.pushTimer) return
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      this.pushState()
    }, 100)
  }
}

/** What you wrote meanwhile, without its pictures: only their names show there. */
const lightAside = (a: Aside): Aside => (a.images?.length ? { ...a, images: a.images.map((i) => ({ ...i, data: '' })) } : a)

/** The branch checked out in `dir`'s repository, read from its files (no git process), or null. */
function gitBranch(dir: string): string | null {
  try {
    for (let at = dir; ; at = path.dirname(at)) {
      let git = path.join(at, '.git')
      if (fs.existsSync(git)) {
        // A worktree's .git is a file that points at the real folder.
        if (fs.statSync(git).isFile()) git = path.resolve(at, fs.readFileSync(git, 'utf8').replace(/^gitdir:\s*/, '').trim())
        const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim()
        return head.startsWith('ref: refs/heads/') ? head.slice('ref: refs/heads/'.length) : head.slice(0, 7) || null
      }
      if (path.dirname(at) === at) return null
    }
  } catch {
    return null
  }
}

/** Which gateway a chat's `meta.gateway` tag belongs to. */
function gatewayKind(tag: string): 'imessage' | 'whatsapp' {
  return tag.startsWith('whatsapp:') ? 'whatsapp' : 'imessage'
}

/** Bytes in a file, or 0 if it can't be read. */
function fileSize(file: string): number {
  try {
    return fs.statSync(file).size
  } catch {
    return 0
  }
}
