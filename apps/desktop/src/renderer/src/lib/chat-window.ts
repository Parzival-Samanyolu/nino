import type { ChatMessage } from '../../../shared/ipc'

/** How many messages a long chat draws at a time. Older ones come in as you scroll up to them. */
export const PAGE = 24

/** Whether a message shows anything of its own (tool results show inside the card of their call). */
const drawn = (m: ChatMessage) => (m.role === 'user' && m.synthetic !== 'reminder' && m.synthetic !== 'check' && !m.work?.quiet) || (m.role === 'assistant' && !!(m.content?.trim() || m.toolCalls?.length || m.reasoning))

/**
 * The first message to draw so that `count` of those before `end` show. It goes on back to what you
 * wrote when that is near, so a chat doesn't open in the middle of a reply.
 */
export function windowStart(messages: ChatMessage[], end = messages.length, count = PAGE): number {
  let at = Math.min(end, messages.length)
  for (let left = count; at > 0 && left > 0; ) if (drawn(messages[--at])) left--
  for (let i = at, left = count; i >= 0 && left > 0; i--) {
    const m = messages[i]
    if (!m) break
    if (m.role === 'user' && !m.synthetic && !m.aside) return i
    if (drawn(m)) left--
  }
  while (at > 0 && !drawn(messages[at])) at--
  return at
}

/** How many of the messages from `from` on show. */
export const drawnFrom = (messages: ChatMessage[], from: number) => messages.reduce((n, m, i) => (i >= from && drawn(m) ? n + 1 : n), 0)
