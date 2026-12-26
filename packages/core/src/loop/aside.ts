import { mixtureTranscript } from '../moa/mixture.js'
import type { Provider } from '../providers/types.js'
import type { ChatMessage, FileAttachment, ImageAttachment, ToolCall, ToolSchema, Usage } from '../types.js'

// Talking while the agent works. What you write during a turn is answered at once by a request of
// its own, beside the turn; both then join the history before the turn's next step, so the work
// takes it up. A chat is never locked while a long job runs. The reply may look things up with
// tools that only read, so a new question gets a real answer meanwhile.

/** Something the user wrote while a turn ran, and what was answered, until both join the history. */
export interface Aside {
  id: string
  text: string
  files?: FileAttachment[]
  images?: ImageAttachment[]
  /** `answering`: the reply is being written. `later`: it couldn't be, so the turn's next step answers. */
  state: 'answering' | 'answered' | 'later'
  reply: string
  /** The tools it looked things up with. */
  looked?: string[]
}

/** What a reply beside the work may look things up with, when nothing has to be allowed first. */
export const ASIDE_TOOLS: ReadonlySet<string> = new Set(['read_file', 'list_dir', 'glob', 'grep', 'web_search', 'web_fetch', 'session_search', 'mail_search', 'mail_read', 'notes_search', 'notes_read', 'overview', 'read_chat', 'list_automations'])
/** How often one reply may look things up. */
const LOOKS = 5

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
- A question: answer it, about the job or about anything else. Use what is below.
- Something to add or change: say you will take it up, never that it is done.
- How it is going: say where the job stands, from what is below.
- Never say that you cannot talk or that they have to wait.`

export function asideRequest(s: AsideScene, text: string, images: ImageAttachment[] | undefined, others: Aside[], lookups: ToolSchema[] = [], program = false) {
  const now = [
    s.approval && `Waiting for the user to allow: ${s.approval}. They allow or deny it with the buttons in the chat; writing "yes" does not allow it, so tell them so if they try.`,
    !s.approval && s.working.length && `Running now: ${s.working.join('; ')}`,
    s.writing.trim() && `Writing now: ${s.writing.trim().slice(-1500)}`,
    s.todos.length && `Checklist:\n${s.todos.map((t) => `- [${t.status === 'completed' ? 'x' : t.status === 'in_progress' ? '>' : ' '}] ${t.content}`).join('\n')}`,
    ...others.map((o) => `The user also just wrote: ${o.text}${o.reply ? `\nYou answered: ${o.reply}` : ''}`),
  ].filter(Boolean)
  const messages: ChatMessage[] = [
    { role: 'system', content: `You are ${s.name}. ${RULES}\n- ${program ? 'Change nothing and run nothing here. When they want something stopped, tell them the Stop button does that.' : 'You can change nothing here. Interrupt is for when they want the running step or the whole job stopped. Never use it otherwise.'}\n- ${program ? 'Answer from what is below where you can. Reading a file is fine; anything else waits for the next step of the job.' : lookups.length ? 'What you do not know yet you may look up with the other tools, which only read. Say in a few words what you look at first when it takes more than one. A longer answer is fine when they ask for one.' : 'If you would have to look something up, say you will do it with the next step.'}${s.language.trim() ? `\n- Reply in ${s.language.trim()}.` : ''}` },
    { role: 'user', content: `# The chat so far\n${mixtureTranscript(s.messages)}\n\n# The job right now\n${now.join('\n\n') || 'Thinking about the next step.'}\n\n# What the user just wrote\n${text}`, ...(images?.length && { images }) },
  ]
  const tools: ToolSchema[] = [
    {
      name: INTERRUPT,
      description: 'Stops work, only when the user asks for that. "step" ends the command or step running now, and the job goes on with their new message. "all" ends the whole job.',
      parameters: { type: 'object', properties: { what: { type: 'string', enum: ['step', 'all'] } }, required: ['what'] },
    },
    ...lookups,
  ]
  return { messages, tools }
}

/** Streams the reply, looking things up in between. `stop` says what the user wanted stopped, if anything. */
export async function answerAside(
  provider: Provider,
  model: string,
  req: ReturnType<typeof asideRequest>,
  signal: AbortSignal,
  stallMs: number,
  onText: (delta: string) => void,
  lookUp: (call: ToolCall) => Promise<string>,
): Promise<{ stop?: 'step' | 'all'; usage: Usage[] }> {
  const usage: Usage[] = []
  const messages = [...req.messages]
  let said = false
  for (let round = 0; ; round++) {
    const calls: ToolCall[] = []
    let content = ''
    const tools = round < LOOKS ? req.tools : req.tools.slice(0, 1)
    for await (const ev of provider.chat({ model, messages, tools, signal, stallMs })) {
      if (ev.type === 'text') {
        if (said && !content && ev.delta.trim()) onText('\n\n')
        content += ev.delta
        onText(ev.delta)
      } else if (ev.type === 'tool_call') calls.push(ev.call)
      else if (ev.type === 'usage') usage.push(ev.usage)
    }
    said ||= !!content.trim()
    const stop = calls.find((c) => c.name === INTERRUPT)
    if (stop) return { usage, stop: /"all"/.test(stop.arguments) ? 'all' : 'step' }
    if (!calls.length || round >= LOOKS) return { usage }
    messages.push({ role: 'assistant', content, toolCalls: calls })
    const found = await Promise.all(calls.map(lookUp))
    calls.forEach((c, i) => messages.push({ role: 'tool', toolCallId: c.id, name: c.name, content: found[i] }))
  }
}

/** What the turn's next step is told about messages that were answered beside it. */
export const ASIDE_NOTE = `The user wrote the message(s) above while you were working, and you answered them as shown. Now take them into account: do what they ask for, or change course if they want that, then go on with the job. Do not repeat the answer you already gave.`
/** The same, after the job had ended. */
export const ASIDE_TAIL = `${ASIDE_NOTE} If nothing is left to do or say, reply with only: OK`
export const ASIDE_LATER = `The user wrote this while you were working and has no answer yet. Answer it first, in a sentence or two, then take it into account and go on with the job.`
export const nothingLeft = (text: string): boolean => /^\W*(ok|okay)\W*$/i.test(text.trim())
