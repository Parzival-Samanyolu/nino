/** What the end of a chat looks like, in pixels from the top of everything said. */
export interface ChatEnd {
  /** The furthest it scrolls. */
  end: number
  /** The newest reply, or what the chat asks you. */
  top: number
  height: number
  /** The chat's window, and how much of its top Nino takes. */
  view: number
  clear: number
  /** The chat waits for your answer. */
  asks: boolean
}

/**
 * Where a chat rests: its end, but never so far down that the newest reply, or what it asks you, goes
 * under Nino because a checklist or a preview follows it. A reply too long to fit is followed to its end.
 */
export function restAt({ end, top, height, view, clear, asks }: ChatEnd): number {
  if (!asks && height > view - clear) return end
  return Math.max(0, Math.min(end, top - clear))
}
