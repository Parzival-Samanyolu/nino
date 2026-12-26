import { mixtureTranscript } from '../moa/mixture.js'
import type { Provider } from '../providers/types.js'
import type { ChatMessage, FileAttachment, ImageAttachment, ToolCall, Usage } from '../types.js'

// Talking while the agent works. What you write during a turn is answered at once by a request of
// its own, beside the turn; both then join the history before the turn's next step, so the work
// takes it up. A chat is never locked while a long job runs.

/** Something the user wrote while a turn ran, and what was answered, until both join the history. */
export interface Aside {
  id: string
  text: string
  files?: FileAttachment[]
  images?: ImageAttachment[]
  /** `answering`: the reply is being written. `later`: it couldn't be, so the turn's next step answers. */
  state: 'answering' | 'answered' | 'later'
  reply: string
}

/** Where the turn stands, for the reply. */
export interface AsideScene {
  name: string
  language: string
  messages: ChatMessage[]
  /** What the turn is writing right now. */
  writing: string
  /** Tool calls going on now, e.g. "bash npm test". */
  working: string[]
  /** An approval the turn waits for, e.g. "bash rm -rf dist". */
  approval: string | null
  todos: { content: string; status: string }[]
}

const INTERRUPT = 'interrupt'

const RULES = `You are in the middle of a job in this chat, and the user just wrote to you. Answer them now, in one to three short sentences, in the language they wrote in.
- The job goes on meanwhile. You get their message again at the job's next step, with this reply, and act on it there.
- A question: answer it from what is below. If you would have to look something up, say you will do it with the next step.
- Something to add or change: say you will take it up, never that it is done.
- How it is going: say where the job stands, from what is below.
- You can run nothing here. The one tool, interrupt, is for when they want the running step or the whole job stopped. Never use it otherwise.
- Never say that you cannot talk or that they have to wait.`

export function asideRequest(s: AsideScene, text: string, images: ImageAttachment[] | undefined, others: Aside[]) {
  const now = [
    s.approval && `Waiting for the user to allow: ${s.approval}. They allow or deny it with the buttons in the chat; writing "yes" does not allow it, so tell them so if they try.`,
    !s.approval && s.working.length && `Running now: ${s.working.join('; ')}`,
    s.writing.trim() && `Writing now: ${s.writing.trim().slice(-1500)}`,
    s.todos.length && `Checklist:\n${s.todos.map((t) => `- [${t.status === 'completed' ? 'x' : t.status === 'in_progress' ? '>' : ' '}] ${t.content}`).join('\n')}`,
    ...others.map((o) => `The user also just wrote: ${o.text}${o.reply ? `\nYou answered: ${o.reply}` : ''}`),
  ].filter(Boolean)
  const messages: ChatMessage[] = [
    { role: 'system', content: `You are ${s.name}. ${RULES}${s.language.trim() ? `\n- Reply in ${s.language.trim()}.` : ''}` },
    { role: 'user', content: `# The chat so far\n${mixtureTranscript(s.messages)}\n\n# The job right now\n${now.join('\n\n') || 'Thinking about the next step.'}\n\n# What the user just wrote\n${text}`, ...(images?.length && { images }) },
  ]
  const tools = [
    {
      name: INTERRUPT,
      description: 'Stops work, only when the user asks for that. "step" ends the command or step running now, and the job goes on with their new message. "all" ends the whole job.',
      parameters: { type: 'object', properties: { what: { type: 'string', enum: ['step', 'all'] } }, required: ['what'] },
    },
  ]
  return { messages, tools }
}

/** Streams the reply. `stop` says what the user wanted stopped, if anything. */
export async function answerAside(provider: Provider, model: string, req: ReturnType<typeof asideRequest>, signal: AbortSignal, stallMs: number, onText: (delta: string) => void): Promise<{ stop?: 'step' | 'all'; usage?: Usage }> {
  let call: ToolCall | undefined
  let usage: Usage | undefined
  for await (const ev of provider.chat({ model, ...req, signal, stallMs })) {
    if (ev.type === 'text') onText(ev.delta)
    else if (ev.type === 'tool_call' && ev.call.name === INTERRUPT) call = ev.call
    else if (ev.type === 'usage') usage = ev.usage
  }
  if (!call) return { usage }
  return { usage, stop: /"all"/.test(call.arguments) ? 'all' : 'step' }
}

/** What the turn's next step is told about messages that were answered beside it. */
export const ASIDE_NOTE = `The user wrote the message(s) above while you were working, and you answered them as shown. Now take them into account: do what they ask for, or change course if they want that, then go on with the job. Do not repeat the answer you already gave.`
/** The same, after the job had ended. */
export const ASIDE_TAIL = `${ASIDE_NOTE} If nothing is left to do or say, reply with only: OK`
export const ASIDE_LATER = `The user wrote this while you were working and has no answer yet. Answer it first, in a sentence or two, then take it into account and go on with the job.`
export const nothingLeft = (text: string): boolean => /^\W*(ok|okay)\W*$/i.test(text.trim())
