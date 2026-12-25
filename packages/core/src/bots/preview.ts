import type { ChatMessage } from '../types.js'

/** One line of the last thing said in a chat, for lists of chats (synthetic notes and tool output skipped). */
export function chatPreview(messages: ChatMessage[], max = 100): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role === 'tool' || m.role === 'system' || (m.role === 'user' && m.synthetic)) continue
    const line = m.content.replace(/[`*_#>]+/g, '').replace(/\s+/g, ' ').trim()
    if (!line) continue
    return line.length > max ? `${line.slice(0, max - 1)}…` : line
  }
  return ''
}
