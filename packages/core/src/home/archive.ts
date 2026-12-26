import fs from 'node:fs'
import type { ChatMessage } from '../types.js'

// Messages that left the main chat's history (summarized to make room, or cleared), kept in a file
// so they can still be read. One message a line, oldest first.

const PAGE = 60

export class ChatArchive {
  constructor(private readonly file: string) {}

  add(messages: readonly ChatMessage[]): void {
    // A summary stands for messages that are here already; its text would only repeat them.
    const lines = messages.filter((m, i) => !isSummary(m) && !(i > 0 && isSummary(messages[i - 1]))).map((m) => JSON.stringify(m.role === 'user' && m.images ? { ...m, images: undefined } : m))
    if (lines.length) fs.appendFileSync(this.file, `${lines.join('\n')}\n`)
  }

  private read(): ChatMessage[] {
    let raw: string
    try {
      raw = fs.readFileSync(this.file, 'utf8')
    } catch {
      return []
    }
    return raw.split('\n').flatMap((l) => {
      try {
        const m = JSON.parse(l) as ChatMessage
        return m && typeof m === 'object' && 'role' in m ? [m] : []
      } catch {
        return []
      }
    })
  }

  get size(): number {
    try {
      return fs.statSync(this.file).size
    } catch {
      return 0
    }
  }

  /** The messages before the last `skip`, a page at a time; `more` says whether older ones are left. */
  page(skip = 0): { messages: ChatMessage[]; more: boolean; next: number } {
    const all = this.read()
    const end = Math.max(0, all.length - skip)
    let from = Math.max(0, end - PAGE)
    // Pages start at something the user said, so no answer stands without its question.
    while (from > 0 && all[from].role !== 'user') from--
    return { messages: all.slice(from, end), more: from > 0, next: all.length - from }
  }

  clear(): void {
    fs.rmSync(this.file, { force: true })
  }
}

const isSummary = (m: ChatMessage) => m.role === 'user' && m.content.startsWith('[Summary of the earlier conversation]')
