import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AgentEvent, PermissionRequest, TurnEndReason } from '../loop/agent.js'
import { ASIDE_NOTE, ASIDE_TAIL, asideRequest, nothingLeft, type Aside } from '../loop/aside.js'
import { mixtureTranscript } from '../moa/mixture.js'
import type { PermissionAnswer, Permissions } from '../permissions/permissions.js'
import { unsafeReason, type AskJudge, type Weighed } from '../permissions/weigh.js'
import { titleFrom, type Session } from '../sessions/store.js'
import { keepForUndo, revertTurn, rewind } from '../sessions/undo.js'
import { makeDiff } from '../tools/diff.js'
import type { Tool, ToolDisplay } from '../tools/types.js'
import type { ChatMessage, FileAttachment, ImageAttachment, TodoItem, ToolCall, Usage } from '../types.js'
import { ACP_VERSION, AcpClient, AcpError, AUTH_REQUIRED } from './client.js'
import type { AcpProgram } from './programs.js'
import { OWN_SERVER } from './tools.js'

// A chat whose agent is another program (acp/programs.ts). The program does the thinking and the
// work; this turns what it reports into the same messages and events Nino's own agent makes, so
// the chat, its cards, its undo and its approvals work alike, and the chat can go from a model of
// Nino's to the program's and back. The program keeps its own rules on what needs asking; when it
// asks, Nino's mode and rules answer where they can, and you where they can't.

type Json = Record<string, unknown>

export interface AcpChoice {
  value: string
  name: string
  description?: string
}
/** A setting the program offers for the chat: its model, thinking level or mode. */
export interface AcpOption {
  id: string
  name: string
  category?: string
  value: string
  choices: AcpChoice[]
}
export interface AcpSignIn {
  id: string
  name: string
  description?: string
}
export type AcpState = 'off' | 'starting' | 'ready' | 'signIn' | 'signingIn' | 'failed'

export interface AcpView {
  program: string
  state: AcpState
  /** Why it failed, in the program's words. */
  error?: string
  signIns: AcpSignIn[]
  options: AcpOption[]
  /** The program can sign its account out. */
  canSignOut: boolean
}

/** A server of tools for the program, in the protocol's words. */
export type AcpToolServer = { type: 'http'; name: string; url: string; headers: { name: string; value: string }[] } | { name: string; command: string; args: string[]; env: { name: string; value: string }[] }

export interface AcpChatOptions {
  session: Session
  program: AcpProgram
  /** The program's file, or null when it isn't installed. Looked up at every start. */
  find: () => string | null
  version: string
  onEvent: (e: AgentEvent) => void
  onSave: (s: Session) => void
  /** Something in `view()` changed. */
  onView: () => void
  askPermission: (r: PermissionRequest) => Promise<PermissionAnswer>
  /** A turn's tokens, all its requests together; undefined when the program didn't say. */
  onUsage?: (modelId: string, usage: Usage | undefined) => void
  /** Nino's mode and rules for this chat. Without them every request comes to you. */
  permissions?: Permissions
  /** Looks whether a delete in Full auto is safe (Agent.weigh), with the program's model as the judge. */
  weigh?: (what: { command: string } | { files: string[] }, signal: AbortSignal, by: { judge: AskJudge; cwd?: string; sureOfCwd: boolean }) => Promise<Weighed>
  /** What a chat here should know from the start (who answers, the project, memory), read before each message. */
  background?: () => string
  /** Nino's own tools for the program, once it says how it connects to servers. `names` are theirs, so they aren't asked about twice. */
  tools?: { names: () => string[]; server: (can: { http: boolean }) => Promise<AcpToolServer | null> }
  /** Who answers here, for replies beside the work. */
  name?: () => string
  /** A picture the program made by itself in a conversation since a time, once each. */
  picture?: (conversation: string, since: number) => ToolDisplay | undefined
}

const START_MS = 30_000
/** How long a reply beside the work may take to begin, and to end. A program that can't give one is not asked again. */
const SIDE_FIRST_MS = 25_000
const SIDE_MS = 120_000
/** How much of what was said elsewhere (on another model) is handed over, in characters. */
const HANDOVER = 80_000
const markOf = (m: ChatMessage | undefined) => createHash('sha256').update(m ? `${m.role}:${m.content}` : '').digest('hex').slice(0, 16)
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)
/** A file's text; null when it isn't there, undefined when it can't be kept. */
function contentOf(file: string): string | null | undefined {
  try {
    return fs.statSync(file).size > 2_000_000 ? undefined : fs.readFileSync(file, 'utf8')
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined
  }
}
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Json[]) : [])

/** The tokens a turn's answer reports. Programs differ on whether cached and thinking tokens are part of the input and output; the total tells. */
export function turnUsage(r: Json | undefined): Usage | undefined {
  const u = r?.usage as Json | undefined
  const n = (k: string) => (typeof u?.[k] === 'number' && (u[k] as number) > 0 ? (u[k] as number) : 0)
  const input = n('inputTokens')
  const output = n('outputTokens')
  if (!input && !output) return undefined
  const read = n('cachedReadTokens')
  const write = n('cachedWriteTokens')
  const thought = n('thoughtTokens')
  const rest = n('totalTokens') - input - output
  // Cached input beside the rest of it, rather than inside: the total has room for it, or the input is too small to hold it.
  const beside = read + write > 0 && (rest >= read + write || input < read + write)
  const thoughtBeside = thought > 0 && rest >= (beside ? read + write : 0) + thought
  return {
    promptTokens: input + (beside ? read + write : 0),
    completionTokens: output + (thoughtBeside ? thought : 0),
    ...(read && { cachedTokens: read }),
    ...(write && { cacheWriteTokens: write }),
  }
}
/** A command line from a call's input; programs name it in their own ways, and some send its words one by one. */
function commandOf(input: Json): string {
  for (const k of ['command', 'CommandLine', 'commandLine', 'cmd']) {
    const v = input[k]
    if (typeof v === 'string' && v) return v
    if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string')) continue
    const words = v as string[]
    return /(^|[\\/])(ba|z|da)?sh$/.test(words[0]) && /^-l?c$/.test(words[1] ?? '') && words.length === 3 ? words[2] : words.map((w) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`)).join(' ')
  }
  return ''
}
/** The folder a call says its command runs in, when it says so. */
const folderOf = (input: Json): string => ['cwd', 'Cwd', 'workdir', 'working_directory', 'workingDirectory', 'directory', 'dir_path'].map((k) => text(input[k])).find(Boolean) ?? ''
const tokensOf = (u: Usage | undefined) => (u ? u.promptTokens + u.completionTokens : 0)

/** How the program's kinds of tools show here: as the card and approval of Nino's nearest tool. */
const KINDS: Record<string, { tool: string; kind: PermissionRequest['kind'] }> = {
  read: { tool: 'read_file', kind: 'read' },
  search: { tool: 'grep', kind: 'read' },
  edit: { tool: 'edit_file', kind: 'edit' },
  delete: { tool: 'delete', kind: 'edit' },
  move: { tool: 'move', kind: 'edit' },
  execute: { tool: 'bash', kind: 'exec' },
  fetch: { tool: 'web_fetch', kind: 'network' },
}

interface Call {
  id: string
  title: string
  kind: string
  input: Json
  content: Json[]
  paths: string[]
  startedAt: number
  denied?: boolean
  /** Files it names, as they were when it first named them (null: not there). */
  before: Map<string, string | null>
}

export class AcpChat {
  readonly session: Session
  private client: AcpClient | null = null
  private starting: Promise<void> | null = null
  private state: AcpState = 'off'
  private error?: string
  private signIns: AcpSignIn[] = []
  private options: AcpOption[] = []
  private canSendImages = false
  private canEmbed = false
  private canSignOut = false
  /** The program's own id for this chat, once this run of it has opened it. */
  private remote: string | null = null
  /** The program is replaying old messages, which this chat already has. */
  private replaying = false

  private turn: Promise<void> | null = null
  /** True from the turn's first event until just before its last, so whoever hears them sees the right state. */
  private busy = false
  private stopped = false
  private pendingText = ''
  private pendingThought = ''
  private readonly calls = new Map<string, Call>()
  /** Index of the message that lists the calls still open. */
  private batch = -1
  /** Index of the message that started the turn, for undo. */
  private turnAt = -1
  /** Messages sent into the running turn. The program takes them up between its steps. */
  private steers: { prompt: Json[]; answered: boolean; sent: Promise<{ r?: Json; e?: Error }> }[] = []
  /** Replies beside the running turn, one after another, from a second conversation in the program. */
  private answering: Promise<void> = Promise.resolve()
  private side: { id: string; hear: (delta: string) => void } | null = null
  private sideOff = false
  /** What the turn waits for you to allow. */
  private asking: string | null = null
  /** What Nino's own tools had to show, until the program reports their calls as done. */
  private shown: { name: string; display: ToolDisplay }[] = []
  /** A name only its first line gave: the program may give a better one. */
  private firstTitle = ''
  /** How many messages of the chat the program is given with the next one, from this index on. */
  private handFrom = 0

  constructor(private readonly o: AcpChatOptions) {
    this.session = o.session
  }

  get running(): boolean {
    return this.busy
  }

  /** It works, or its program is starting so that it can: not the moment to end the program. */
  get engaged(): boolean {
    return this.busy || !!this.starting
  }

  view(): AcpView {
    return { program: this.o.program.id, state: this.state, ...(this.error && { error: this.error }), signIns: this.signIns, options: this.options, canSignOut: this.canSignOut }
  }

  // ---------------------------------------------------------------- starting and signing in

  /** Starts the program and opens this chat in it. Safe to call again; never throws (see `view`). */
  start(): Promise<void> {
    if (this.state === 'ready' || this.state === 'signingIn') return Promise.resolve()
    return (this.starting ??= this.connect()
      .catch((e: Error) => this.fail(e))
      .finally(() => (this.starting = null)))
  }

  private async connect() {
    this.set('starting')
    if (!this.client) {
      const file = this.o.find()
      if (!file) throw new Error(`${this.o.program.name} is not installed.`)
      this.client = new AcpClient(file, this.o.program.args, this.session.meta.cwd, {
        notify: (method, params) => method === 'session/update' && this.update(params),
        request: (method, params) => this.serve(method, params),
        exit: (code, detail) => {
          this.client = null
          this.remote = null
          this.side = null
          this.fail(new Error(detail || `${this.o.program.name} ended${code == null ? '' : ` (code ${code})`}.`))
        },
      })
      const hello = await this.client.request('initialize', {
        protocolVersion: ACP_VERSION,
        // The program reads, writes and runs things itself; Nino lends it nothing.
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'nino', title: 'Nino', version: this.o.version },
      }, START_MS)
      if (hello.protocolVersion !== ACP_VERSION) throw new Error(`${this.o.program.name} speaks version ${String(hello.protocolVersion)} of the protocol; Nino speaks ${ACP_VERSION}.`)
      const can = (hello.agentCapabilities ?? {}) as Json
      this.canSendImages = !!(can.promptCapabilities as Json | undefined)?.image
      this.canEmbed = !!(can.promptCapabilities as Json | undefined)?.embeddedContext
      this.canSignOut = !!(can.auth as Json | undefined)?.logout
      this.can = { load: !!can.loadSession, resume: !!(can.sessionCapabilities as Json | undefined)?.resume, http: !!(can.mcpCapabilities as Json | undefined)?.http }
      // Sign-ins that need a terminal are done in the program itself.
      this.signIns = list(hello.authMethods).filter((m) => !m.type || m.type === 'agent').map((m) => ({ id: text(m.id), name: text(m.name) || text(m.id), ...(text(m.description) && { description: text(m.description) }) }))
    }
    await this.openRemote()
    this.set('ready')
  }

  private can = { load: false, resume: false, http: false }

  /**
   * Opens the chat in the program: the one it had before where it can, else a new one. What it
   * hasn't seen (messages answered by another model, or all of them) goes along with your next message.
   */
  private async openRemote() {
    if (this.remote) return
    const { messages, meta } = this.session
    const server = await this.o.tools?.server({ http: this.can.http }).catch(() => null)
    const at = { cwd: meta.cwd, mcpServers: server ? [server] : [] }
    const known = meta.acp?.program === this.o.program.id ? meta.acp : undefined
    // Edited or summarized since: the program's copy is another conversation now.
    const same = known?.seen === undefined || (known.seen <= messages.length && known.mark === markOf(messages[known.seen - 1]))
    const wanted = meta.model.providerId === this.o.program.id ? meta.model.modelId : ''
    let result: Json | null = null
    if (known?.session && same && (this.can.resume || this.can.load)) {
      this.replaying = true
      try {
        result = await this.client!.request(this.can.resume ? 'session/resume' : 'session/load', { sessionId: known.session, ...at }, START_MS)
        this.remote = known.session
        this.handFrom = known.seen ?? messages.length
      } catch (e) {
        if (e instanceof AcpError && e.code === AUTH_REQUIRED) throw e
      } finally {
        this.replaying = false
      }
    }
    if (!this.remote) {
      result = await this.client!.request('session/new', at, START_MS)
      this.remote = text(result?.sessionId)
      this.handFrom = 0
      meta.acp = { program: this.o.program.id, session: this.remote }
    } else meta.acp = { ...known!, program: this.o.program.id, session: this.remote }
    this.setOptions(result?.configOptions)
    // Your earlier choices in this chat, where the program still offers them.
    const model = this.option('model')
    if (model && wanted && wanted !== model.value && model.choices.some((c) => c.value === wanted)) await this.choose(model.id, wanted).catch(() => {})
    for (const [id, value] of Object.entries(meta.acpOptions ?? {})) {
      const o = this.options.find((x) => x.id === id)
      if (o && o.category !== 'model' && o.category !== 'mode' && o.value !== value && o.choices.some((c) => c.value === value)) await this.choose(id, value).catch(() => {})
    }
  }

  private option(category: string): AcpOption | undefined {
    return this.options.find((o) => o.category === category)
  }

  /** Runs one of the program's own sign-ins, which opens its maker's page in the browser. */
  async signIn(methodId: string): Promise<void> {
    if (!this.client || !this.signIns.some((s) => s.id === methodId)) return
    this.set('signingIn')
    try {
      await this.client.request('authenticate', { methodId })
      this.state = 'off'
      await this.start()
    } catch (e) {
      this.error = (e as Error).message
      this.set(this.client ? 'signIn' : 'failed', this.error)
    }
  }

  /** Signs its account out, in the program. */
  async signOut(): Promise<void> {
    await this.start()
    if (this.client && this.canSignOut && this.state === 'ready') await this.client.request('logout', {}, START_MS)
    this.dispose()
  }

  private fail(e: Error) {
    if (e instanceof AcpError && e.code === AUTH_REQUIRED) this.set('signIn')
    else this.set('failed', e.message)
  }

  private set(state: AcpState, error?: string) {
    this.state = state
    this.error = error
    this.o.onView()
  }

  // ---------------------------------------------------------------- the program's settings

  private setOptions(raw: unknown) {
    this.options = list(raw)
      .filter((o) => o.type === 'select' || o.type === undefined)
      .map((o) => ({
        id: text(o.id),
        name: text(o.name) || text(o.id),
        ...(text(o.category) && { category: text(o.category) }),
        value: text(o.currentValue),
        // Choices may come in named groups.
        choices: list(o.options)
          .flatMap((c) => (Array.isArray(c.options) ? list(c.options) : [c]))
          .map((c) => ({ value: text(c.value), name: text(c.name) || text(c.value), ...(text(c.description) && { description: text(c.description) }) })),
      }))
      .filter((o) => o.id && o.choices.length > 0)
    const model = this.options.find((o) => o.category === 'model')
    if (model) this.session.meta.model = { providerId: this.o.program.id, modelId: model.value }
    this.o.onView()
  }

  private async choose(id: string, value: string): Promise<void> {
    if (!this.client || !this.remote) return
    const r = await this.client.request('session/set_config_option', { sessionId: this.remote, configId: id, value }, START_MS)
    this.setOptions(r.configOptions)
  }

  async setOption(id: string, value: string): Promise<void> {
    await this.choose(id, value)
    if (this.options.find((o) => o.id === id)?.category !== 'model') this.session.meta.acpOptions = { ...this.session.meta.acpOptions, [id]: value }
    if (this.session.messages.length) this.o.onSave(this.session)
  }

  /** Another of the program's models for this chat, now or when it opens. */
  async setModel(modelId: string): Promise<void> {
    this.session.meta.model = { providerId: this.o.program.id, modelId }
    const model = this.option('model')
    if (model && this.remote) await this.setOption(model.id, modelId)
  }

  /** Nino's Plan mode is the program's own; in every other mode the program asks and Nino's rules answer. */
  private async followMode() {
    const o = this.option('mode')
    if (!o || !this.o.permissions) return
    const plan = o.choices.find((c) => /plan/i.test(c.value))
    const usual = o.choices.find((c) => /^default$/i.test(c.value)) ?? o.choices.find((c) => c !== plan)
    const want = this.o.permissions.mode === 'plan' ? plan : usual
    if (want && want.value !== o.value) await this.choose(o.id, want.value).catch(() => {})
  }

  // ---------------------------------------------------------------- a turn

  /** Sends a message. While the program works it goes into the running turn, which takes it up between its steps. */
  async send(message: string, attachments: { files?: FileAttachment[]; images?: ImageAttachment[] } = {}): Promise<TurnEndReason | null> {
    if (this.busy && this.turn) return this.steer(message, attachments)
    await this.start()
    if (this.state !== 'ready') return null
    if (this.turn) await this.turn
    this.busy = true
    const turn = this.run(message, attachments)
    this.turn = turn.then(() => {}).finally(() => (this.turn = null))
    return turn
  }

  private blocks(message: string, { files = [], images = [] }: { files?: FileAttachment[]; images?: ImageAttachment[] }): Json[] {
    return [
      ...(message ? [{ type: 'text', text: message }] : []),
      ...files.map((f) => (f.path ? { type: 'resource_link', uri: pathToFileURL(f.path).href, name: f.name } : { type: 'text', text: `[Attached file ${f.name}]\n${f.text}` })),
      ...(this.canSendImages ? images.map((i) => ({ type: 'image', data: i.data, mimeType: i.mediaType })) : []),
    ]
  }

  /** What goes along with a message unseen: the chat's background when it's new or changed, and messages the program hasn't got. */
  private along(before: number): Json[] {
    const block = (name: string, body: string): Json => (this.canEmbed ? { type: 'resource', resource: { uri: `nino://${name}`, mimeType: 'text/markdown', text: body } } : { type: 'text', text: `<${name}>\n${body}\n</${name}>` })
    const out: Json[] = []
    const background = this.o.background?.().trim() ?? ''
    const acp = this.session.meta.acp!
    if (background && acp.context !== hash(background)) {
      out.push(block('background', background))
      acp.context = hash(background)
    }
    const missed = this.session.messages.slice(this.handFrom, before)
    const said = missed.length ? mixtureTranscript(missed, HANDOVER) : ''
    if (said) out.push(block('conversation-so-far', `This conversation went on without you, with another model answering as you. Continue it as your own.\n\n${said}`))
    if (this.session.pendingNote) out.push(block('note', this.session.pendingNote))
    this.session.pendingNote = undefined
    return out
  }

  /** `note`: nobody wrote the message, so it's in the history as what it is (a job that is done). */
  private async run(message: string, attach: { files?: FileAttachment[]; images?: ImageAttachment[] }, note?: ChatMessage): Promise<TurnEndReason> {
    const s = this.session
    this.stopped = false
    if (!s.messages.length && s.meta.title === 'New chat') this.firstTitle = s.meta.title = titleFrom(message || [...(attach.files ?? []), ...(attach.images ?? [])].map((f) => f.name).join(', '))
    s.turn = { state: 'running', at: (this.turnStart = Date.now()) }
    this.o.onEvent({ type: 'turn_start' })
    this.joinAsides(true)
    const at = note ? this.push(note) : this.push({ role: 'user', content: message, ...(attach.files?.length && { files: attach.files }), ...(attach.images?.length && { images: attach.images }) })
    // What it changes after a note belongs to the turn that asked for it.
    this.turnAt = note ? Math.max(0, s.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic && !m.aside)) : at
    this.o.onSave(s)
    if (attach.images?.length && !this.canSendImages) this.o.onEvent({ type: 'notice', level: 'warn', text: `${this.o.program.name} takes no pictures in this chat, so they were not sent.` })
    let reason: TurnEndReason = 'done'
    const used: (Usage | undefined)[] = []
    try {
      await this.followMode()
      const prompt = [...this.along(at), ...this.blocks(message, attach)]
      let r = this.stopped ? { stopReason: 'cancelled' } : await this.prompt(prompt)
      used.push(turnUsage(r))
      for (;;) {
        await this.answering
        const next = this.stopped ? undefined : this.steers.shift()
        if (!next) break
        const { r: answer, e } = await next.sent
        if (answer) {
          // Taken into the same turn, whose tokens its answer may report again.
          const u = turnUsage(answer)
          if (tokensOf(u) > tokensOf(used.at(-1))) used[used.length - 1] = u
          r = answer
        } else if (this.client && !this.stopped && e) {
          // A program that takes nothing in mid-turn gets it as the next message.
          this.flush()
          r = await this.prompt(next.prompt)
          used.push(turnUsage(r))
          if (next.answered && nothingLeft(this.pendingText)) this.pendingText = ''
        }
      }
      const why = text(r.stopReason)
      reason = this.stopped || why === 'cancelled' ? 'aborted' : why === 'max_turn_requests' ? 'max_steps' : 'done'
      if (why === 'refusal') this.o.onEvent({ type: 'notice', level: 'warn', text: `${this.o.program.name} declined to go on.` })
      if (why === 'max_tokens') this.o.onEvent({ type: 'notice', level: 'warn', text: 'The reply was cut off at its longest length.' })
    } catch (e) {
      if (this.stopped) reason = 'aborted'
      else {
        reason = 'error'
        this.fail(e as Error)
        this.o.onEvent({ type: 'error', message: (e as Error).message })
      }
    }
    // A stopped turn often reports nothing, and may have used nothing.
    for (const u of used) if (u || reason !== 'aborted') this.o.onUsage?.(this.session.meta.model.modelId, u)
    for (const c of [...this.calls.values()]) this.finish(c, reason === 'done' ? 'completed' : 'failed')
    this.flush()
    this.latePicture()
    this.joinAsides(true)
    this.steers = []
    this.shown = []
    s.turn = { state: reason, at: Date.now() }
    this.handFrom = s.messages.length
    if (s.meta.acp && this.remote) Object.assign(s.meta.acp, { seen: s.messages.length, mark: markOf(s.messages.at(-1)) })
    this.o.onSave(s)
    this.busy = false
    this.o.onEvent({ type: 'turn_end', reason })
    return reason
  }

  private prompt(prompt: Json[]): Promise<Json> {
    return this.client!.request('session/prompt', { sessionId: this.remote, prompt })
  }

  /** Answers what you write during a turn at once, beside it, then hands it to the turn. */
  private steer(message: string, attach: { files?: FileAttachment[]; images?: ImageAttachment[] }): null {
    const aside: Aside = { id: randomUUID(), text: message, ...(attach.files?.length && { files: attach.files }), ...(attach.images?.length && { images: attach.images }), state: this.sideOff ? 'later' : 'answering', reply: '' }
    ;(this.session.asides ??= []).push(aside)
    const show = () => this.o.onEvent({ type: 'asides', asides: structuredClone(this.session.asides ?? []) })
    show()
    this.answering = this.answering.then(async () => {
      if (aside.state === 'answering') await this.answerBeside(aside, attach, show).catch(() => {})
      aside.reply = aside.reply.trim()
      aside.state = aside.reply ? 'answered' : 'later'
      if (this.stopped || !this.client) return
      const said = aside.reply ? [{ type: 'text', text: `[The user wrote this while you were working, and you answered at once: "${aside.reply}"\n${this.calls.size || this.pendingText ? ASIDE_NOTE : ASIDE_TAIL}]` }] : []
      const prompt = [...this.blocks(message, attach), ...said]
      this.steers.push({ prompt, answered: !!aside.reply, sent: this.prompt(prompt).then((r) => ({ r }), (e: Error) => ({ e })) })
      this.joinAsides()
      show()
      this.o.onSave(this.session)
    })
    return null
  }

  /** The reply, from a second conversation the program holds meanwhile. It may only read. */
  private async answerBeside(aside: Aside, attach: { images?: ImageAttachment[] }, show: () => void): Promise<void> {
    const client = this.client
    if (!client || this.stopped) return
    let first: () => void = () => {}
    const begun = new Promise<void>((r) => (first = r))
    const late = (ms: number) => new Promise<never>((_, no) => setTimeout(() => no(new Error('No reply beside the work.')), ms).unref?.())
    const reply = async () => {
      if (!this.side) {
        const made = await client.request('session/new', { cwd: this.session.meta.cwd, mcpServers: [] }, START_MS)
        this.side = { id: text(made.sessionId), hear: () => {} }
        const set = async (o: AcpOption | undefined, value: string | undefined) => {
          if (o && value) await client.request('session/set_config_option', { sessionId: this.side!.id, configId: o.id, value }, START_MS).catch(() => {})
        }
        await set(this.option('model'), this.option('model')?.value)
        await set(this.option('mode'), this.option('mode')?.choices.find((c) => /plan/i.test(c.value))?.value)
      }
      this.side.hear = (delta) => {
        first()
        aside.reply += delta
        show()
      }
      const scene = { name: this.o.name?.() ?? this.o.program.name, language: '', messages: this.session.messages, writing: this.pendingText, working: [...this.calls.values()].map((c) => this.subject(c)), approval: this.asking, todos: this.session.todos ?? [] }
      const others = (this.session.asides ?? []).filter((x) => x !== aside && x.state !== 'later')
      const { messages } = asideRequest(scene, aside.text, undefined, others, [], true)
      const r = await client.request('session/prompt', { sessionId: this.side.id, prompt: this.blocks(messages.map((m) => m.content).join('\n\n'), { images: attach.images }) })
      this.o.onUsage?.(this.session.meta.model.modelId, turnUsage(r))
    }
    const going = reply()
    going.catch(() => {})
    try {
      await Promise.race([going, begun, late(SIDE_FIRST_MS)])
      await Promise.race([going, late(SIDE_MS)])
    } catch (e) {
      if (this.side) client.notify('session/cancel', { sessionId: this.side.id })
      if (!aside.reply.trim()) this.sideOff = true
      throw e
    } finally {
      if (this.side) this.side.hear = () => {}
    }
  }

  /** Something one of Nino's own tools has to show for a call the program made. */
  showResult(name: string, display: ToolDisplay): void {
    this.shown.push({ name, display })
  }

  /** Puts what you wrote during the turn into the history, once no tool call waits for its result. */
  private joinAsides(end = false) {
    const all = this.session.asides ?? []
    // One still being answered joins once it is, and what came after it stays behind it.
    const open = end ? -1 : all.findIndex((a) => a.state === 'answering')
    const asides = open < 0 ? all : all.slice(0, open)
    if (asides.length && (end || !this.calls.size)) {
      this.flush()
      this.session.asides = open < 0 ? [] : all.slice(open)
      for (const a of asides) {
        this.push({ role: 'user', content: a.text, aside: true, ...(a.files && { files: a.files }), ...(a.images && { images: a.images }) })
        if (a.reply.trim()) this.push({ role: 'assistant', content: a.reply.trim(), looked: ['reply beside the work'] })
      }
    }
    if (all.length) this.o.onEvent({ type: 'asides', asides: structuredClone(this.session.asides ?? []) })
  }

  /** Adds a message nobody wrote here (a report from background work, the morning brief). The program gets it with your next one. */
  add(message: ChatMessage): void {
    if (this.busy) return void this.idle().then(() => this.add(message))
    this.push(message)
    this.o.onSave(this.session)
  }

  /** The same for one that has to be taken up: it starts a turn, after the running one. Resolves to how that ended, or null when the program didn't start. */
  async wake(message: ChatMessage): Promise<TurnEndReason | null> {
    while (this.turn) await this.turn
    await this.start()
    if (this.state !== 'ready') return null
    if (this.turn) return this.wake(message)
    this.busy = true
    const turn = this.run(message.content as string, {}, message)
    this.turn = turn.then(() => {}).finally(() => (this.turn = null))
    return turn
  }

  /** Sends your last message again, in place of what came of it. */
  async retry(): Promise<TurnEndReason | null> {
    const at = this.session.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic && !m.aside)
    const m = this.session.messages[at]
    if (m?.role !== 'user') throw new Error('Nothing to retry.')
    return this.editAndResend(at, m.content)
  }

  async editAndResend(index: number, message: string, opts: { revert?: boolean } = {}): Promise<TurnEndReason | null> {
    if (this.busy) throw new Error('Agent is already running')
    const m = this.session.messages[index]
    if (m?.role !== 'user' || m.synthetic) throw new Error('Only your own messages can be edited.')
    rewind(this.session, index, !!opts.revert, this.warn)
    // The program can't forget the messages after it, so the chat goes on in a new one there.
    if (this.handFrom > index || !this.remote) {
      this.remote = null
      if (this.session.meta.acp) this.session.meta.acp = { program: this.o.program.id }
      if (this.state === 'ready') this.state = 'off'
    }
    return this.send(message, { files: m.files, images: m.images })
  }

  /** Puts back what a turn changed (or just `file`). */
  revert(at: number, file?: string): string[] {
    const restored = revertTurn(this.session, at, file, this.warn)
    this.o.onSave(this.session)
    return restored
  }

  private readonly warn = (t: string) => this.o.onEvent({ type: 'notice', level: 'warn', text: t })

  stop(): void {
    if (!this.turn || this.stopped) return
    this.stopped = true
    for (const w of this.weighing) w.abort()
    this.client?.notify('session/cancel', { sessionId: this.remote })
  }

  idle(): Promise<void> {
    return this.turn ?? Promise.resolve()
  }

  /** Ends the program. The chat stays, and opens again with the next message. */
  dispose(): void {
    this.stop()
    this.client?.dispose()
    this.client = null
    this.remote = null
    this.side = null
    this.state = 'off'
  }

  // ---------------------------------------------------------------- what the program reports

  private update(params: Json) {
    const u = (params.update ?? {}) as Json
    if (this.side && params.sessionId === this.side.id) {
      if (u.sessionUpdate === 'agent_message_chunk') this.side.hear(text((u.content as Json | undefined)?.text))
      return
    }
    const judge = this.judges.get(text(params.sessionId))
    if (judge) return void (u.sessionUpdate === 'agent_message_chunk' && judge(text((u.content as Json | undefined)?.text)))
    if (this.replaying || (this.remote && params.sessionId !== this.remote)) return
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
        return this.chunk(u.content as Json, false)
      case 'agent_thought_chunk':
        return this.chunk(u.content as Json, true)
      case 'tool_call':
      case 'tool_call_update':
        return this.toolCall(u)
      case 'plan': {
        const todos = list(u.entries).map((e): TodoItem => ({ content: text(e.content), status: e.status === 'completed' ? 'completed' : e.status === 'in_progress' ? 'in_progress' : 'pending' }))
        this.session.todos = todos
        return this.o.onEvent({ type: 'todos', todos })
      }
      case 'config_option_update':
        return this.setOptions(u.configOptions)
      case 'session_info_update': {
        const title = titleFrom(text(u.title))
        if (!text(u.title).trim() || !this.firstTitle || this.session.meta.title !== this.firstTitle) return
        this.session.meta.title = title
        this.o.onSave(this.session)
        return this.o.onEvent({ type: 'title', title })
      }
      case 'usage_update':
        if (typeof u.used === 'number' && typeof u.size === 'number' && u.size > 0) this.o.onEvent({ type: 'context', tokens: u.used, length: u.size })
    }
  }

  private chunk(content: Json | undefined, thought: boolean) {
    if (!this.turn) return
    const delta = content?.type === 'text' ? text(content.text) : content?.type === 'resource_link' ? `[${text(content.name) || text(content.uri)}](${text(content.uri)})` : ''
    if (!delta) return
    if (thought) {
      this.pendingThought += delta
      this.o.onEvent({ type: 'reasoning', delta })
    } else {
      this.pendingText += delta
      this.o.onEvent({ type: 'text', delta })
    }
  }

  private push(message: ChatMessage): number {
    const index = this.session.messages.push(message) - 1
    this.o.onEvent({ type: 'message', message, index })
    return index
  }

  /** Turns what streamed so far into a message, with `toolCalls` when a call follows it. */
  private flush(toolCalls?: ToolCall[]): number {
    if (!toolCalls && !this.pendingText.trim() && !this.pendingThought.trim()) return -1
    const message = { role: 'assistant', content: this.pendingText, ...(this.pendingThought && { reasoning: this.pendingThought }), ...(toolCalls && { toolCalls }) } as ChatMessage
    this.pendingText = ''
    this.pendingThought = ''
    return this.push(message)
  }

  private toolCall(u: Json) {
    if (!this.turn) return
    const id = text(u.toolCallId)
    if (!id) return
    let c = this.calls.get(id)
    const isNew = !c
    if (!c) {
      // An update for a call that already ended changes nothing.
      if (u.sessionUpdate !== 'tool_call') return
      c = { id, title: '', kind: 'other', input: {}, content: [], paths: [], startedAt: Date.now(), before: new Map() }
      this.calls.set(id, c)
    }
    this.merge(c, u)
    const call = this.asCall(c)
    if (isNew) {
      if (this.calls.size === 1) this.batch = this.flush([call])
      else this.amend((calls) => [...calls, call])
      this.o.onEvent({ type: 'tool_start', callId: id, name: call.name, subject: this.subject(c), input: c.input })
    } else if (u.title !== undefined || u.rawInput !== undefined || u.locations !== undefined) this.amend((calls) => calls.map((x) => (x.id === id ? call : x)))
    if (u.status === 'completed' || u.status === 'failed') this.finish(c, u.status)
  }

  private merge(c: Call, u: Json) {
    if (typeof u.title === 'string') c.title = u.title
    if (typeof u.kind === 'string') c.kind = u.kind
    if (u.rawInput && typeof u.rawInput === 'object') c.input = u.rawInput as Json
    if (Array.isArray(u.content)) c.content = list(u.content)
    if (Array.isArray(u.locations)) c.paths = list(u.locations).map((l) => text(l.path)).filter(Boolean)
    if (KINDS[c.kind]?.kind !== 'edit') return
    for (const file of [...c.paths, ...c.content.filter((x) => x.type === 'diff').map((x) => text(x.path))]) {
      if (!path.isAbsolute(file) || c.before.has(file)) continue
      const now = contentOf(file)
      if (now !== undefined) c.before.set(file, now)
    }
  }

  /** Changes the message that lists the open calls, then shows it and what came after it again. */
  private amend(change: (calls: ToolCall[]) => ToolCall[]) {
    const m = this.session.messages[this.batch]
    if (m?.role !== 'assistant') return
    this.session.messages[this.batch] = { ...m, toolCalls: change(m.toolCalls ?? []) }
    for (let index = this.batch; index < this.session.messages.length; index++) this.o.onEvent({ type: 'message', message: this.session.messages[index], index })
  }

  private subject(c: Call): string {
    return commandOf(c.input) || (c.paths[0] && path.relative(this.session.meta.cwd, c.paths[0])) || c.title
  }

  private asCall(c: Call): ToolCall {
    const name = KINDS[c.kind]?.tool ?? 'tool'
    const file = c.paths[0]
    const command = name === 'bash' ? commandOf(c.input) : ''
    const args = name === 'grep' ? { pattern: c.title } : name === 'tool' ? { description: c.title } : { ...c.input, ...(command && { command }), ...(file && { path: file }), ...(!file && !Object.keys(c.input).length && { description: c.title }) }
    return { id: c.id, name, arguments: JSON.stringify(args) }
  }

  /** Keeps what a finished edit replaced, so it can be undone. The program may have written it before it said so. */
  private keep(c: Call) {
    for (const [file, seen] of c.before) {
      const now = contentOf(file)
      if (now === undefined) continue
      let before: string | null = seen
      const d = c.content.find((x) => x.type === 'diff' && text(x.path) === file)
      if (d && seen === now) {
        if (d.oldText == null) before = null
        else if (now !== null && text(d.newText) && now.includes(text(d.newText))) before = now.replace(text(d.newText), () => text(d.oldText))
      }
      if (before === now) continue
      keepForUndo(this.session, this.turnAt, file, before)
      // As it was left, so a later change by somebody else shows.
      const touched = (this.session.touched ??= {})
      delete touched[file]
      try {
        touched[file] = fs.statSync(file).mtimeMs
      } catch {
        /* It deleted it. */
      }
      for (const old of Object.keys(touched).slice(0, -200)) delete touched[old]
    }
  }

  private finish(c: Call, status: string) {
    if (!this.calls.delete(c.id)) return
    if (!c.denied) this.keep(c)
    const isError = status === 'failed'
    const display = this.display(c)
    const said = c.content
      .filter((x) => x.type === 'content')
      .map((x) => text((x.content as Json | undefined)?.text))
      .filter(Boolean)
      .join('\n')
    const content = c.denied ? 'Error: The user said no.' : `${isError ? 'Error: ' : ''}${said || (isError ? 'It did not finish.' : 'Done.')}`
    const name = this.asCall(c).name
    if (display) (this.session.displays ??= {})[c.id] = display
    else this.bare.push(c.id)
    if (c.denied) (this.session.denied ??= []).push(c.id)
    this.o.onEvent({ type: 'tool_end', callId: c.id, name, result: { content, isError: isError || c.denied, ...(display && { display }) }, durationMs: Date.now() - c.startedAt, ...(c.denied && { denied: true }) })
    this.push({ role: 'tool', toolCallId: c.id, name, content } as ChatMessage)
    this.joinAsides()
  }

  /** Finished calls of this turn that have nothing to show yet, for a picture that turns up late. */
  private bare: string[] = []
  private turnStart = 0

  /** A picture the program made by itself, shown at the call that made it, or at the turn's last one. */
  private latePicture() {
    const display = this.remote ? this.o.picture?.(this.remote, this.turnStart) : undefined
    const id = this.bare.pop()
    this.bare = []
    if (!display || !id) return
    ;(this.session.displays ??= {})[id] = display
    const m = this.session.messages.findLast((x) => x.role === 'tool' && x.toolCallId === id)
    this.o.onEvent({ type: 'tool_end', callId: id, name: m?.role === 'tool' ? (m.name ?? 'tool') : 'tool', result: { content: String(m?.content ?? ''), display }, durationMs: 0 })
  }

  private display(c: Call): ToolDisplay | undefined {
    const own = this.lent(c) ? this.shown.findIndex((x) => c.title.includes(x.name)) : -1
    if (own >= 0) return this.shown.splice(own, 1)[0].display
    const made = this.remote ? this.o.picture?.(this.remote, c.startedAt) : undefined
    if (made) return made
    const d = c.content.find((x) => x.type === 'diff')
    return d && text(d.path) ? makeDiff(text(d.path), text(d.oldText), text(d.newText)) : undefined
  }

  // ---------------------------------------------------------------- what the program asks

  private async serve(method: string, params: Json): Promise<unknown> {
    if (method !== 'session/request_permission') throw new AcpError(-32601, `Nino does not offer ${method}.`)
    const cancelled = { outcome: { outcome: 'cancelled' } }
    if (!this.turn || this.stopped || params.sessionId !== this.remote) return cancelled
    const asked = (params.toolCall ?? {}) as Json
    const id = text(asked.toolCallId)
    if (!this.calls.has(id)) this.toolCall({ status: 'pending', ...asked, sessionUpdate: 'tool_call' })
    else this.toolCall({ ...asked, status: undefined, sessionUpdate: 'tool_call_update' })
    const c = this.calls.get(id)
    if (!c) return cancelled
    const options = list(params.options).map((o) => ({ id: text(o.optionId), name: text(o.name), kind: text(o.kind) }))
    const pick = (...kinds: string[]) => kinds.map((k) => options.find((o) => o.kind === k)).find(Boolean)
    const always = pick('allow_always')
    const near = KINDS[c.kind]
    const diff = c.content.find((x) => x.type === 'diff')
    const command = commandOf(c.input)
    const choose = (o: (typeof options)[number] | undefined) => (o ? { outcome: { outcome: 'selected', optionId: o.id } } : cancelled)
    // Nino's own tools ask by themselves when they need to.
    if (this.lent(c)) return choose(pick('allow_once'))
    const rules = this.o.permissions
    const name = diff ? (diff.oldText == null ? 'write_file' : 'edit_file') : near?.tool === 'bash' && !command ? c.title : (near?.tool ?? c.title)
    const tool = { name: near?.tool === 'bash' ? 'bash' : name, kind: near?.kind ?? 'other', readOnly: near?.kind === 'read', ...(c.kind === 'delete' && { deletes: `Deletes files: ${c.paths.slice(0, 6).map((p) => path.relative(this.session.meta.cwd, p) || p).join(', ') || c.title}${c.paths.length > 6 ? ', …' : ''}.` }) } as Tool
    const verdict = rules?.check(tool, this.subject(c))
    const weighed = verdict?.decision === 'ask' && verdict.weigh ? await this.weigh(c) : null
    if (this.stopped) return cancelled
    if (verdict?.decision === 'allow' || weighed?.safe) return choose(pick('allow_once'))
    if (verdict?.decision === 'deny') {
      c.denied = true
      return choose(pick('reject_once', 'reject_always'))
    }
    this.asking = `${name} ${this.subject(c)}`.slice(0, 300)
    const answer = await this.o.askPermission({
      callId: id,
      tool: name,
      kind: near?.kind ?? 'other',
      subject: this.subject(c),
      input: diff ? { path: text(diff.path), ...(diff.oldText == null ? { content: text(diff.newText) } : { old_string: text(diff.oldText), new_string: text(diff.newText) }) } : { ...c.input, ...(command && { command }) },
      reason: verdict && weighed ? unsafeReason(verdict.reason, weighed.why) : (verdict?.reason ?? ''),
      suggestedRule: rules ? rules.suggestRule(tool, this.subject(c)) : (always?.name ?? ''),
      ...(!rules && { by: this.o.program.name }),
    }).finally(() => (this.asking = null))
    if (this.stopped) return cancelled
    // Never more than was agreed to: "allow" falls back to nothing wider.
    // With Nino's rules, "always" is a rule of this chat; the program goes on asking and gets its answer from that.
    if (rules && answer.type === 'allowAlways') rules.remember(tool, this.subject(c))
    const chosen = answer.type === 'allowAlways' && !rules ? pick('allow_always', 'allow_once') : answer.type !== 'deny' ? pick('allow_once') : pick('reject_once', 'reject_always')
    if (answer.type === 'deny') c.denied = true
    return choose(chosen)
  }

  /** Whether something the program wants to delete may go without asking you. */
  private async weigh(c: Call): Promise<Weighed> {
    const no = { safe: false, why: 'It could not check whether this is safe' }
    if (!this.o.weigh) return no
    const stop = new AbortController()
    this.weighing.add(stop)
    const command = commandOf(c.input)
    const cwd = folderOf(c.input)
    try {
      return await this.o.weigh(c.kind === 'delete' ? { files: c.paths } : { command: command || c.title }, stop.signal, {
        judge: (system, question, signal) => this.judge(`${system}\n\n${question}`, signal),
        ...(cwd && { cwd: path.resolve(this.session.meta.cwd, cwd) }),
        sureOfCwd: !!cwd,
      })
    } catch {
      return no
    } finally {
      this.weighing.delete(stop)
    }
  }
  private readonly weighing = new Set<AbortController>()

  /** Asks the program's model, in a new conversation of its own that may only read and knows nothing of this one. */
  private async judge(prompt: string, signal: AbortSignal): Promise<string> {
    const client = this.client
    if (!client) return ''
    const made = await client.request('session/new', { cwd: this.session.meta.cwd, mcpServers: [] }, START_MS)
    const sessionId = text(made.sessionId)
    if (!sessionId || signal.aborted) return ''
    let said = ''
    this.judges.set(sessionId, (delta) => (said += delta))
    const cancel = () => client.notify('session/cancel', { sessionId })
    signal.addEventListener('abort', cancel, { once: true })
    try {
      for (const [o, value] of [
        [this.option('model'), this.option('model')?.value],
        [this.option('mode'), this.option('mode')?.choices.find((x) => /plan/i.test(x.value))?.value],
      ] as const)
        if (o && value) await client.request('session/set_config_option', { sessionId, configId: o.id, value }, START_MS).catch(() => {})
      const r = await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] })
      this.o.onUsage?.(this.session.meta.model.modelId, turnUsage(r))
      return text(r.stopReason) === 'end_turn' ? said : ''
    } finally {
      signal.removeEventListener('abort', cancel)
      this.judges.delete(sessionId)
    }
  }
  private readonly judges = new Map<string, (delta: string) => void>()

  /** A call of one of the tools Nino lends the program. */
  private lent(c: Call): boolean {
    if (KINDS[c.kind] && c.kind !== 'fetch') return false
    // By its title only: what's in the call comes from the model.
    return new RegExp(`(^|[^a-z])${OWN_SERVER}([^a-z]|$)`, 'i').test(c.title) && (this.o.tools?.names() ?? []).some((n) => c.title.includes(n))
  }
}
