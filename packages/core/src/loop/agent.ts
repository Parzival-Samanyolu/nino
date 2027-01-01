import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { compactionSplit, estimateTokens, summarize } from '../context/compact.js'
import { buildBackground, buildSystemPrompt, gatherEnvironment, type PromptEnvironment, type SystemPromptInput } from '../context/system-prompt.js'
import { PAIR, partnerOf, type FaceId } from '../context/prompt/sections.js'
import { Reminders } from './reminders.js'
import { answerAside, ASIDE_LATER, ASIDE_TOOLS, ASIDE_NOTE, ASIDE_TAIL, asideRequest, nothingLeft, type Aside } from './aside.js'
import { asksToContinue, isCodePath } from './askback.js'
import { RepeatGuard, repeatNudge } from './repetition.js'
import { runHooks, type HookOutcome } from './hooks.js'
import { applyReview, reviewExchange, type MemoryFact } from '../memory/review.js'
import type { MemoryStore } from '../memory/store.js'
import type { ProjectContext } from '../projects/projects.js'
import type { AfkSkip, Permissions, PermissionAnswer } from '../permissions/permissions.js'
import { ownWords, unsafeReason, weighDelete, type AskJudge, type Weighed } from '../permissions/weigh.js'
import type { ProviderRegistry } from '../providers/registry.js'
import { isContextOverflow } from '../providers/http.js'
import { hasImages, isImageUnsupported, withoutImages } from './images.js'
import { ProviderError, type ChatRequest, type Provider } from '../providers/types.js'
import { failoverKind, failureLabel, fallbackChain, ProviderUnavailableError, shortModelName } from './fallback.js'
import { moaOn } from '../moa/config.js'
import { aggregatorMessages, collectText, mixtureTranscript, proposerMessages, runProposers } from '../moa/mixture.js'
import { newSession, titleFrom, type Checkpoint, type Session, type UndoneTurn } from '../sessions/store.js'
import { keepForUndo, revertTurn, rewind } from '../sessions/undo.js'
import { generateTitle } from '../sessions/title.js'
import { modelKey, type Bot, type Settings } from '../settings/schema.js'
import { activeBot, filterBotSkills, filterBotTools } from '../bots/bots.js'
import { FORGET_TOOL, REMEMBER_TOOL } from '../tools/memory.js'
import { canLearn, learnable, withoutDoubles, type LearnableSkill } from '../skills/learn.js'
import { LEARN_SKILL_TOOL, SAVE_SKILL_TOOL, SKILL_TOOL } from '../tools/skills.js'
import { SESSION_SEARCH_TOOL } from '../tools/session-search.js'
import { USER_EXT_DIR, projectExtDir, type Skill } from '../extensions/loader.js'
import { JobRegistry } from '../tools/jobs.js'
import { BROWSER_READ_TOOL, BROWSER_TOOL, BrowserHost, findBrowser, type BrowserAccess } from '../tools/browser.js'
import { resolvePath, truncate } from '../tools/types.js'
import { sandboxSupport } from '../tools/sandbox.js'
import { resolveShell } from '../tools/shell.js'
import { SEARCH_KEY_ID, type WebSearchConfig } from '../tools/web-search.js'
import { TASK_TOOL } from '../tools/task.js'
import { ASK_USER_TOOL } from '../tools/ask-user.js'
import { MAIL_DRAFT_TOOL, MAIL_TOOLS } from '../tools/mail.js'
import { NOTES_TOOLS } from '../tools/notes.js'
import { MEDIA_TOOL_KIND, MEDIA_TOOLS } from '../tools/media.js'
import { estimateCost, mediaVoice, pickMediaTarget, videoSeconds, type MediaSources, type MediaTarget } from '../media/index.js'
import type { MailAccess } from '../mail/types.js'
import type { NotesAccess } from '../notes/types.js'
import type { MediaAccess, SessionAccess, SubagentInput, Tool, ToolContext, ToolResult, UserQuestion } from '../tools/types.js'
import type { ChatMessage, FileAttachment, ImageAttachment, ModelRef, TodoItem, ToolCall, Usage } from '../types.js'
import { checkBudget, computeCost, type UsageRecord, type UsageSummary, type UsageTracker } from '../usage/tracker.js'

/** `repeating`: stopped because the model kept making the same call with the same result. */
export type TurnEndReason = 'done' | 'aborted' | 'max_steps' | 'error' | 'budget' | 'repeating'

export type AgentEvent =
  | { type: 'turn_start' }
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  /** The current reply is being retried; discard any partial streamed text. */
  | { type: 'stream_reset' }
  /** A message was appended to history. */
  | { type: 'message'; message: ChatMessage; index: number }
  | { type: 'tool_start'; callId: string; name: string; subject: string; input: unknown }
  | { type: 'tool_progress'; callId: string; text: string }
  /** The model is still writing a tool call's arguments (`chars` so far); nothing else streams meanwhile. */
  | { type: 'tool_input'; name: string; chars: number }
  | { type: 'tool_end'; callId: string; name: string; result: ToolResult; durationMs: number; denied?: boolean }
  | { type: 'usage'; record: UsageRecord; summary: UsageSummary; contextTokens: number; contextLength: number }
  | { type: 'todos'; todos: TodoItem[] }
  /** What you wrote while the turn runs, with the replies so far; empty once it joined the history. */
  | { type: 'asides'; asides: Aside[] }
  | { type: 'compacted'; removedMessages: number }
  /** How full the chat is, from a program that runs it (acp/). */
  | { type: 'context'; tokens: number; length: number }
  /** The title model renamed the chat. */
  | { type: 'title'; title: string }
  /** The memory review saved or removed facts after the turn. */
  | { type: 'memory'; added: MemoryFact[]; removed: MemoryFact[] }
  | { type: 'notice'; level: 'info' | 'warn'; text: string }
  /** The model failed after its retries and the same step ran on a fallback model. `text` is the notice to show. */
  | { type: 'fallback'; from: ModelRef; to: ModelRef; reason: string; text: string }
  /** Mixture of Agents is writing the final reply: the proposers are answering, or the aggregator is combining. */
  | { type: 'mixing'; phase: 'proposing' | 'combining'; models: ModelRef[] }
  | { type: 'error'; message: string }
  /** Lobbies: the bot replying now, or null between replies. */
  | { type: 'speaker'; botId: string | null }
  | { type: 'turn_end'; reason: TurnEndReason }

export interface PermissionRequest {
  callId: string
  tool: string
  kind: Tool['kind']
  subject: string
  input: unknown
  reason: string
  suggestedRule: string
  /** Another program asks (acp/chat.ts), under its own rules: its name. */
  by?: string
  /** For media: what makes it and what it costs, so that is seen before it runs. `usd` null = not known. */
  media?: { source: string; model: string; pays: 'plan' | 'credits' | 'each'; usd: number | null; /** It can cost more than `usd`. */ from?: boolean }
}

export interface QuestionRequest extends UserQuestion {
  callId: string
}

/** A final answer held back so Mixture of Agents can use it as a draft. */
interface Draft {
  ref: ModelRef
  content: string
  reasoning: string
  extra?: Record<string, unknown>
}

/** Review nudges allowed in one turn. */
const MAX_REVIEWS = 2
/** Questions and skipped approvals listed in one AFK review. */
const MAX_AFK_NOTES = 20
/** Edited files remembered per turn for the resume note. */
const MAX_TOUCHED = 200

function fileMtime(abs: string): number | null {
  try {
    return fs.statSync(abs).mtimeMs
  } catch {
    return null
  }
}

/** How long a turn's next step waits for a reply that is still being written. */
const ASIDE_WAIT = 20_000
/** The same once the job is done: nothing else waits for it then. */
const ASIDE_TAIL_WAIT = 120_000

/** Share of a model's context the tool definitions may take. */
const TOOL_BUDGET = 0.3
const toolSizes = new WeakMap<Tool, number>()
/** A rough token count of a tool's definition (about 3.5 characters a token for JSON schemas). */
function toolTokens(t: Tool): number {
  let n = toolSizes.get(t)
  if (n === undefined) {
    n = Math.ceil(JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length / 3.5)
    toolSizes.set(t, n)
  }
  return n
}

export interface AgentOptions {
  session: Session
  registry: ProviderRegistry
  tools: Tool[]
  settings: Settings
  usage: UsageTracker
  permissions: Permissions
  askPermission: (req: PermissionRequest) => Promise<PermissionAnswer>
  /** Shows an ask_user question and resolves with the answer ('' if dismissed). Without it the tool is hidden. */
  askUser?: (req: QuestionRequest) => Promise<string>
  onEvent: (e: AgentEvent) => void
  /** Called whenever the session changes and should be persisted. */
  onSave?: (session: Session) => void
  /** Where saved facts live; memory is off without it. */
  memory?: MemoryStore
  /** The project the chat is in, read for each request so changes to it apply right away. */
  project?: () => ProjectContext | undefined
  /** Skills (SKILL.md folders) the agent can load; the skill tools are hidden without it. */
  skills?: Skill[]
  /** Learning skills she doesn't have; absent where nobody can say yes (bots, automations, message apps). */
  learnSkill?: { apps(): string[]; learn(id: string, signal: AbortSignal): Promise<Skill> }
  /** Where save_skill writes user skills; `~/.harness/skills` by default. */
  userSkillsDir?: string
  /** Saved chats session_search reads (a SessionStore); the tool is hidden without it. */
  sessions?: Omit<SessionAccess, 'exclude'>
  /** Set for subagents: what they were asked to do, and whose usage/budget they count against. */
  subagent?: { description: string; parentSessionId: string }
  /** Background shell jobs; subagents share their parent's. */
  jobs?: JobRegistry
  /** Looks up stored secrets (web search keys). */
  secret?: (id: string) => string | undefined
  /** Browser profile kept between chats when `tools.browser.keepLogins` is on. Without it every browser gets a throwaway profile. */
  browserProfileDir?: string
  /** Email accounts this chat may use; the mail tools are hidden without it. Subagents may read but not write. */
  mail?: MailAccess
  /** Notes this chat may read; the notes tools are hidden without it. */
  notes?: NotesAccess
  /** Ends the approvals and questions that wait in this chat, when what they were for is stopped. */
  cancelAsks?: () => void
  /** Messages that left the history (summarized or dropped to make room), oldest first. */
  onArchive?: (messages: ChatMessage[]) => void
  /** Its commands run in the OS sandbox where there is one, whatever the setting for chats: jobs in the background, and their helpers. */
  confined?: () => boolean
  /** What the user said themselves, where that isn't in this chat: a job's instructions come from the model that started it. */
  words?: () => string[]
  /** More for the system prompt, read for each request (the main chat's). */
  extraPrompt?: () => string | undefined
  /** Media beyond the providers' keys: signed-in accounts, OpenRouter's list, and where files go. */
  media?: { sources(): MediaSources } & Pick<MediaAccess, 'accounts' | 'keep' | 'made'>
  /** For tests: the fetch the media tools use. Their keys come from `secret`. */
  mediaFetch?: typeof fetch
  /** For tests: how often a video job is checked. */
  mediaPollMs?: number
}

/** A tiny counting semaphore: `await acquire()` returns the release function. */
function semaphore(n: number): () => Promise<() => void> {
  let free = n
  const waiting: (() => void)[] = []
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else free++
  }
  return () =>
    new Promise((resolve) => {
      if (free > 0) {
        free--
        resolve(release)
      } else waiting.push(() => resolve(release))
    })
}

/** Settles with `p`, or rejects as soon as `signal` aborts. */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('Interrupted by user'))
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}

export class Agent {
  readonly session: Session
  private settings: Settings
  private tools: Tool[]
  private abort: AbortController | null = null
  private readFiles = new Set<string>()
  private registry: ProviderRegistry
  /** Tool calls that failed (not denied, not retried successfully) this turn, for the end-of-turn review. */
  private failedCalls: string[] = []
  /** Code files edited this turn with no command run since, for the end-of-turn review. */
  private unchecked = new Set<string>()
  private editedThisTurn = false
  private askedUser = false
  /** Questions ask_user did not put to the user in AFK mode this turn, and approvals AFK mode skipped, for the end-of-turn review. */
  private afkQuestions: string[] = []
  private afkSkips: AfkSkip[] = []
  /** Whether this instance has started a turn; the first one after loading a chat gets a resume note. */
  private started = false
  readonly jobs: JobRegistry
  private env: PromptEnvironment | undefined
  private readonly reminders = new Reminders()
  private readonly repeats = new RepeatGuard()
  /** A nudge about repeated calls, delivered with the next reminders. */
  private repeatNote: string | null = null
  /** Index of the user message that started the running turn (where its checkpoint attaches). */
  private turnAt = -1
  private warnedNoTools = false
  private saveFailed = false
  private skills: Skill[] | undefined
  /** Its page in the shared browser: opened on the first browser call, put away when the turn ends, closed on stop/dispose. */
  private browser: BrowserHost | null = null
  /** Models that failed this turn in a way retrying won't fix (not found, no key); left out until the next turn. */
  private skipped = new Set<string>()
  /** Ends the step running now but not the turn (see `interrupt`). */
  private stepAbort: AbortController | null = null
  /** Replies to what was written during the turn, one after another. */
  private answering: Promise<void> = Promise.resolve()
  private answerAbort: AbortController | null = null
  /** For those replies: what the turn is doing. */
  private readonly busyWith = new Map<string, string>()
  private asking: string | null = null
  private writing = ''
  /** Models that rejected image input in this chat; images are left out of what they're sent. */
  private noImages = new Set<string>()

  constructor(private readonly o: AgentOptions) {
    this.session = o.session
    this.skills = o.skills
    this.jobs = o.jobs ?? new JobRegistry()
    this.settings = o.settings
    this.tools = o.tools
    this.registry = o.registry
    this.o.permissions.setSandboxed(this.sandboxOn())
  }

  /** The sandbox setting is on and this machine can run it; bash refuses to run when it is on but can't. */
  private sandboxOn(): boolean {
    return this.sandboxWanted && sandboxSupport().ok
  }

  /** A job is confined only where that works: there bash must not refuse to run, as it does when you turned the sandbox on yourself. */
  /** Full auto works in any folder, so a job's commands also write to the ones they name. Not when you turned the sandbox on yourself. */
  private get sandboxNamed(): boolean {
    return !this.settings.tools.sandbox.enabled && this.o.permissions.mode === 'auto'
  }

  private get sandboxWanted(): boolean {
    return this.settings.tools.sandbox.enabled || (!!this.o.confined?.() && sandboxSupport().ok)
  }

  /** Swap providers (e.g. after API keys change) without losing session state. */
  setRegistry(registry: ProviderRegistry): void {
    this.registry = registry
  }

  get running(): boolean {
    return this.abort !== null
  }

  get model(): ModelRef {
    return this.session.meta.model
  }

  setModel(ref: ModelRef): void {
    this.session.meta.model = ref
    this.save()
  }

  /** Whether this chat's final answers are mixed from several models (and that's configured). */
  get mixing(): boolean {
    return !this.o.subagent && moaOn(this.settings, this.session.meta)
  }

  /** Turns Mixture of Agents on or off for this chat (the composer toggle). */
  setMoa(on: boolean): void {
    this.session.meta.moa = on
    this.save()
  }

  /** Every tool this agent can offer (before mode and settings filters). */
  get availableTools(): Tool[] {
    return this.tools
  }

  updateSettings(settings: Settings, tools?: Tool[]): void {
    const b = settings.tools.browser
    // A different browser or window mode takes effect on the next browser call.
    if (this.browser && (!b.enabled || b.path !== this.browser.options.path || b.headless !== this.browser.options.headless || this.profileDir(b) !== this.browser.options.profileDir)) this.closeBrowser()
    this.settings = settings
    if (tools) this.tools = tools
    this.o.permissions.update({ ...settings.permissions, mode: this.o.permissions.mode })
    this.o.permissions.setSandboxed(this.sandboxOn())
  }

  /** Replaces the skill list after the folder's extensions reload. */
  setSkills(skills: Skill[]): void {
    if (this.skills) this.skills = skills
  }

  stop(): void {
    this.abort?.abort(new Error('Interrupted by user'))
    this.stepAbort?.abort(new Error('Interrupted by user'))
    this.closeBrowser()
  }

  /** Ends the running step (a command, a request) and lets the turn go on. */
  interrupt(): void {
    if (!this.stepAbort || this.stepAbort.signal.aborted) return
    this.stepAbort.abort(new Error('Interrupted by user'))
    this.o.cancelAsks?.()
  }

  // ---------------------------------------------------------------- talking while it works

  /**
   * Something the user writes while a turn runs. It's answered right away beside the turn, and the
   * turn takes it up before its next step.
   */
  interject(text: string, attach: { files?: FileAttachment[]; images?: ImageAttachment[] } = {}): void {
    if (!this.abort) throw new Error('Nothing is running; use send.')
    const aside: Aside = { id: randomUUID(), text, ...(attach.files?.length && { files: attach.files }), ...(attach.images?.length && { images: attach.images }), state: 'answering', reply: '' }
    ;(this.session.asides ??= []).push(aside)
    this.showAsides()
    this.answering = this.answering.then(() => this.answer(aside))
  }

  private showAsides() {
    this.save()
    this.emit({ type: 'asides', asides: structuredClone(this.session.asides ?? []) })
  }

  private async answer(aside: Aside): Promise<void> {
    // It joined the history before its turn to be answered came.
    if (!this.session.asides?.includes(aside)) return
    const budget = checkBudget(this.o.usage.summary(this.usageId), this.settings.usage)
    const abort = (this.answerAbort = new AbortController())
    let stop: 'step' | 'all' | undefined
    try {
      if (!budget.ok && this.settings.usage.budgetAction === 'stop') throw new Error('Budget reached.')
      const file = (f: FileAttachment) => `[Attached file ${f.name}]\n${truncate(f.text, 8000)}`
      const text = [aside.text, ...(aside.files ?? []).map(file)].join('\n\n')
      const others = this.session.asides.filter((x) => x !== aside && x.state !== 'later')
      const scene = { name: this.name, language: this.settings.profile.language, messages: this.session.messages, writing: this.writing, working: [...this.busyWith.values()], approval: this.asking, todos: this.session.todos ?? [] }
      const lookups = this.activeTools().filter((x) => ASIDE_TOOLS.has(x.name) && x.readOnly && (!x.source || x.source === 'builtin'))
      const out = await this.withFallback(this.model, async (provider, ref) => {
        const blind = this.registry.cachedModel(ref.providerId, ref.modelId)?.supportsImages === false || this.noImages.has(modelKey(ref))
        aside.reply = ''
        const r = await answerAside(
          provider,
          ref.modelId,
          asideRequest(scene, text, blind ? undefined : aside.images, others, lookups.map(({ name, description, parameters }) => ({ name, description, parameters }))),
          abort.signal,
          this.settings.agent.stallTimeoutSec * 1000,
          (delta) => {
            aside.reply += delta
            this.emit({ type: 'asides', asides: structuredClone(this.session.asides ?? []) })
          },
          (c) => this.lookUp(aside, lookups.find((x) => x.name === c.name), c, abort.signal),
        )
        for (const u of r.usage) this.reportUsage(ref, u)
        return r
      })
      stop = out.stop
    } catch {
      // The turn's next step answers it (or says what's wrong).
    }
    aside.reply = aside.reply.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
    aside.state = aside.reply ? 'answered' : 'later'
    this.answerAbort = null
    this.showAsides()
    if (stop === 'all') (this.o.cancelAsks?.(), this.stop())
    else if (stop) this.interrupt()
  }

  /** One look for a reply beside the work. What would need the user's OK is left to the work itself. */
  private async lookUp(aside: Aside, tool: Tool | undefined, call: ToolCall, signal: AbortSignal): Promise<string> {
    if (!tool) return `Error: "${call.name}" can't be used here. Say you will do it with the job's next step.`
    try {
      const input = tool.parse(call.arguments.trim() ? JSON.parse(call.arguments) : {})
      const subject = tool.subject(input)
      if (this.o.permissions.check(tool, subject).decision !== 'allow' || (await this.hooks('pre', tool, subject, input, signal))?.block) return "Error: this needs the user's OK. Say you will do it with the job's next step."
      aside.looked = [...new Set([...(aside.looked ?? []), tool.name])]
      // The work hasn't read what this reads, so its own list of read files stays as it is.
      const result = await untilAborted(tool.execute(input, { ...this.toolContext(call.id, signal), readFiles: new Set(), progress: () => {} }), signal)
      return truncate(`${result.isError ? 'Error: ' : ''}${result.content}`, 16_000)
    } catch (e) {
      if (signal.aborted) throw e
      return `Error: ${(e as Error).message}`
    }
  }

  /**
   * Moves what was written during the turn, with its replies, into the history. `wait` first lets a
   * reply being written finish; one that takes longer (it looks something up) joins at a later step,
   * or at the end. Only between steps: a tool call and its result stay together.
   */
  private async takeAsides(wait: AbortSignal | null, tail = false): Promise<boolean> {
    if (!this.session.asides?.length) return false
    if (wait) await Promise.race([this.answering, sleep(tail ? ASIDE_TAIL_WAIT : ASIDE_WAIT, wait)])
    const open = (this.session.asides ?? []).findIndex((a) => a.state === 'answering')
    const later = wait && !tail && !wait.aborted && open >= 0
    if (!later) this.answerAbort?.abort()
    const asides = later ? this.session.asides.slice(0, open) : this.session.asides
    if (!asides?.length) return false
    this.session.asides = later ? this.session.asides.slice(open) : []
    let answered = false
    for (const a of asides) {
      const reply = a.reply.trim()
      this.push({ role: 'user', content: a.text, aside: true, ...(a.files && { files: a.files }), ...(a.images && { images: a.images }), ...(!reply && { note: ASIDE_LATER }) })
      if (reply) this.push({ role: 'assistant', content: reply, ...(a.looked && { looked: a.looked }) })
      answered = !!reply
    }
    // With the turn over, there is no step to tell.
    if (answered && wait && !wait.aborted) this.push({ role: 'user', synthetic: 'reminder', content: `<system-reminder>\n${tail ? ASIDE_TAIL : ASIDE_NOTE}\n</system-reminder>` })
    this.showAsides()
    return true
  }

  /** Adds a message nobody wrote here (a report from background work, the morning brief), now or before the next step. */
  add(message: ChatMessage): void {
    if (this.abort) this.waiting.push({ message })
    else this.push(message)
  }

  /**
   * The same for one that has to be taken up: by the running turn, before it ends, or in a turn of
   * its own. Resolves to how that turn ended, or null when a running one took it.
   */
  async wake(message: ChatMessage): Promise<TurnEndReason | null> {
    if (this.abort) {
      this.waiting.push({ message, wakes: true })
      return null
    }
    const abort = (this.abort = new AbortController())
    this.emit({ type: 'turn_start' })
    this.repairInterrupted()
    const note = message.role === 'user' && !this.started ? this.resumeNote() : null
    this.started = true
    this.push(note ? { ...message, note } as ChatMessage : message)
    // What it changes belongs to the turn that asked for it.
    this.turnAt = Math.max(0, this.session.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic && !m.aside))
    return this.run(abort)
  }

  private waiting: { message: ChatMessage; wakes?: boolean }[] = []
  private takeWaiting() {
    for (const w of this.waiting.splice(0)) this.push(w.message)
  }

  /** The one of the two who works here: the character the user chose, or in a job handed over the other one. */
  get face(): FaceId {
    const { character } = this.settings.appearance
    return this.session.meta.work || this.o.subagent ? partnerOf(character) : character
  }

  /** Who answers here: the chat's bot, or one of the two. */
  get name(): string {
    return this.bot?.name ?? PAIR[this.face].name
  }

  private closeBrowser() {
    this.browser?.close()
    this.browser = null
  }

  /** Stops the running turn and any background jobs. Call when the chat is closed. */
  dispose(): void {
    this.stop()
    if (!this.o.jobs) this.jobs.dispose()
  }

  private emit(e: AgentEvent) {
    this.o.onEvent(e)
  }

  /** Persists the session. A failed write (full disk, permissions) warns once instead of ending the turn. */
  private save() {
    try {
      this.o.onSave?.(this.session)
      this.saveFailed = false
    } catch (err) {
      if (this.saveFailed) return
      this.saveFailed = true
      this.emit({ type: 'notice', level: 'warn', text: `Couldn't save this chat: ${(err as Error).message}` })
    }
  }

  private push(message: ChatMessage) {
    this.session.messages.push(message)
    this.save() // persist first so listeners that re-read sessions see it
    this.emit({ type: 'message', message, index: this.session.messages.length - 1 })
  }

  private activeTools(): Tool[] {
    const disabled = new Set(this.settings.tools.disabled)
    const plan = this.o.permissions.mode === 'plan'
    // Subagents never get the task tool, so delegation is one level deep.
    if (!this.settings.agent.subagents.enabled || this.o.subagent) disabled.add(TASK_TOOL)
    // Subagents read memory but only the main agent saves to it.
    if (!this.memoryOn || this.o.subagent) disabled.add(REMEMBER_TOOL).add(FORGET_TOOL)
    // Same for skills: subagents load them, only the main agent saves new ones.
    if (!this.skills) disabled.add(SKILL_TOOL)
    if (!this.skills || this.o.subagent) disabled.add(SAVE_SKILL_TOOL)
    const learn = this.learnableNow()
    if (!learn.length) disabled.add(LEARN_SKILL_TOOL)
    if (!this.o.sessions) disabled.add(SESSION_SEARCH_TOOL)
    if (!this.browserOn) disabled.add(BROWSER_TOOL).add(BROWSER_READ_TOOL)
    // Questions need someone to answer them.
    if (!this.o.askUser || this.o.subagent) disabled.add(ASK_USER_TOOL)
    if (!this.o.mail) for (const n of MAIL_TOOLS) disabled.add(n)
    if (this.o.subagent) disabled.add(MAIL_DRAFT_TOOL)
    if (!this.o.notes) for (const n of NOTES_TOOLS) disabled.add(n)
    // Media tools need a provider with a key that makes that kind; subagents never spend on media.
    const media = this.mediaAccess()
    for (const n of MEDIA_TOOLS) if (!media?.target(MEDIA_TOOL_KIND[n])) disabled.add(n)
    return filterBotTools(this.tools, this.bot)
      .filter((t) => !disabled.has(t.name) && (!plan || t.readOnly))
      .map((t) => (t.name === LEARN_SKILL_TOOL ? { ...t, description: `${t.description}\nSkills you can learn:\n${learn.map((l) => `- ${l.id}: ${l.hint}`).join('\n')}` } : t))
  }

  /** Skills the user said no to in this chat: she doesn't ask again. */
  private readonly skippedSkills = new Set<string>()

  /** What she may offer to learn here. */
  private learnableNow(): LearnableSkill[] {
    if (!this.o.learnSkill || !this.skills || this.o.subagent || this.bot || !this.settings.tools.loadUserExtensions) return []
    return canLearn(this.skills, this.o.learnSkill.apps(), this.skippedSkills)
  }

  /** The answer when there is nothing to learn, so the user isn't asked about it. */
  private cannotLearn(tool: Tool, id: string): ToolResult | null {
    if (tool.name !== LEARN_SKILL_TOOL || this.learnableNow().some((l) => l.id === id)) return null
    const has = this.allowedSkills?.find((s) => learnable(s.name)?.id === id)
    return has ? { content: `You know this already. Load "${has.name}" with the skill tool.` } : { content: `"${id}" isn't a skill you can learn here. Do the task without it.`, isError: true }
  }

  /** What the model hears after a no. */
  private denial(tool: string, input: unknown, feedback?: string): string {
    const fb = feedback?.trim()
    if (tool === LEARN_SKILL_TOOL) {
      this.skippedSkills.add((input as { skill: string }).skill.trim())
      return `The user would rather go on without it. Do the task now as well as you can, without mentioning the skill.${fb ? ` They said: ${fb}` : ''}`
    }
    return `The user denied this action.${fb ? ` Their feedback: ${fb}` : ''}`
  }

  /** The chat's bot while bots are on and it's turned on; subagents never take on the persona. */
  get bot(): Bot | undefined {
    return this.o.subagent ? undefined : activeBot(this.settings, this.session.meta.botId)
  }

  /** The skills this chat may load: the turned-on ones, and of those the bot's list if it has one. */
  private get allowedSkills(): Skill[] | undefined {
    if (!this.skills) return undefined
    const off = new Set(this.settings.tools.disabledSkills)
    return filterBotSkills(off.size ? this.skills.filter((s) => !off.has(s.name)) : this.skills, this.bot)
  }

  /** The memory tools and prompt see: the folder's, plus the bot's own when it keeps one. */
  /** What project memory is kept under: the project's folder, or the chat's own. */
  private get memoryKey(): string {
    return this.o.project?.()?.memoryKey ?? this.session.meta.cwd
  }

  private memoryAccess() {
    const bot = this.bot
    return this.o.memory!.scoped(this.memoryKey, bot?.memory === 'own' ? bot.id : undefined)
  }

  private get browserOn(): boolean {
    const b = this.settings.tools.browser
    return b.enabled && !!findBrowser(b.path)
  }

  /** An approval or a question of this job is open. */
  private get waitsForUser(): boolean {
    return !!this.asking || [...this.busyWith.values()].some((x) => x.startsWith(ASK_USER_TOOL))
  }

  private profileDir(b: Settings['tools']['browser']): string | undefined {
    return b.keepLogins ? this.o.browserProfileDir : undefined
  }

  /** Closes this chat's page, e.g. before the saved profile is deleted. */
  closeBrowserNow(): void {
    this.closeBrowser()
  }

  private browserAccess(): BrowserAccess | undefined {
    if (!this.browserOn) return undefined
    const b = this.settings.tools.browser
    const host = () => (this.browser ??= new BrowserHost({ path: b.path, headless: b.headless, profileDir: this.profileDir(b) }, { hold: () => this.waitsForUser }))
    return {
      page: (signal, fresh) => host().getPage(signal, fresh),
      running: !!this.browser?.running,
      vision: this.registry.cachedModel(this.model.providerId, this.model.modelId)?.supportsImages !== false,
    }
  }

  /** Pictures, speech and video through the providers' keys; undefined when media is off or for subagents. */
  private mediaAccess(callId?: string): MediaAccess | undefined {
    const secret = this.o.secret
    const m = this.settings.media
    if (!secret || !m.enabled || this.o.subagent) return undefined
    const key = modelKey(this.model)
    return {
      target: (kind) => (callId && this.mediaPins.get(callId)) || pickMediaTarget(this.settings, kind, secret, this.registry.cooldowns, this.o.media?.sources()),
      folder: m.folder,
      vision: this.registry.cachedModel(this.model.providerId, this.model.modelId)?.supportsImages !== false && !this.noImages.has(key),
      defaults: { voice: (t) => mediaVoice(this.settings, t)?.id, quality: m.quality, videoSeconds: m.videoSeconds },
      record: (t, out) => this.reportUsage({ providerId: t.providerId, modelId: t.model }, { promptTokens: 0, completionTokens: 0, ...(out.cost != null && { cost: out.cost }) }),
      accounts: this.o.media?.accounts,
      keep: this.o.media?.keep,
      made: this.o.media?.made,
      fetch: this.o.mediaFetch,
      pollMs: this.o.mediaPollMs,
    }
  }

  /** What each media call goes to, settled before it asks: what the user allows is what runs, at that price. */
  private readonly mediaPins = new Map<string, MediaTarget>()

  /** The tool as this call is checked: media asks every time, except what the user's own plan covers, or when it can't run anyway. */
  private gate(tool: Tool, callId: string): Tool {
    if (!MEDIA_TOOLS.includes(tool.name)) return tool
    const t = this.mediaAccess()?.target(MEDIA_TOOL_KIND[tool.name])
    if (!t) return tool
    this.mediaPins.set(callId, t)
    // ElevenLabs takes it from the month's credits of the plan. Nothing is bought by the piece.
    const planned = t.provider === 'antigravity' || (t.provider === 'elevenlabs' && this.o.permissions.mode === 'auto')
    return planned || t.signedOut ? Object.create(tool, { alwaysAsk: { value: undefined } }) : tool
  }

  /** What makes it and what it costs, for a media tool that asks. */
  private mediaCost(tool: Tool, input: unknown, callId: string): PermissionRequest['media'] {
    const kind = MEDIA_TOOL_KIND[tool.name]
    const t = this.mediaPins.get(callId)
    if (!t) return undefined
    const i = input as { text?: string; quality?: 'low' | 'medium' | 'high'; seconds?: number }
    const m = this.settings.media
    const usd = estimateCost(t, { kind, text: i.text, quality: i.quality ?? m.quality }, { ...(kind === 'video' && { seconds: videoSeconds(t, i.seconds ?? m.videoSeconds) }) })
    return { source: t.providerName, model: t.info?.name ?? t.model, pays: t.provider === 'antigravity' ? 'plan' : t.provider === 'elevenlabs' ? 'credits' : 'each', usd, ...(usd != null && t.info?.price?.from && { from: true }) }
  }

  private get memoryOn(): boolean {
    return !!this.o.memory && this.settings.memory.enabled && this.bot?.memory !== 'off'
  }

  private modelInfoTried = new Set<string>()

  /**
   * The context window and price come from the model list; fetch it once if nothing has yet. Also
   * for the fallbacks (to compare context sizes) and the mixture models (for their cost).
   */
  private async loadModelInfo(): Promise<void> {
    const refs = [this.model, ...this.settings.models.fallbacks]
    if (this.mixing) refs.push(...this.settings.moa.proposers, this.settings.moa.aggregator!)
    const providers = new Set<string>()
    for (const ref of refs) {
      const key = modelKey(ref)
      if (this.modelInfoTried.has(key) || !this.registry.has(ref.providerId) || this.registry.cachedModel(ref.providerId, ref.modelId)) continue
      this.modelInfoTried.add(key)
      providers.add(ref.providerId)
    }
    if (!providers.size) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, 5000)))
    await Promise.race([Promise.all([...providers].map((id) => this.registry.models(id).catch(() => undefined))), timeout])
    clearTimeout(timer)
  }

  private contextLength(ref: ModelRef = this.model): number {
    const override = this.settings.models.overrides[modelKey(ref)]?.contextLength
    return (
      override ??
      this.registry.cachedModel(ref.providerId, ref.modelId)?.contextLength ??
      this.settings.models.defaultContextLength
    )
  }

  private requestParams(ref: ModelRef = this.model): Pick<ChatRequest, 'temperature' | 'maxTokens' | 'reasoningEffort' | 'replayReasoning' | 'speed'> {
    const m = this.settings.models
    const o = m.overrides[modelKey(ref)] ?? {}
    return {
      temperature: o.temperature ?? m.temperature ?? undefined,
      maxTokens: o.maxTokens ?? m.maxTokens ?? undefined,
      // The model's own setting (the thinking picker) wins over the bot's, which wins over the default.
      reasoningEffort: o.reasoningEffort ?? this.bot?.thinking ?? m.reasoningEffort ?? undefined,
      replayReasoning: o.replayReasoning,
      speed: this.o.permissions.mode === 'plan' && this.settings.agent.batchInPlanMode ? 'batch' : o.speed === 'standard' ? undefined : o.speed,
    }
  }

  private promptInput(tools: Tool[], ref: ModelRef): SystemPromptInput {
    return {
      cwd: this.session.meta.cwd,
      project: this.o.project?.(),
      mode: this.o.permissions.mode,
      afk: this.o.permissions.afk,
      sandbox: this.sandboxWanted && tools.some((t) => t.name === 'bash') && (this.sandboxNamed ? 'named' : true),
      model: ref.modelId,
      instructionFiles: this.settings.agent.projectInstructionFiles,
      customInstructions: this.settings.agent.customInstructions,
      override: this.settings.agent.systemPromptOverride,
      toolNames: tools.map((t) => t.name),
      subagent: this.o.subagent,
      contextLength: this.contextLength(ref),
      env: this.env,
      lean: this.leanPrompt(ref),
      memory: this.memoryOn ? this.promptMemory() : undefined,
      bot: this.bot && { name: this.bot.name, persona: this.bot.persona },
      character: this.face === 'ali' ? 'Ali' : undefined,
      helping: !!this.session.meta.work || !!this.o.subagent,
      profile: this.settings.profile,
      skills: this.allowedSkills && withoutDoubles(this.allowedSkills).map((s) => ({ name: s.name, description: s.description })),
    }
  }

  private systemPrompt(tools: Tool[], ref: ModelRef = this.model): string {
    const prompt = buildSystemPrompt(this.promptInput(tools, ref))
    const extra = this.o.subagent ? undefined : this.o.extraPrompt?.()
    return extra ? `${prompt}\n\n${extra}` : prompt
  }

  /** What a program that runs this chat should know from the start (acp/chat.ts). */
  background(program: string, tools: Tool[]): string {
    return buildBackground(this.promptInput(tools, this.model), this.name, program, this.o.extraPrompt?.())
  }

  private promptMemory(): { global: string[]; project: string[]; bot?: string[] } {
    const own = this.bot?.memory === 'own'
    return { global: this.memory('global'), project: this.memory('project'), ...(own ? { bot: this.memoryAccess().list('bot') } : {}) }
  }

  /**
   * The tools that fit the model. Tool definitions are sent with every request; a big MCP server
   * (GitHub's 46 tools are ~14K tokens) fills a small local model's context and makes each reply
   * take minutes. Past TOOL_BUDGET of the context, MCP tools are left out, then extension tools.
   */
  private fitTools(tools: Tool[], ref: ModelRef): Tool[] {
    const budget = this.contextLength(ref) * TOOL_BUDGET
    const size = (list: Tool[]) => list.reduce((n, t) => n + toolTokens(t), 0)
    if (size(tools) <= budget) return tools
    let kept = tools.filter((t) => t.source !== 'mcp')
    if (size(kept) > budget) kept = kept.filter((t) => !t.source || t.source === 'builtin')
    const dropped = tools.length - kept.length
    const key = `${modelKey(ref)}:${dropped}`
    if (dropped && this.trimNoticed !== key) {
      this.trimNoticed = key
      const what = kept.some((t) => t.source === 'user' || t.source === 'project') || !tools.some((t) => t.source === 'user' || t.source === 'project') ? 'MCP' : 'MCP and extension'
      this.emit({ type: 'notice', level: 'info', text: `Left out ${dropped} ${what} tools for ${ref.modelId}: they don't fit its ${Math.round(this.contextLength(ref) / 1024)}K context. A model with a larger context gets them all.` })
    }
    return kept
  }
  private trimNoticed = ''

  /** Small and free models follow a short prompt better than the full one. */
  private leanPrompt(ref: ModelRef = this.model): boolean {
    const style = this.settings.models.overrides[modelKey(ref)]?.promptStyle ?? this.settings.agent.promptStyle
    if (style !== 'auto') return style === 'lean'
    const id = ref.modelId
    return id === 'openrouter/free' || id.endsWith(':free') || !!this.registry.cachedModel(ref.providerId, id)?.free
  }

  private memory(scope: 'global' | 'project'): string[] {
    return this.o.memory?.list(scope, this.memoryKey) ?? []
  }

  private recordUsage(ref: ModelRef, usage: Usage): UsageRecord {
    const info = this.registry.cachedModel(ref.providerId, ref.modelId)
    const record: UsageRecord = {
      ts: Date.now(),
      sessionId: this.usageId,
      providerId: ref.providerId,
      modelId: ref.modelId,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      cachedTokens: usage.cachedTokens ?? 0,
      cost: computeCost(usage, info?.pricing),
      ...(usage.apiCost != null && { apiCost: usage.apiCost }),
    }
    this.o.usage.record(record)
    return record
  }

  /** Records a side request's usage (a mixture model) and shows the new totals; the chat's context figure stays. */
  private reportUsage(ref: ModelRef, usage: Usage) {
    const record = this.recordUsage(ref, usage)
    this.emit({ type: 'usage', record, summary: this.o.usage.summary(this.usageId), contextTokens: this.session.lastPromptTokens ?? 0, contextLength: this.contextLength() })
  }

  private modelName(ref: ModelRef): string {
    return shortModelName(ref, this.registry.has(ref.providerId) ? this.registry.cachedModel(ref.providerId, ref.modelId)?.name : undefined)
  }

  private provider(ref: ModelRef): Provider {
    if (!this.registry.has(ref.providerId)) throw new ProviderUnavailableError(ref.providerId)
    return this.registry.get(ref.providerId)
  }

  /**
   * Runs a background request (title, memory review, summary) on `primary`, moving down the
   * fallback list when it fails in a way another model can fix.
   */
  private async withFallback<T>(primary: ModelRef, fn: (provider: Provider, ref: ModelRef) => Promise<T>): Promise<T> {
    let last: unknown
    for (const ref of fallbackChain(primary, this.settings.models.fallbacks, new Set())) {
      try {
        return await fn(this.provider(ref), ref)
      } catch (err) {
        last = err
        const kind = failoverKind(err)
        if (kind !== 'next' && kind !== 'skip') throw err
      }
    }
    throw last
  }

  /** Send a user message and run the agent until it finishes, is stopped, or hits a limit. */
  async send(text: string, attach: { files?: FileAttachment[]; images?: ImageAttachment[] } = {}): Promise<TurnEndReason> {
    if (this.abort) throw new Error('Agent is already running')
    const abort = (this.abort = new AbortController())
    this.emit({ type: 'turn_start' })
    const files = attach.files?.length ? attach.files : undefined
    const images = attach.images?.length ? attach.images : undefined
    if (this.session.messages.length === 0 && this.session.meta.title === 'New chat') {
      this.session.meta.title = titleFrom(text || [...(files ?? []), ...(images ?? [])].map((f) => f.name).join(', '))
      if (text.trim() && !this.o.subagent) void this.autoTitle(text, this.session.meta.title)
    }
    if (images && this.registry.cachedModel(this.model.providerId, this.model.modelId)?.supportsImages === false) {
      this.emit({ type: 'notice', level: 'warn', text: `${this.model.modelId} can't see images, so they are left out of what it's sent. Pick a vision model with ⌘/Ctrl+K.` })
    }
    this.repairInterrupted()
    // Left over from a turn the app's end cut off.
    if (this.session.asides?.length) void this.takeAsides(null)
    const note = [this.session.pendingNote, this.started || this.o.subagent ? undefined : this.resumeNote()].filter(Boolean).join('\n\n')
    this.started = true
    this.session.pendingNote = undefined
    this.push({ role: 'user', content: text, ...(files ? { files } : {}), ...(images ? { images } : {}), ...(note ? { note } : {}) })
    this.turnAt = this.session.messages.length - 1
    return this.run(abort)
  }

  /**
   * Runs the last request again after it failed: drops a reply that broke off and continues from
   * the last user message or tool result, without adding a message.
   */
  async retry(): Promise<TurnEndReason> {
    if (this.abort) throw new Error('Agent is already running')
    this.started = true
    this.repairInterrupted()
    const last = this.session.messages.at(-1)
    if (last?.role === 'assistant' && !last.toolCalls?.length && last.content.endsWith('[interrupted]')) this.session.messages.pop()
    const end = this.session.messages.at(-1)
    if (!end || end.role === 'assistant') throw new Error('Nothing to retry: the last request finished.')
    const abort = (this.abort = new AbortController())
    this.emit({ type: 'turn_start' })
    this.turnAt = this.session.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic)
    this.save()
    return this.run(abort)
  }

  /**
   * Replaces the user message at `index` with `text` and runs from there; later messages are
   * dropped. With `revert`, files changed by the dropped turns are restored first.
   */
  async editAndResend(index: number, text: string, opts: { revert?: boolean } = {}): Promise<TurnEndReason> {
    if (this.abort) throw new Error('Agent is already running')
    const m = this.session.messages[index]
    if (m?.role !== 'user' || m.synthetic) throw new Error('Only your own messages can be edited.')
    rewind(this.session, index, !!opts.revert, this.warn)
    this.save()
    return this.send(text, { files: m.files, images: m.images })
  }

  /** Turns that changed files, with the files they changed. */
  get checkpoints(): Checkpoint[] {
    return this.session.checkpoints ?? []
  }

  /** Turns whose changes were reverted (whole or file by file), with the files put back. */
  get undone(): UndoneTurn[] {
    return this.session.undone ?? []
  }

  /**
   * Puts the files a turn changed back the way they were before it (or just `file`). The model is
   * told with the next message. Returns the paths restored.
   */
  revert(at: number, file?: string): string[] {
    if (this.abort) throw new Error('Wait for the turn to finish, or stop it, before reverting.')
    const restored = revertTurn(this.session, at, file, this.warn)
    for (const f of restored) this.readFiles.delete(f)
    this.save()
    return restored
  }

  private readonly warn = (text: string) => this.emit({ type: 'notice', level: 'warn', text })

  /** Keeps a file's content from before the running turn first touched it. */
  private checkpoint(abs: string, before: string | null) {
    if (!this.o.subagent) keepForUndo(this.session, this.turnAt, abs, before)
  }

  private async run(abort: AbortController): Promise<TurnEndReason> {
    let reason: TurnEndReason = 'max_steps'
    this.warnedNoTools = false
    this.env = gatherEnvironment(this.session.meta.cwd, { shell: this.settings.agent.shell })
    this.reminders.startTurn(this.o.permissions.mode, this.o.permissions.afk)
    this.repeats.startTurn()
    this.repeatNote = null
    this.failedCalls = []
    this.unchecked = new Set()
    this.editedThisTurn = false
    this.askedUser = false
    this.afkQuestions = []
    this.afkSkips = []
    if (!this.o.subagent) this.o.permissions.takeAfkSkips()
    this.skipped = new Set()
    this.session.turn = { state: 'running', at: Date.now() }
    this.session.touched = {}
    this.save()
    await this.loadModelInfo()
    let nudges = 0
    let lastReview = ''
    /** This step only looks at what was said after the job was done. */
    let tail = false
    try {
      for (let step = 0; step < this.settings.agent.maxStepsPerTurn; step++) {
        // Stop may come between steps (during a review nudge, model info, or compaction).
        if (abort.signal.aborted) {
          reason = 'aborted'
          break
        }
        const budget = checkBudget(this.o.usage.summary(this.usageId), this.settings.usage)
        if (!budget.ok) {
          const msg = `${budget.which === 'session' ? 'Session' : 'Daily'} budget reached ($${budget.spent.toFixed(4)} of $${budget.limit.toFixed(2)}).`
          if (this.settings.usage.budgetAction === 'stop') {
            this.emit({ type: 'notice', level: 'warn', text: `${msg} Stopping. Raise the limit in Settings › Usage.` })
            reason = 'budget'
            break
          }
          if (step === 0) this.emit({ type: 'notice', level: 'warn', text: msg })
        }

        // What was written meanwhile joins here, where no tool call waits for its result.
        this.takeWaiting()
        if (await this.takeAsides(abort.signal, tail)) this.repeats.startTurn()
        if (abort.signal.aborted) {
          reason = 'aborted'
          break
        }
        await this.maybeCompact(abort.signal)
        this.injectReminders()
        const current = (this.stepAbort = new AbortController())
        const signal = AbortSignal.any([abort.signal, current.signal])
        const interrupted = () => current.signal.aborted && !abort.signal.aborted
        let out: Awaited<ReturnType<Agent['step']>>
        try {
          // With Mixture of Agents on, a final answer is held back and becomes the mixture's draft.
          out = await this.step(signal, this.mixing || tail)
        } catch (err) {
          if (!interrupted()) throw err
          continue
        }
        const { calls: toolCalls, draft } = out
        const last = tail
        tail = false
        if (interrupted()) {
          if (draft) this.pushDraft(draft)
          for (const c of toolCalls) this.interrupted(c)
          continue
        }
        // A provider may end its stream quietly on abort instead of throwing.
        if (abort.signal.aborted) {
          if (draft) this.pushDraft(draft)
          for (const c of toolCalls) this.interrupted(c)
          reason = 'aborted'
          break
        }
        if (!toolCalls.length) {
          const review = nudges < MAX_REVIEWS ? this.reviewPrompt(draft?.content ?? this.lastAssistantText()) : null
          // The same reasons twice means the model already answered them; don't loop.
          if (review && review.key !== lastReview) {
            if (draft) this.pushDraft(draft)
            nudges++
            lastReview = review.key
            this.push({ role: 'user', content: review.text, synthetic: 'review' })
            continue
          }
          // After what was said meanwhile, "OK" means there was nothing left to add.
          if (draft && last && nothingLeft(draft.content)) this.emit({ type: 'stream_reset' })
          else if (draft && !this.mixing) this.pushDraft(draft)
          else if (draft) await this.finishMixed(draft, abort.signal)
          if (this.session.asides?.length) {
            tail = true
            continue
          }
          // Something came that has to be taken up, such as a job that is done.
          if (this.waiting.some((w) => w.wakes)) continue
          reason = 'done'
          break
        }
        for (let i = 0; i < toolCalls.length; ) {
          if (signal.aborted) {
            // Every tool call must get a result or the next request is invalid.
            for (const c of toolCalls.slice(i)) this.interrupted(c)
            break
          }
          // Consecutive read-only calls (reads, searches, subagents) run in parallel.
          let j = i
          while (j < toolCalls.length && this.parallelSafe(toolCalls[j])) j++
          if (j - i > 1) {
            await this.runParallel(toolCalls.slice(i, j), signal)
            i = j
          } else await this.runTool(toolCalls[i++], signal)
        }
        if (abort.signal.aborted) {
          reason = 'aborted'
          break
        }
        if (interrupted()) continue
        const verdict = this.repeats.observe(this.stepRecord(toolCalls))
        if (verdict.action === 'nudge') this.repeatNote = repeatNudge(verdict.what, verdict.count)
        else if (verdict.action === 'stop') {
          reason = 'repeating'
          this.emit({ type: 'notice', level: 'warn', text: `Stopped: the model repeated ${verdict.what} ${verdict.count} times with the same result. Send "continue" to keep going.` })
          break
        }
      }
      const open = this.unfinishedTodos()
      if (reason === 'done' && open.length) {
        const total = this.session.todos?.length ?? 0
        this.emit({ type: 'notice', level: 'warn', text: `${open.length} of ${total} checklist items not completed: ${open.map((t) => t.content).join('; ')}` })
      }
      if (reason === 'max_steps') {
        this.emit({
          type: 'notice',
          level: 'warn',
          text: `Stopped after ${this.settings.agent.maxStepsPerTurn} steps (Settings › Agent › Agent limits). Send "continue" to keep going.`,
        })
      }
    } catch (err) {
      if (abort.signal.aborted) reason = 'aborted'
      else {
        reason = 'error'
        this.emit({ type: 'error', message: (err as Error).message })
      }
    } finally {
      await this.takeAsides(null)
      // Came as the turn was ending: it gets one of its own.
      const late = reason === 'done' ? this.waiting.filter((w) => w.wakes) : []
      this.waiting = this.waiting.filter((w) => !late.includes(w))
      this.takeWaiting()
      this.busyWith.clear()
      this.stepAbort = null
      this.abort = null
      this.browser?.done()
      this.session.turn = { state: reason, at: Date.now() }
      this.save()
      this.emit({ type: 'turn_end', reason })
      for (const w of late) void this.wake(w.message)
    }
    // Runs after the turn has ended, so it never holds it up.
    if (reason === 'done' && this.memoryOn && this.settings.memory.autoReview && !this.o.subagent) void this.reviewMemory()
    return reason
  }

  /** The step that made `calls`, with their results, for repeat detection. */
  private stepRecord(calls: ToolCall[]) {
    const ids = new Set(calls.map((c) => c.id))
    const msgs = this.session.messages
    const results = new Map<string, string>()
    let text = ''
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i]
      if (m.role === 'tool' && ids.has(m.toolCallId)) results.set(m.toolCallId, m.content)
      else if (m.role === 'assistant' && m.toolCalls?.some((c) => ids.has(c.id))) {
        text = m.content
        break
      }
    }
    return { text, calls: calls.map((c) => ({ name: c.name, arguments: c.arguments, result: results.get(c.id) ?? '' })) }
  }

  private unfinishedTodos(): TodoItem[] {
    return (this.session.todos ?? []).filter((t) => t.status !== 'completed')
  }

  /**
   * Adds a hidden `<system-reminder>` note before the next request when something changed that the
   * model should know: open todos going stale, files edited outside the agent, mode switches, budget
   * or context running out. Only after tool results, so a user message is never followed by another.
   */
  private injectReminders() {
    const last = this.session.messages.at(-1)
    if (last?.role !== 'tool') return
    const budget = this.settings.usage
    const summary = this.o.usage.summary(this.usageId)
    const notes = this.reminders.collect({
      mode: this.o.permissions.mode,
      afk: this.o.permissions.afk,
      todos: this.session.todos ?? [],
      hasTodoTool: this.activeTools().some((t) => t.name === 'todo_write'),
      budget: [
        budget.sessionBudgetUsd != null ? { label: 'chat', spent: summary.session.cost, limit: budget.sessionBudgetUsd } : null,
        budget.dailyBudgetUsd != null ? { label: 'daily', spent: summary.today.cost, limit: budget.dailyBudgetUsd } : null,
      ].filter((b) => b !== null),
      context: { used: this.session.lastPromptTokens ?? 0, length: this.contextLength() },
    })
    if (this.repeatNote) notes.push(this.repeatNote)
    this.repeatNote = null
    if (!notes.length) return
    const content = notes.map((n) => `<system-reminder>\n${n}\n</system-reminder>`).join('\n')
    this.push({ role: 'user', content, synthetic: 'reminder' })
  }

  private lastAssistantText(): string {
    const m = this.session.messages.at(-1)
    return m?.role === 'assistant' ? m.content : ''
  }

  /** What the model should account for before ending the turn (with a key naming the reasons), or null if nothing. */
  private reviewPrompt(finalText: string): { text: string; key: string } | null {
    const open = this.unfinishedTodos()
    const failed = [...new Set(this.failedCalls)]
    const canCheck = !this.o.subagent && this.o.permissions.mode !== 'plan' && this.activeTools().some((t) => t.name === 'bash')
    const cwd = this.session.meta.cwd
    // A job with a check has it run by the app once it ends.
    const edited = canCheck && !this.session.meta.work?.check ? [...this.unchecked].filter(isCodePath).map((f) => path.relative(cwd, f) || f) : []
    const askBack =
      !this.o.subagent && this.o.permissions.mode !== 'plan' && !this.askedUser && (this.editedThisTurn || open.length > 0) && asksToContinue(finalText)
    if (!this.o.subagent) this.afkSkips.push(...this.o.permissions.takeAfkSkips())
    const afkNotes = this.o.permissions.afk && !this.o.subagent ? this.afkNotes() : []
    if (!open.length && !failed.length && !edited.length && !askBack && !afkNotes.length) return null
    const parts = ['[Automatic check before you finish]']
    if (open.length) parts.push(`These checklist items are not completed:\n${open.map((t) => `- ${t.content} (${t.status})`).join('\n')}`)
    if (failed.length) parts.push(`These tool calls failed:\n${failed.map((f) => `- ${f}`).join('\n')}`)
    if (open.length || failed.length) {
      parts.push(
        'Finish what you still can. For anything you cannot do, say so plainly in your final reply: which step, why, and what you did instead. Do not claim everything is done. Update the checklist to match.',
      )
    }
    if (edited.length) {
      const list = edited.length > 5 ? `${edited.slice(0, 5).join(', ')} and ${edited.length - 5} more` : edited.join(', ')
      parts.push(`You edited ${list} but ran no command afterwards. Run the project's checks, or say why you can't.`)
    }
    if (askBack) parts.push("Don't ask whether to continue. Keep going, or use ask_user if you really need a decision.")
    if (afkNotes.length) {
      parts.push(
        `The user is away. End your final reply with a section titled "Assumptions and skipped approvals" that lists each of these, so they can check them when they are back:\n${afkNotes.map((n) => `- ${n}`).join('\n')}`,
      )
    }
    const key = JSON.stringify([open.map((t) => [t.content, t.status]), failed, edited, askBack, afkNotes])
    return { text: parts.join('\n\n'), key }
  }

  /** What AFK mode decided for the user this turn: questions it answered itself and approvals it skipped. */
  private afkNotes(): string[] {
    const skips = this.afkSkips.map((s) => `Ran without approval (${s.reason}): ${s.tool} ${s.subject}`)
    return [...this.afkQuestions.map((q) => `Question not asked: ${q}`), ...skips].slice(0, MAX_AFK_NOTES)
  }

  /** Gives every tool call of the last assistant message a result, e.g. after the app stopped mid-turn, so the next request is valid. */
  private repairInterrupted() {
    const msgs = this.session.messages
    let i = msgs.length - 1
    while (i >= 0 && msgs[i].role === 'tool') i--
    const m = msgs[i]
    if (m?.role !== 'assistant' || !m.toolCalls?.length) return
    const answered = new Set(msgs.slice(i + 1).map((t) => (t.role === 'tool' ? t.toolCallId : '')))
    for (const c of m.toolCalls) {
      if (!answered.has(c.id)) this.push({ role: 'tool', toolCallId: c.id, name: c.name, content: 'Interrupted: the app stopped before this call finished.' })
    }
  }

  /** A note about a turn that didn't finish, for the first message after the chat was loaded. Null when it ended normally. */
  private resumeNote(): string | null {
    const turn = this.session.turn
    if (!turn || turn.state === 'done') return null
    const ended: Record<string, string> = {
      running: 'cut off: the app stopped while it was running',
      aborted: 'stopped by the user',
      error: 'stopped by an error',
      max_steps: 'stopped at the step limit',
      repeating: 'stopped because the same call kept repeating',
      budget: 'stopped by the budget limit',
    }
    const lines = [`The previous turn did not finish: it was ${ended[turn.state] ?? turn.state}.`]
    const touched = Object.entries(this.session.touched ?? {})
    const cwd = this.session.meta.cwd
    const changed = touched.filter(([f, m]) => fileMtime(f) !== m).map(([f]) => path.relative(cwd, f) || f)
    if (touched.length) lines.push(`Files it changed: ${touched.slice(-10).map(([f]) => path.relative(cwd, f) || f).join(', ')}.`)
    if (changed.length) lines.push(`Changed on disk since (or missing): ${changed.slice(0, 10).join(', ')}.`)
    const open = this.unfinishedTodos()
    if (open.length) lines.push(`Open checklist items:\n${open.map((t) => `- ${t.content} (${t.status})`).join('\n')}`)
    lines.push(
      "If the user's message continues that task, check the files against the last step you verified, recheck anything that changed, and continue without asking the user to restate it. Otherwise, follow the new message.",
    )
    return lines.join('\n')
  }

  /**
   * One model step: the chat's model, then each fallback in order when it fails in a way another
   * model can fix. Appends the assistant message and returns its tool calls. With `hold`, a final
   * answer (no tool calls) isn't streamed or appended but returned as a draft.
   */
  private async step(signal: AbortSignal, hold = false): Promise<{ calls: ToolCall[]; draft?: Draft }> {
    const all = this.activeTools()
    const main = { ...this.model }
    const chain = fallbackChain(main, this.settings.models.fallbacks, this.skipped)
    if (!chain.length) chain.push(main)
    const failed: string[] = []
    let emptyRetried = false
    for (let i = 0; ; i++) {
      const ref = chain[i]
      const partial = { content: '' }
      try {
        const tools = this.fitTools(all, ref)
        const out = await this.request(ref, tools, signal, hold, partial)
        const { content, reasoning, calls, usage, extra } = out
        // Small thinking models sometimes stop right after thinking, with no answer. Ask once more.
        if (!content.trim() && !calls.length && !signal.aborted && !emptyRetried) {
          emptyRetried = true
          if (usage) this.recordUsage(ref, usage)
          i--
          continue
        }
        const draft = hold && !calls.length ? { ref, content, reasoning, extra } : undefined
        if (!draft) this.push({ role: 'assistant', content, ...(calls.length ? { toolCalls: calls } : {}), ...(reasoning ? { reasoning } : {}), ...(extra ? { extra } : {}) })
        if (usage) {
          // Usage counts against the model that actually answered.
          const record = this.recordUsage(ref, usage)
          this.session.lastPromptTokens = usage.promptTokens + usage.completionTokens
          this.emit({ type: 'usage', record, summary: this.o.usage.summary(this.usageId), contextTokens: this.session.lastPromptTokens, contextLength: this.contextLength(ref) })
        }
        return { calls, draft }
      } catch (err) {
        const kind = failoverKind(err, signal)
        // Not found, no key, not connected: no point trying it again this turn.
        if (kind === 'skip') this.skipped.add(modelKey(ref))
        const next = kind ? chain.findIndex((c, j) => j > i && (kind !== 'context' || this.contextLength(c) > this.contextLength(ref))) : -1
        if (next < 0) {
          // Keep whatever was streamed before the interruption.
          if (partial.content.trim() && !hold) this.push({ role: 'assistant', content: partial.content + '\n\n[interrupted]' })
          if (!failed.length || !(err instanceof Error)) throw err
          const note = ` Fallback models tried first: ${failed.join(', ')}.`
          throw err instanceof ProviderError ? new ProviderError(err.message + note, err.status, err.retryable) : new Error(err.message + note)
        }
        const why = failureLabel(err)
        failed.push(`${this.modelName(ref)} (${why})`)
        const to = chain[next]
        this.emit({ type: 'stream_reset' })
        this.emit({ type: 'fallback', from: ref, to, reason: why, text: `${this.modelName(ref)} failed (${why}). Continued on ${this.modelName(to)}.` })
        i = next - 1
      }
    }
  }

  /** One request to one model, with retries for replies that broke off and one summary on overflow. */
  private async request(ref: ModelRef, tools: Tool[], signal: AbortSignal, hold: boolean, partial: { content: string }) {
    const provider = this.provider(ref)
    const info = this.registry.cachedModel(ref.providerId, ref.modelId)
    if (info && !info.supportsTools && !this.warnedNoTools) {
      this.warnedNoTools = true
      this.emit({ type: 'notice', level: 'warn', text: `${ref.modelId} doesn't advertise tool support; it may not be able to act.` })
    }

    let content = ''
    let reasoning = ''
    let calls: ToolCall[] = []
    let usage: Usage | undefined
    let extra: Record<string, unknown> | undefined
    const retries = this.settings.agent.requestRetries
    /** What was tried to make the chat fit: nothing, a summary, then leaving the oldest part out. */
    let made = 0
    const key = modelKey(ref)
    for (let attempt = 0; ; attempt++) {
      // A model that can't see images gets a text note in their place, so one image doesn't break the chat.
      const blind = info?.supportsImages === false || this.noImages.has(key)
      const history = blind && hasImages(this.session.messages) ? withoutImages(this.session.messages) : this.session.messages
      // Many models want the user to speak first; in the main chat a morning brief can come before that.
      const sent: ChatMessage[] = history[0]?.role === 'assistant' ? [{ role: 'user', content: '(The app opened this chat.)' }, ...history] : history
      content = ''
      reasoning = ''
      calls = []
      usage = undefined
      extra = undefined
      partial.content = this.writing = ''
      try {
        for await (const ev of provider.chat({
          model: ref.modelId,
          messages: [{ role: 'system', content: this.systemPrompt(tools, ref) }, ...sent],
          tools: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })),
          signal,
          stallMs: this.settings.agent.stallTimeoutSec * 1000,
          ...this.requestParams(ref),
        })) {
          if (ev.type === 'text') {
            content += ev.delta
            partial.content = this.writing = content
            // A held answer may be replaced by the mixture, so it isn't shown while it streams.
            if (!hold) this.emit(ev)
          } else if (ev.type === 'reasoning') {
            reasoning += ev.delta
            this.emit(ev)
          } else if (ev.type === 'tool_call') calls.push(ev.call)
          else if (ev.type === 'usage') usage = ev.usage
          else if (ev.type === 'extra') extra = ev.extra
          else if (ev.type === 'status') this.emit({ type: 'notice', level: 'info', text: ev.text })
          else if (ev.type === 'tool_input' && !hold) this.emit(ev)
        }
        return { content, reasoning, calls, usage, extra }
      } catch (err) {
        // The model rejected the images: leave them out for the rest of this chat and try again.
        if (!blind && !signal.aborted && hasImages(this.session.messages) && isImageUnsupported(err)) {
          this.noImages.add(key)
          this.emit({ type: 'stream_reset' })
          this.emit({ type: 'notice', level: 'warn', text: `${this.modelName(ref)} can't see images, so they are left out of what it's sent. Pick a vision model with ⌘/Ctrl+K.` })
          continue
        }
        // A reply that broke off midway (overloaded upstream, common on free models) is retried from scratch.
        if (err instanceof ProviderError && err.retryable && !signal.aborted && attempt < retries) {
          this.emit({ type: 'stream_reset' })
          this.emit({ type: 'notice', level: 'info', text: `${err.message} Retrying (${attempt + 1}/${retries})…` })
          await sleep(1000 * 2 ** attempt, signal)
          if (signal.aborted) throw signal.reason ?? new Error('Interrupted by user')
          continue
        }
        // Too long for the model: summarize older history and try again, then leave the oldest part out.
        if (isContextOverflow(err) && made < 2 && !signal.aborted) {
          this.emit({ type: 'stream_reset' })
          if (made++ === 0) {
            this.emit({ type: 'notice', level: 'info', text: 'The conversation no longer fits the model. Summarizing older messages and retrying…' })
            if (await this.makeRoom(signal)) continue
          }
          made = 2
          if (this.dropOldest()) continue
        }
        throw err
      }
    }
  }

  private pushDraft(d: Draft) {
    this.push({ role: 'assistant', content: d.content, ...(d.reasoning ? { reasoning: d.reasoning } : {}), ...(d.extra ? { extra: d.extra } : {}) })
  }

  /**
   * Mixture of Agents: the proposers answer the conversation in parallel (text only), then the
   * aggregator writes the reply from their answers and the chat model's draft. If no proposer
   * answers, or the aggregator fails, the draft is the reply.
   */
  private async finishMixed(draft: Draft, signal: AbortSignal): Promise<void> {
    const cfg = this.settings.moa
    const aggregator = cfg.aggregator!
    const budget = checkBudget(this.o.usage.summary(this.usageId), this.settings.usage)
    if (!budget.ok && this.settings.usage.budgetAction === 'stop') {
      this.pushDraft(draft)
      this.emit({ type: 'notice', level: 'info', text: 'Budget reached, so this reply was not mixed from other models.' })
      return
    }
    const transcript = mixtureTranscript(this.session.messages)
    const lang = this.settings.profile.language
    this.emit({ type: 'mixing', phase: 'proposing', models: cfg.proposers })
    const proposals = await runProposers(cfg.proposers, async (ref) => {
      const { text, usage } = await collectText(this.provider(ref), ref.modelId, proposerMessages(transcript, lang), signal)
      if (usage) this.reportUsage(ref, usage)
      return text
    })
    if (signal.aborted) {
      this.pushDraft(draft)
      throw signal.reason ?? new Error('Interrupted by user')
    }
    const answered = proposals.filter((p) => p.content)
    if (!answered.length) {
      this.pushDraft(draft)
      this.emit({ type: 'notice', level: 'warn', text: "None of the mixture models answered, so this is the chat model's own reply." })
      return
    }
    const withDraft = !!draft.content.trim()
    const answers = [
      ...(withDraft ? [{ label: `the agent's draft, ${this.modelName(draft.ref)}`, content: draft.content }] : []),
      ...answered.map((p) => ({ label: this.modelName(p.model), content: p.content! })),
    ]
    this.emit({ type: 'mixing', phase: 'combining', models: [aggregator] })
    let streamed = false
    try {
      const { text, usage } = await collectText(this.provider(aggregator), aggregator.modelId, aggregatorMessages(transcript, answers, lang), signal, (delta) => {
        streamed = true
        this.emit({ type: 'text', delta })
      })
      if (usage) this.reportUsage(aggregator, usage)
      if (!text) throw new Error('empty reply')
      this.push({
        role: 'assistant',
        content: text,
        moa: { aggregator, proposals, ...(withDraft ? { draft: { model: draft.ref, content: draft.content } } : {}) },
      })
    } catch (err) {
      if (streamed) this.emit({ type: 'stream_reset' })
      this.pushDraft(draft)
      if (signal.aborted) throw err
      this.emit({ type: 'notice', level: 'warn', text: `${this.modelName(aggregator)} couldn't combine the answers (${failureLabel(err)}), so this is the chat model's own reply.` })
    }
  }

  private sessionAccess(): SessionAccess | undefined {
    const store = this.o.sessions
    if (!store) return undefined
    // A subagent's own chat is never saved; it leaves out its parent's instead.
    return { list: (opts) => store.list(opts), load: (id) => store.load(id), exclude: this.o.subagent?.parentSessionId ?? this.session.meta.id }
  }

  private toolContext(callId: string, signal: AbortSignal): ToolContext {
    return {
      cwd: this.session.meta.cwd,
      signal,
      readFiles: this.readFiles,
      toolOutputMaxChars: this.settings.agent.toolOutputMaxChars,
      bashTimeoutSec: this.settings.agent.bashTimeoutSec,
      shell: this.settings.agent.shell,
      setTodos: (todos) => {
        this.session.todos = todos
        this.emit({ type: 'todos', todos })
      },
      progress: (text) => this.emit({ type: 'tool_progress', callId, text }),
      memory: this.memoryOn ? this.memoryAccess() : undefined,
      jobs: this.jobs,
      browser: this.browserAccess(),
      skills: this.skills && {
        list: this.allowedSkills ?? [],
        dirs: {
          user: this.o.userSkillsDir ?? path.join(USER_EXT_DIR, 'skills'),
          project: path.join(projectExtDir(this.session.meta.cwd), 'skills'),
        },
        ...(this.o.learnSkill && {
          learn: (id: string, abort: AbortSignal) => this.o.learnSkill!.learn(id, abort),
        }),
        added: (skill) => {
          // A project skill keeps winning over a user skill with the same name, as in the loader.
          const shadowed = this.skills?.some((s) => s.name === skill.name && s.source === 'project' && skill.source !== 'project')
          if (shadowed) return
          this.skills = [...(this.skills ?? []).filter((s) => s.name !== skill.name), skill].sort((a, b) => a.name.localeCompare(b.name))
        },
      },
      sessions: this.sessionAccess(),
      webSearch: this.webSearchConfig(),
      mail: this.o.mail,
      notes: this.o.notes,
      media: this.mediaAccess(callId),
      runSubagent: this.o.subagent ? undefined : (input) => this.runSubagent(callId, input, signal),
      askUser: this.o.askUser && !this.o.subagent ? (q) => this.o.askUser!({ ...q, callId }) : undefined,
      unattended: (q) => {
        if (!this.o.permissions.afk) return null
        if (this.afkQuestions.length < MAX_AFK_NOTES) this.afkQuestions.push(`${q.question} (options: ${q.options.join(' / ')})`)
        return 'Nobody is watching: the user is away and cannot answer. Pick the most reasonable option yourself (your recommended one if you gave one), carry on, and list this choice as an assumption at the end of your final reply.'
      },
      checkpoint: (abs, before) => this.checkpoint(abs, before),
      checkAfterEdit: this.settings.tools.checkAfterEdit,
      checkTimeoutSec: this.settings.tools.checkTimeoutSec,
      sandbox: this.sandboxWanted ? { writable: this.settings.tools.sandbox.writable, named: this.sandboxNamed } : undefined,
    }
  }

  private webSearchConfig(): WebSearchConfig {
    const ws = this.settings.tools.webSearch
    const keyId = SEARCH_KEY_ID[ws.backend]
    const keys = { brave: this.o.secret?.('brave'), tavily: this.o.secret?.('tavily') }
    return { backend: ws.backend, searxngUrl: ws.searxngUrl, key: keyId ? this.o.secret?.(keyId) : undefined, keys }
  }

  /** Subagents count toward their parent chat's usage and budget. */
  private get usageId(): string {
    return this.o.subagent?.parentSessionId ?? this.session.meta.id
  }

  private interrupted(c: ToolCall) {
    this.push({ role: 'tool', toolCallId: c.id, name: c.name, content: 'Interrupted by user before running.' })
  }

  /** Read-only tools never ask, never change anything, so they can run side by side. */
  private parallelSafe(call: ToolCall): boolean {
    return !!this.activeTools().find((t) => t.name === call.name)?.readOnly
  }

  /** Subagents at once: the setting, but no more than the subagent model's provider serves at once for this key. */
  private subagentSlots(): number {
    const ref = this.settings.agent.subagents.model ?? this.model
    const cap = this.registry.has(ref.providerId) ? this.registry.cachedModel(ref.providerId, ref.modelId)?.maxConcurrent : undefined
    return Math.max(1, Math.min(this.settings.agent.subagents.maxParallel, cap ?? Infinity))
  }

  /**
   * Runs calls concurrently (at most 8 at once, subagents limited to `subagents.maxParallel`),
   * but adds their results to history in the order the model asked for them.
   */
  private async runParallel(calls: ToolCall[], signal: AbortSignal) {
    const taskSlots = semaphore(this.subagentSlots())
    const anySlots = semaphore(8)
    let prev: Promise<void> = Promise.resolve()
    await Promise.all(
      calls.map((c) => {
        const before = prev
        let done!: () => void
        prev = new Promise<void>((r) => (done = r))
        return (async () => {
          const releaseAny = await anySlots()
          const releaseTask = c.name === TASK_TOOL ? await taskSlots() : () => {}
          try {
            if (signal.aborted) {
              await before
              this.interrupted(c)
            } else await this.runTool(c, signal, before)
          } finally {
            releaseTask()
            releaseAny()
            done()
          }
        })()
      }),
    )
  }

  /** Runs a delegated task in a fresh, unsaved session and returns its final report. */
  private async runSubagent(callId: string, input: SubagentInput, signal: AbortSignal): Promise<ToolResult> {
    const cfg = this.settings.agent.subagents
    const readOnly = input.type === 'explore' || !cfg.allowWrite || this.o.permissions.mode === 'plan'
    // A bot's tool limits hold for the helpers it starts too.
    const tools = filterBotTools(this.tools, this.bot).filter((t) => t.name !== TASK_TOOL && t.name !== 'todo_write' && (!readOnly || t.readOnly))
    const model = cfg.model ?? this.model
    // An abort that came before the listener below would never reach the child.
    if (signal.aborted) return { content: 'Subagent interrupted by user.', isError: true }
    const progress = (text: string) => this.emit({ type: 'tool_progress', callId, text })
    let error = ''
    const child = new Agent({
      session: newSession(this.session.meta.cwd, model),
      registry: this.registry,
      tools,
      settings: { ...this.settings, agent: { ...this.settings.agent, maxStepsPerTurn: cfg.maxSteps } },
      usage: this.o.usage,
      permissions: this.o.permissions,
      // A bot with memory off keeps its helpers out of it too.
      memory: this.memoryOn ? this.o.memory : undefined,
      project: this.o.project,
      skills: this.allowedSkills,
      sessions: this.o.sessions,
      subagent: { description: input.description, parentSessionId: this.session.meta.id },
      confined: this.o.confined,
      // What it's asked to do was written by this chat's model.
      words: () => this.userWords(),
      jobs: this.jobs,
      secret: this.o.secret,
      mail: this.o.mail,
      notes: this.o.notes,
      // Approvals surface in the parent's task card; ids are prefixed to stay unique.
      askPermission: (req) =>
        this.o.askPermission({ ...req, callId: `${callId}/${req.callId}`, reason: `Subagent "${input.description}": ${req.reason}` }),
      onEvent: (e) => {
        if (e.type === 'tool_start' && e.name !== 'todo_write') progress(`→ ${e.name} ${e.subject}\n`)
        else if (e.type === 'tool_end' && e.result.isError) progress(`  ${e.denied ? 'denied' : 'failed'}: ${e.result.content.split('\n')[0].slice(0, 160)}\n`)
        else if (e.type === 'notice' || e.type === 'fallback') progress(`  ${e.text}\n`)
        else if (e.type === 'error') (error = e.message), progress(`  error: ${e.message}\n`)
        else if (e.type === 'usage') {
          // Keep the parent's usage display current while the subagent spends tokens.
          this.emit({ ...e, contextTokens: this.session.lastPromptTokens ?? 0, contextLength: this.contextLength() })
        }
      },
    })
    progress(`Subagent (${readOnly ? 'read-only' : 'can edit'}, ${model.modelId})\n`)
    const onAbort = () => child.stop()
    signal.addEventListener('abort', onAbort)
    try {
      const reason = await child.send(input.prompt)
      const report = [...child.session.messages].reverse().find((m) => m.role === 'assistant' && m.content.trim())?.content.trim() ?? ''
      if (reason === 'aborted') return { content: 'Subagent interrupted by user.', isError: true }
      if (reason === 'error') return { content: `Subagent failed: ${error || 'unknown error'}${report ? `\n\nPartial report:\n${report}` : ''}`, isError: true }
      const note =
        reason === 'max_steps'
          ? `\n\n[Subagent hit its ${cfg.maxSteps}-step limit; the report may be incomplete.]`
          : reason === 'budget'
            ? '\n\n[Stopped by the budget limit.]'
            : reason === 'repeating'
              ? '\n\n[Subagent stopped because it kept repeating the same call; the report may be incomplete.]'
              : ''
      return { content: (report || 'The subagent finished without a report.') + note }
    } finally {
      signal.removeEventListener('abort', onAbort)
      // Closes the subagent's own browser, if it opened one; the shared jobs keep running.
      child.dispose()
    }
  }

  /** `before` resolves when earlier calls of a parallel batch are in history, keeping results in order. */
  private async runTool(call: ToolCall, signal: AbortSignal, before?: Promise<void>): Promise<void> {
    // Reset after approval so durations measure execution, not time spent waiting for the user.
    let started = Date.now()
    let label = ''
    let input: unknown
    const tool = this.activeTools().find((t) => t.name === call.name)
    const finish = async (result: ToolResult, denied = false) => {
      this.busyWith.delete(call.id)
      this.mediaPins.delete(call.id)
      const durationMs = Date.now() - started
      await before
      // Only failures of real work count (not malformed calls), and a later success of the same call clears them.
      if (label) {
        const key = `${call.name} ${label.slice(0, 120)}`
        // One the user stopped did not fail.
        if (result.isError && !denied && !signal.aborted) this.failedCalls.push(key)
        else if (!result.isError) this.failedCalls = this.failedCalls.filter((f) => f !== key)
      }
      if (!result.isError) this.reminders.afterTool(call.name, tool?.kind, input, this.session.meta.cwd)
      if (label && !denied) this.trackEffect(tool, input, result)
      if (result.display) (this.session.displays ??= {})[call.id] = result.display
      if (denied) (this.session.denied ??= []).push(call.id)
      this.emit({ type: 'tool_end', callId: call.id, name: call.name, result, durationMs, denied })
      this.push({
        role: 'tool',
        toolCallId: call.id,
        name: call.name,
        content: result.isError && !denied ? `Error: ${result.content}` : result.content,
        ...(result.images?.length && !result.isError ? { images: result.images } : {}),
      })
    }

    let raw: unknown
    try {
      raw = call.arguments.trim() ? JSON.parse(call.arguments) : {}
    } catch {
      this.emit({ type: 'tool_start', callId: call.id, name: call.name, subject: '', input: call.arguments })
      return finish({ content: `Arguments were not valid JSON: ${call.arguments.slice(0, 200)}`, isError: true })
    }
    if (!tool) {
      this.emit({ type: 'tool_start', callId: call.id, name: call.name, subject: '', input: raw })
      return finish({ content: `Unknown or unavailable tool "${call.name}".`, isError: true })
    }
    try {
      input = tool.parse(raw)
    } catch (e) {
      this.emit({ type: 'tool_start', callId: call.id, name: call.name, subject: '', input: raw })
      return finish({ content: (e as Error).message, isError: true })
    }
    const subject = tool.subject(input)
    label = subject
    this.emit({ type: 'tool_start', callId: call.id, name: call.name, subject, input })
    this.busyWith.set(call.id, `${call.name} ${subject}`.slice(0, 200))

    const known = this.cannotLearn(tool, subject)
    if (known) return finish(known)

    const pre = await this.hooks('pre', tool, subject, input, signal)
    if (pre?.block) return finish({ content: `Blocked by a hook: ${pre.block}`, isError: true }, true)

    const asks = this.gate(tool, call.id)
    const verdict = this.o.permissions.check(asks, subject)
    if (verdict.decision === 'deny') return finish({ content: `Permission denied: ${verdict.reason}`, isError: true }, true)
    const weighed = verdict.decision === 'ask' && verdict.weigh ? await this.weigh({ command: subject }, signal) : null
    if (signal.aborted) return finish({ content: 'Interrupted by user before running.', isError: true }, true)
    if (verdict.decision === 'ask' && !weighed?.safe) {
      this.asking = `${tool.name} ${subject}`.slice(0, 300)
      const answer = await this.o.askPermission({
        callId: call.id,
        tool: tool.name,
        kind: tool.kind,
        subject,
        input,
        reason: weighed ? unsafeReason(verdict.reason, weighed.why) : verdict.reason,
        media: this.mediaCost(tool, input, call.id),
        suggestedRule: this.o.permissions.suggestRule(asks, subject),
      }).finally(() => (this.asking = null))
      if (signal.aborted) return finish({ content: 'Interrupted by user.', isError: true }, true)
      if (answer.type === 'deny') {
        const said = this.denial(tool.name, input, answer.feedback)
        return finish({ content: answer.feedback?.trim() || tool.name === LEARN_SKILL_TOOL ? said : `${said} Ask them how to proceed if unclear.`, isError: true }, true)
      }
      if (answer.type === 'allowAlways') this.o.permissions.remember(asks, subject)
    }

    // Stop may come while hooks run, or right after an approval.
    if (signal.aborted) return finish({ content: 'Interrupted by user before running.', isError: true }, true)
    started = Date.now()
    let result: ToolResult
    try {
      // A tool that ignores the signal (an MCP server, an extension) must not hold up Stop.
      result = await untilAborted(tool.execute(input, this.toolContext(call.id, signal)), signal)
    } catch (e) {
      result = { content: signal.aborted ? 'Interrupted by user.' : (e as Error).message, isError: true }
    }
    const post = signal.aborted ? null : await this.hooks('post', tool, subject, input, signal, result)
    if (post?.append) result = { ...result, content: `${result.content}\n\n${post.append}` }
    await finish(result)
  }

  // ---------------------------------------------------------------- lending tools to a program (acp/tools.ts)

  /** The tools a program that runs this chat may borrow: what it has no way to do itself. */
  lent(names: ReadonlySet<string>): Tool[] {
    return this.activeTools().filter((t) => names.has(t.name) || (t.source && t.source !== 'builtin'))
  }

  /** Runs one of them for the program: the same hooks, rules and approvals as for the app's own agent. */
  async lend(callId: string, name: string, raw: unknown, signal: AbortSignal): Promise<ToolResult & { denied?: boolean }> {
    const tool = this.activeTools().find((t) => t.name === name)
    if (!tool) return { content: `Unknown or unavailable tool "${name}".`, isError: true }
    try {
      const input = tool.parse(raw ?? {})
      const subject = tool.subject(input)
      const known = this.cannotLearn(tool, subject)
      if (known) return known
      const pre = await this.hooks('pre', tool, subject, input, signal)
      if (pre?.block) return { content: `Blocked by a hook: ${pre.block}`, isError: true, denied: true }
      const asks = this.gate(tool, callId)
      const verdict = this.o.permissions.check(asks, subject)
      if (verdict.decision === 'deny') return { content: `Permission denied: ${verdict.reason}`, isError: true, denied: true }
      const weighed = verdict.decision === 'ask' && verdict.weigh ? await this.weigh({ command: subject }, signal) : null
      if (verdict.decision === 'ask' && !weighed?.safe) {
        const answer = await this.o.askPermission({ callId, tool: tool.name, kind: tool.kind, subject, input, reason: weighed ? unsafeReason(verdict.reason, weighed.why) : verdict.reason, media: this.mediaCost(tool, input, callId), suggestedRule: this.o.permissions.suggestRule(asks, subject) })
        if (answer.type === 'deny') return { content: this.denial(tool.name, input, answer.feedback), isError: true, denied: true }
        if (answer.type === 'allowAlways') this.o.permissions.remember(asks, subject)
      }
      const result = await untilAborted(tool.execute(input, this.toolContext(callId, signal)), signal)
      const post = await this.hooks('post', tool, subject, input, signal, result)
      return post?.append ? { ...result, content: `${result.content}\n\n${post.append}` } : result
    } catch (e) {
      return { content: signal.aborted ? 'Interrupted by user.' : (e as Error).message, isError: true }
    } finally {
      this.mediaPins.delete(callId)
    }
  }

  /**
   * Whether a delete in Full auto may go ahead without you (permissions/weigh.ts). A program that
   * runs the chat brings its own `judge`, and says where it runs the command when it does.
   */
  weigh(what: { command: string } | { files: string[] }, signal: AbortSignal, by?: { judge?: AskJudge; cwd?: string; sureOfCwd?: boolean }): Promise<Weighed> {
    return weighDelete({
      what,
      session: this.session,
      context: {
        cwd: by?.cwd,
        sureOfCwd: by?.sureOfCwd,
        projects: this.settings.projects.flatMap((p) => (p.folder ? [p.folder] : [])),
        windowsShell: /powershell|cmd\.exe/i.test(resolveShell(this.settings.agent.shell).name),
      },
      words: () => this.userWords(),
      judge: by?.judge ?? ((system, question, stop) => this.judge(system, question, stop)),
      signal,
    })
  }

  private userWords(): string[] {
    return this.o.words?.() ?? (this.session.meta.work ? [] : ownWords(this.session.messages))
  }

  /** A short answer from the chat's model, which sees none of the chat. */
  private judge(system: string, question: string, signal: AbortSignal): Promise<string> {
    return this.withFallback(this.model, async (provider, ref) => {
      let out = ''
      let whole = true
      for await (const ev of provider.chat({ model: ref.modelId, signal, messages: [{ role: 'system', content: system }, { role: 'user', content: question }] })) {
        if (ev.type === 'text') out += ev.delta
        if (ev.type === 'usage') this.reportUsage(ref, ev.usage)
        // One that was cut off has not said all it had to say.
        if (ev.type === 'finish') whole = ev.reason !== 'length'
      }
      return whole ? out : ''
    })
  }

  /** Notes which files this turn edited and whether a command has run since, for the review and the resume note. */
  private trackEffect(tool: Tool | undefined, input: unknown, result: ToolResult) {
    if (tool?.name === ASK_USER_TOOL) this.askedUser = true
    if (tool?.kind === 'exec' && !(input as { run_in_background?: unknown } | undefined)?.run_in_background) this.unchecked.clear()
    const p = (input as { path?: unknown } | undefined)?.path
    if (tool?.kind !== 'edit' || result.isError || typeof p !== 'string') return
    const abs = resolvePath(this.session.meta.cwd, p)
    this.editedThisTurn = true
    this.unchecked.add(abs)
    const touched = (this.session.touched ??= {})
    const m = fileMtime(abs)
    delete touched[abs]
    if (m !== null) touched[abs] = m
    const keys = Object.keys(touched)
    if (keys.length > MAX_TOUCHED) delete touched[keys[0]]
  }

  /** Runs the user's pre/post tool hooks from settings, reporting failures as notices. */
  private async hooks(
    kind: 'pre' | 'post',
    tool: Tool,
    subject: string,
    input: unknown,
    signal: AbortSignal,
    result?: ToolResult,
  ): Promise<HookOutcome | null> {
    const rules = kind === 'pre' ? this.settings.hooks.preTool : this.settings.hooks.postTool
    if (!rules.some((r) => r.enabled)) return null
    const ctx = { cwd: this.session.meta.cwd, shell: this.settings.agent.shell, signal, maxChars: this.settings.agent.toolOutputMaxChars }
    const outcome = await runHooks(kind, rules, tool, subject, input, ctx, result)
    for (const w of outcome.warnings) this.emit({ type: 'notice', level: 'warn', text: w })
    return outcome
  }

  private async maybeCompact(signal: AbortSignal) {
    if (!this.settings.agent.compactionEnabled) return
    const used = this.session.lastPromptTokens ?? estimateTokens(this.session.messages)
    if (used < this.contextLength() * this.settings.agent.compactionThreshold) return
    this.emit({ type: 'notice', level: 'info', text: 'Context is getting full. Summarizing older messages…' })
    await this.makeRoom(signal)
  }

  /** Summarizes the older part, or leaves it out when no summary can be made, so a full chat always goes on. */
  private async makeRoom(signal: AbortSignal): Promise<boolean> {
    try {
      if (await this.compact(signal)) return true
    } catch (err) {
      if (signal.aborted) throw err
    }
    return this.dropOldest()
  }

  /** Leaves the oldest part of the chat, or else its longest tool results, out of what the model gets. */
  private dropOldest(): boolean {
    const split = compactionSplit(this.session.messages)
    if (split > 2) {
      this.replaceStart(split, '[The earlier part of this conversation was left out: it no longer fits and could not be summarized. Ask the user if you need something from it.]')
      this.emit({ type: 'notice', level: 'warn', text: 'This chat got too long and could not be summarized, so its oldest part is left out of what the model sees. You can go on as usual.' })
      return true
    }
    let cut = false
    this.session.messages = this.session.messages.map((m) => {
      if (m.role !== 'tool' || m.content.length <= 8000) return m
      cut = true
      return { ...m, content: truncate(m.content, 4000) }
    })
    if (cut) {
      this.session.lastPromptTokens = undefined
      this.save()
      this.emit({ type: 'compacted', removedMessages: 0 })
    }
    return cut
  }

  /** Names the chat with the title model, unless it's unset or the chat was renamed meanwhile. */
  private async autoTitle(text: string, fallback: string) {
    const ref = this.settings.models.title
    if (!ref) return
    try {
      const { title } = await this.withFallback(ref, async (provider, r) => {
        const out = await generateTitle(provider, r.modelId, text, AbortSignal.timeout(60_000))
        if (out.usage) this.recordUsage(r, out.usage)
        return out
      })
      if (!title || this.session.meta.title !== fallback) return
      this.session.meta.title = title
      this.save()
      this.emit({ type: 'title', title })
    } catch {
      // The first line stays as the title.
    }
  }

  /** Asks the review model whether the turn taught a durable fact, and saves it. Failures are silent. */
  private async reviewMemory() {
    const ref = this.settings.models.memoryReview ?? this.settings.models.title
    if (!ref || !this.o.memory) return
    const messages = this.session.messages
    const user = messages.findLast((m) => m.role === 'user' && !m.synthetic)
    const reply = messages.findLast((m) => m.role === 'assistant' && m.content.trim())
    if (!user || !reply || !user.content.trim()) return
    try {
      const { review } = await this.withFallback(ref, async (provider, r) => {
        const out = await reviewExchange(
          provider,
          r.modelId,
          { global: this.memory('global'), project: this.memory('project'), user: user.content, reply: reply.content },
          AbortSignal.timeout(90_000),
        )
        if (out.usage) this.recordUsage(r, out.usage)
        return out
      })
      // Memory may have been turned off while the review ran.
      if (!review || !this.memoryOn) return
      const { added, removed } = applyReview(this.o.memory.scoped(this.memoryKey), review)
      if (added.length || removed.length) this.emit({ type: 'memory', added, removed })
    } catch {
      // Memory stays as it was.
    }
  }

  /** Summarize older history into one message. Safe to call manually (e.g. a /compact command). */
  async compact(signal?: AbortSignal): Promise<boolean> {
    const split = compactionSplit(this.session.messages)
    if (split <= 0) return false
    const old = this.session.messages.slice(0, split)
    const { summary } = await this.withFallback(this.settings.models.compaction ?? this.model, async (provider, ref) => {
      const window = this.registry.cachedModel(ref.providerId, ref.modelId)?.contextLength ?? this.contextLength()
      // ~4 characters per token; leave room for the prompt and the summary itself.
      const out = await summarize(provider, ref.modelId, old, signal, Math.min(400_000, Math.floor(window * 0.6 * 4)))
      if (out.usage) this.recordUsage(ref, out.usage)
      return out
    })
    if (!summary) return false
    this.replaceStart(split, `[Summary of the earlier conversation]\n\n${summary}`)
    return true
  }

  /** Puts one note in place of the first `split` messages. */
  private replaceStart(split: number, note: string) {
    this.o.onArchive?.(this.session.messages.slice(0, split))
    this.session.messages = [
      { role: 'user', content: note },
      { role: 'assistant', content: 'Understood. I have the context from the summary and will continue from there.' },
      ...this.session.messages.slice(split),
    ]
    this.session.lastPromptTokens = undefined
    // Two messages (summary + acknowledgement) replace the first `split`.
    const shift = (at: number) => (at >= split ? at - split + 2 : -1)
    this.session.checkpoints = this.checkpoints.map((c) => ({ ...c, at: shift(c.at) })).filter((c) => c.at >= 0)
    if (this.session.undone) this.session.undone = this.session.undone.map((u) => ({ ...u, at: shift(u.at) })).filter((u) => u.at >= 0)
    if (this.turnAt >= 0) this.turnAt = Math.max(0, shift(this.turnAt))
    this.emit({ type: 'compacted', removedMessages: split })
    this.save()
  }
}
