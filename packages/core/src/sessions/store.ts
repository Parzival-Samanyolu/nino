import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { chatPreview } from '../bots/preview.js'
import type { PermissionMode } from '../types.js'
import type { ChatMessage, ModelRef, TodoItem } from '../types.js'
import type { ToolDisplay } from '../tools/types.js'
import type { TurnEndReason } from '../loop/agent.js'
import type { Aside } from '../loop/aside.js'

export interface SessionMeta {
  id: string
  title: string
  cwd: string
  model: ModelRef
  createdAt: number
  updatedAt: number
  /** The project the chat belongs to. Unset: the project whose folder is `cwd`, if any. */
  projectId?: string
  /** The bot this chat was started with (Settings › Bots). Kept when bots are turned off. */
  botId?: string
  /** One line of the last message, shown in lists of chats. */
  preview?: string
  /** Mixture of Agents for this chat (the composer toggle). Unset follows `moa.enabled`. */
  moa?: boolean
  /** Set on a lobby's transcript (Settings `lobbies`): a group chat with several bots. */
  lobbyId?: string
  /** Set on chats a gateway runs, e.g. "imessage:+15551234567" (one chat per sender) or "whatsapp:self". */
  gateway?: string
  /**
   * Another program's agent has run this chat (acp/programs.ts): its own id for it, how many of the
   * chat's messages it has, a mark of the last of those, and of the background it was last given.
   */
  acp?: { program: string; session?: string; seen?: number; mark?: string; context?: string }
  /** The one main chat: tied to no project, never deleted or pruned, and always there. */
  main?: boolean
  /** Work the main chat handed to this one; its result is reported there. Only in chats from before `work`. */
  fromMain?: boolean
  /** A job in the background of another chat, which shows it and gets its report. It isn't listed itself. */
  work?: WorkMeta
  /** A job this chat started is done and hasn't been looked over yet: its next turn is about that. */
  owes?: boolean
  /** A morning brief's own run. The brief itself is told in the main chat, so this isn't listed. */
  brief?: boolean
  /** A run of an automation that tells its result in the main chat; it isn't listed either. */
  auto?: boolean
  /** What you chose of that program's settings for this chat. */
  acpOptions?: Record<string, string>
  /** When you started a new gateway chat (/new): this one stays in history and gets no more messages. */
  gatewayEnded?: number
  /** How the latest turn is going or ended (the session's `turn`), for lists of chats. */
  ended?: 'running' | TurnEndReason
}

/** What the app keeps about a job, so it can go on after the app was closed. */
export interface WorkMeta {
  chat: string
  /** The permission mode it works in, kept so it goes on in the same one after the app was closed. */
  mode?: PermissionMode
  /** Its changes were put back. */
  undone?: boolean
  /** Not told yet to the chat that started it. */
  open?: boolean
  /** The command that proves it done. The app runs it when the job says it is, and hands the job back while it fails. */
  check?: string
  /** The check it was given, before it named another. */
  given?: string
  /** Times the check failed since the job was last given something to do, and its last failure (the same again and again gets nowhere). */
  tries?: number
  failure?: string
  /** Times it went on by itself after the step limit, was sent back after a look, and was picked up after the app was closed. */
  went?: number
  sent?: number
  picked?: number
}

export interface Session {
  meta: SessionMeta
  /** Conversation history without the system prompt (it's rebuilt every request). */
  messages: ChatMessage[]
  todos: TodoItem[]
  /** Rich tool output (diffs) keyed by tool call id, so reopened sessions still show them. */
  displays?: Record<string, ToolDisplay>
  /** Tool calls the user denied. */
  denied?: string[]
  /** Files as they were before each turn's edits, so a turn can be reverted. */
  checkpoints?: Checkpoint[]
  /** Turns whose changes were reverted, so the chat can say so instead of offering it again. */
  undone?: UndoneTurn[]
  /** What you wrote while a turn was running, until it joins `messages`. */
  asides?: Aside[]
  /** A note for the model, sent with the next user message (e.g. files the user reverted). */
  pendingNote?: string
  /** How the latest turn is going or ended; anything but 'done' means it didn't finish. */
  turn?: { state: 'running' | TurnEndReason; at: number }
  /** Files the latest turn edited (absolute path → mtime after the edit), to spot changes after a crash. */
  touched?: Record<string, number>
  /** Usage of the last request, used to decide when to compact. */
  lastPromptTokens?: number
}

export interface Checkpoint {
  /** Index in `messages` of the user message that started the turn. */
  at: number
  /** Absolute path → content before the turn's first edit, or null if the turn created the file. */
  files: Record<string, string | null>
}

export interface UndoneTurn {
  /** Index in `messages` of the user message that started the turn (as in `Checkpoint.at`). */
  at: number
  /** Absolute paths that were put back. */
  files: string[]
}

export function newSession(cwd: string, model: ModelRef, opts: { botId?: string; lobbyId?: string; projectId?: string } = {}): Session {
  const now = Date.now()
  return {
    meta: { id: randomUUID(), title: 'New chat', cwd, model, createdAt: now, updatedAt: now, ...(opts.botId ? { botId: opts.botId } : {}), ...(opts.lobbyId ? { lobbyId: opts.lobbyId } : {}), ...(opts.projectId ? { projectId: opts.projectId } : {}) },
    messages: [],
    todos: [],
  }
}

/** One JSON file per session. Written atomically (tmp + rename). */
export class SessionStore {
  constructor(private readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true })
  }

  private file(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error('Invalid session id')
    return path.join(this.dir, `${id}.json`)
  }

  save(session: Session): void {
    session.meta.updatedAt = Date.now()
    this.write(session)
  }

  /** Files a chat under a project without counting as a change to the chat (its date stays). */
  setProject(id: string, projectId: string): void {
    const session = this.load(id)
    if (!session || session.meta.projectId === projectId) return
    session.meta.projectId = projectId
    this.write(session)
  }

  private write(session: Session): void {
    if (session.turn) session.meta.ended = session.turn.state
    const target = this.file(session.meta.id)
    const tmp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(session))
    fs.renameSync(tmp, target)
  }

  load(id: string): Session | null {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8'))
    } catch {
      return null
    }
  }

  list(filter?: { cwd?: string }): SessionMeta[] {
    const metas: SessionMeta[] = []
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue
      try {
        const s = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')) as Session
        // Compare in NFC: macOS can hand back the same folder name in a different Unicode form (ı, ü…).
        if (!filter?.cwd || s.meta.cwd.normalize('NFC') === filter.cwd.normalize('NFC')) metas.push({ ...s.meta, preview: s.meta.preview || chatPreview(s.messages) || undefined, ended: s.turn?.state })
      } catch {
        /* skip corrupt */
      }
    }
    return metas.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  delete(id: string): void {
    fs.rmSync(this.file(id), { force: true })
  }

  /** Deletes chats last changed before `before` (ms since epoch), except those `keep` returns true for. Returns the deleted ids. */
  prune(before: number, keep: (id: string) => boolean = () => false): string[] {
    const gone: string[] = []
    for (const meta of this.list()) {
      if (meta.updatedAt >= before || keep(meta.id)) continue
      this.delete(meta.id)
      gone.push(meta.id)
    }
    return gone
  }

  deleteAll(): void {
    for (const name of fs.readdirSync(this.dir)) if (name.endsWith('.json')) fs.rmSync(path.join(this.dir, name))
  }
}

export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ')
  return line.length > 60 ? line.slice(0, 57) + '…' : line || 'New chat'
}
