import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AgentEvent, PermissionRequest, TurnEndReason } from '../loop/agent.js'
import type { PermissionAnswer } from '../permissions/permissions.js'
import type { Session } from '../sessions/store.js'
import { makeDiff } from '../tools/diff.js'
import type { ToolDisplay } from '../tools/types.js'
import type { ChatMessage, ImageAttachment, TodoItem, ToolCall } from '../types.js'
import { ACP_VERSION, AcpClient, AcpError, AUTH_REQUIRED } from './client.js'
import type { AcpProgram } from './programs.js'

// A chat whose agent is another program (acp/programs.ts). The program does the thinking and the
// work; this turns what it reports into the same messages and events Nino's own agent makes, so
// the chat, its cards and its approvals look alike. Approvals follow the program's rules.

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
}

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
}

const START_MS = 30_000
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Json[]) : [])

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

  constructor(private readonly o: AcpChatOptions) {
    this.session = o.session
  }

  get running(): boolean {
    return this.busy
  }

  view(): AcpView {
    return { program: this.o.program.id, state: this.state, ...(this.error && { error: this.error }), signIns: this.signIns, options: this.options }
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
      this.can = { load: !!can.loadSession, resume: !!(can.sessionCapabilities as Json | undefined)?.resume }
      // Sign-ins that need a terminal are done in the program itself.
      this.signIns = list(hello.authMethods).filter((m) => !m.type || m.type === 'agent').map((m) => ({ id: text(m.id), name: text(m.name) || text(m.id), ...(text(m.description) && { description: text(m.description) }) }))
    }
    await this.openRemote()
    this.set('ready')
  }

  private can = { load: false, resume: false }

  /** Opens the chat in the program: the one it had before where it can, else a new one. */
  private async openRemote() {
    if (this.remote) return
    const at = { cwd: this.session.meta.cwd, mcpServers: [] }
    const before = this.session.meta.acp?.session
    let result: Json | null = null
    if (before && (this.can.resume || this.can.load)) {
      this.replaying = true
      try {
        result = await this.client!.request(this.can.resume ? 'session/resume' : 'session/load', { sessionId: before, ...at }, START_MS)
        this.remote = before
      } catch (e) {
        if (e instanceof AcpError && e.code === AUTH_REQUIRED) throw e
      } finally {
        this.replaying = false
      }
    }
    if (!this.remote) {
      result = await this.client!.request('session/new', at, START_MS)
      this.remote = text(result?.sessionId)
      if (this.session.messages.length) this.o.onEvent({ type: 'notice', level: 'info', text: `${this.o.program.name} no longer has the earlier messages of this chat, so it starts from here.` })
    }
    this.session.meta.acp = { program: this.o.program.id, session: this.remote }
    this.setOptions(result?.configOptions)
    // Your earlier choices in this chat, where the program still offers them.
    for (const [id, value] of Object.entries(this.session.meta.acpOptions ?? {})) {
      const o = this.options.find((x) => x.id === id)
      if (o && o.value !== value && o.choices.some((c) => c.value === value)) await this.setOption(id, value).catch(() => {})
    }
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

  async setOption(id: string, value: string): Promise<void> {
    if (!this.client || !this.remote) return
    const r = await this.client.request('session/set_config_option', { sessionId: this.remote, configId: id, value }, START_MS)
    this.setOptions(r.configOptions)
    this.session.meta.acpOptions = { ...this.session.meta.acpOptions, [id]: value }
    if (this.session.messages.length) this.o.onSave(this.session)
  }

  // ---------------------------------------------------------------- a turn

  /** Sends a message; sending while the program works stops it first. */
  async send(message: string, attachments: { files?: { name: string; path: string }[]; images?: ImageAttachment[] } = {}): Promise<void> {
    await this.start()
    if (this.state !== 'ready') return
    if (this.turn) {
      this.stop()
      await this.turn
    }
    this.busy = true
    this.turn = this.run(message, attachments).finally(() => (this.turn = null))
    await this.turn
  }

  private async run(message: string, { files = [], images = [] }: { files?: { name: string; path: string }[]; images?: ImageAttachment[] }) {
    const s = this.session
    this.stopped = false
    if (!s.messages.length) s.meta.title = message.split('\n')[0].slice(0, 60) || s.meta.title
    s.turn = { state: 'running', at: Date.now() }
    this.push({ role: 'user', content: message, ...(images.length && { images }) } as ChatMessage)
    this.o.onEvent({ type: 'turn_start' })
    this.o.onSave(s)
    const prompt: Json[] = [
      { type: 'text', text: message },
      ...files.map((f) => ({ type: 'resource_link', uri: pathToFileURL(f.path).href, name: f.name })),
      ...(this.canSendImages ? images.map((i) => ({ type: 'image', data: i.data, mimeType: i.mediaType })) : []),
    ]
    if (images.length && !this.canSendImages) this.o.onEvent({ type: 'notice', level: 'warn', text: `${this.o.program.name} takes no pictures in this chat, so they were not sent.` })
    let reason: TurnEndReason = 'done'
    try {
      const r = await this.client!.request('session/prompt', { sessionId: this.remote, prompt })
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
    for (const c of [...this.calls.values()]) this.finish(c, reason === 'done' ? 'completed' : 'failed')
    this.flush()
    s.turn = { state: reason, at: Date.now() }
    this.o.onSave(s)
    this.busy = false
    this.o.onEvent({ type: 'turn_end', reason })
  }

  stop(): void {
    if (!this.turn || this.stopped) return
    this.stopped = true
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
    this.state = 'off'
  }

  // ---------------------------------------------------------------- what the program reports

  private update(params: Json) {
    if (this.replaying || (this.remote && params.sessionId !== this.remote)) return
    const u = (params.update ?? {}) as Json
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
      c = { id, title: '', kind: 'other', input: {}, content: [], paths: [], startedAt: Date.now() }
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
  }

  /** Changes the message that lists the open calls, then shows it and what came after it again. */
  private amend(change: (calls: ToolCall[]) => ToolCall[]) {
    const m = this.session.messages[this.batch]
    if (m?.role !== 'assistant') return
    this.session.messages[this.batch] = { ...m, toolCalls: change(m.toolCalls ?? []) }
    for (let index = this.batch; index < this.session.messages.length; index++) this.o.onEvent({ type: 'message', message: this.session.messages[index], index })
  }

  private subject(c: Call): string {
    return text(c.input.command) || (c.paths[0] && path.relative(this.session.meta.cwd, c.paths[0])) || c.title
  }

  private asCall(c: Call): ToolCall {
    const name = KINDS[c.kind]?.tool ?? 'tool'
    const file = c.paths[0]
    const args = name === 'grep' ? { pattern: c.title } : name === 'tool' ? { description: c.title } : { ...c.input, ...(file && { path: file }), ...(!file && !Object.keys(c.input).length && { description: c.title }) }
    return { id: c.id, name, arguments: JSON.stringify(args) }
  }

  private finish(c: Call, status: string) {
    if (!this.calls.delete(c.id)) return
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
    if (c.denied) (this.session.denied ??= []).push(c.id)
    this.o.onEvent({ type: 'tool_end', callId: c.id, name, result: { content, isError: isError || c.denied, ...(display && { display }) }, durationMs: Date.now() - c.startedAt, ...(c.denied && { denied: true }) })
    this.push({ role: 'tool', toolCallId: c.id, name, content } as ChatMessage)
  }

  private display(c: Call): ToolDisplay | undefined {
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
    const command = text(c.input.command)
    const answer = await this.o.askPermission({
      callId: id,
      tool: diff ? (diff.oldText == null ? 'write_file' : 'edit_file') : near?.tool === 'bash' && !command ? c.title : (near?.tool ?? c.title),
      kind: near?.kind ?? 'other',
      subject: this.subject(c),
      input: diff ? { path: text(diff.path), ...(diff.oldText == null ? { content: text(diff.newText) } : { old_string: text(diff.oldText), new_string: text(diff.newText) }) } : c.input,
      reason: '',
      suggestedRule: always?.name ?? '',
      by: this.o.program.name,
    })
    if (this.stopped) return cancelled
    // Never more than was agreed to: "allow" falls back to nothing wider.
    const chosen = answer.type === 'allowAlways' ? pick('allow_always', 'allow_once') : answer.type === 'allow' ? pick('allow_once') : pick('reject_once', 'reject_always')
    if (answer.type === 'deny') c.denied = true
    return chosen ? { outcome: { outcome: 'selected', optionId: chosen.id } } : cancelled
  }
}
