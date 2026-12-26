import type { AutomationRun } from '../automations/runs.js'
import type { SessionMeta } from './store.js'

// The Tasks page: everything Nino has going, in every project, sorted by who it waits on.

export type TaskState = 'approval' | 'question' | 'review' | 'working' | 'done' | 'stopped' | 'failed'

export interface TaskItem {
  /** The chat to open. */
  sessionId: string
  /** Set when an automation started it. */
  runId?: string
  /** Set for a job in the background of the chat to open, and for such a run. */
  workId?: string
  title: string
  projectId?: string
  state: TaskState
  /** Emails to look over, for 'review'. */
  count?: number
  /** When it last changed. */
  at: number
}

export interface TaskBoard {
  needsYou: TaskItem[]
  working: TaskItem[]
  done: TaskItem[]
}

export interface TaskSources {
  /** Saved chats, each with its project. */
  chats: (Pick<SessionMeta, 'id' | 'title' | 'updatedAt' | 'ended' | 'work'> & { projectId?: string })[]
  /** Chats with a turn in progress, waiting for an answer, and of those the ones that asked a question. */
  running: readonly string[]
  awaiting: readonly string[]
  questions: readonly string[]
  runs: readonly AutomationRun[]
  /** The main chat. Runs that tell their result there open it. */
  main?: string
  now: number
}

/** How long, and how many, finished tasks stay on the page. */
export const DONE_DAYS = 7
export const DONE_MAX = 40

export function taskBoard({ chats, running, awaiting, questions, runs, main, now }: TaskSources): TaskBoard {
  const all: TaskItem[] = []
  const runOf = new Map(runs.filter((r) => r.automationId).map((r) => [r.sessionId, r]))
  const seen = new Set<string>()
  const busy = (id: string): TaskState | null => (awaiting.includes(id) ? (questions.includes(id) ? 'question' : 'approval') : running.includes(id) ? 'working' : null)
  for (const r of runs) {
    const c = chats.find((x) => x.id === r.sessionId)
    const review = r.drafts.filter((d) => d.status === 'pending' || d.status === 'failed').length
    // Emails written in an ordinary chat are that chat's own; only waiting ones are listed for it.
    if (!r.automationId && !review) continue
    if (r.automationId) seen.add(r.sessionId)
    const state = busy(r.sessionId) ?? (r.status === 'running' ? 'working' : review ? 'review' : r.status === 'failed' ? 'failed' : 'done')
    if (!r.automationId && state !== 'review') continue
    all.push({ ...(r.told && main ? { sessionId: main, workId: r.sessionId } : { sessionId: r.sessionId }), runId: r.id, title: r.name, projectId: c?.projectId, state, ...(state === 'review' && { count: review }), at: r.finishedAt ?? r.startedAt })
  }
  for (const c of chats) {
    if (seen.has(c.id) || runOf.has(c.id)) continue
    const state = busy(c.id) ?? (!c.ended || c.ended === 'done' ? 'done' : c.ended === 'aborted' ? 'stopped' : 'failed')
    all.push({ sessionId: c.work?.chat ?? c.id, ...(c.work && { workId: c.id }), title: c.title, projectId: c.projectId, state, at: c.updatedAt })
  }
  all.sort((a, b) => b.at - a.at)
  const needs: readonly TaskState[] = ['approval', 'question', 'review']
  return {
    needsYou: all.filter((x) => needs.includes(x.state)),
    working: all.filter((x) => x.state === 'working'),
    done: all.filter((x) => x.state !== 'working' && !needs.includes(x.state) && x.at >= now - DONE_DAYS * 86_400_000).slice(0, DONE_MAX),
  }
}

const SAYS: Record<TaskState, string> = { approval: 'needs an OK', question: 'asked a question', review: 'emails to look over', working: 'under way', done: 'done', stopped: 'stopped by the user', failed: 'did not finish' }

/** The board as the morning brief's prompt gets it: titles and states only. `skip` leaves out the brief's own runs. */
export function briefContext(board: TaskBoard, now: number, skip: (x: TaskItem) => boolean = () => false): string {
  const part = (name: string, items: TaskItem[]) => {
    const shown = items.filter((x) => !skip(x)).slice(0, 15)
    return shown.length ? `${name}:\n${shown.map((x) => `- ${x.title.replace(/\s+/g, ' ')} (${SAYS[x.state]})`).join('\n')}` : `${name}: nothing`
  }
  return ['Tasks in the app right now.', part('Waiting for the user', board.needsYou), part('Being worked on', board.working), part('Ended since yesterday', board.done.filter((x) => x.at >= now - 86_400_000))].join('\n\n')
}
