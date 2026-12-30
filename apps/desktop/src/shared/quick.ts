import type { Dress } from './themes'

/** What the quick entry box needs to know, and all it can do. */
export interface QuickState {
  theme: 'dark' | 'light' | 'oled' | 'contrast'
  /** The color theme over it, if one is on. */
  dress: Dress | null
  language: string
  systemLanguages: string[]
  platform: string
  nino: { show: boolean; move: boolean; character: 'nino' | 'ali' }
  fontFamily: string
  projects: { id: string; name: string }[]
  model: string
}

export interface QuickApi {
  state(): Promise<QuickState>
  /** Asks the main chat (`main`, its reply comes to the box), or starts a chat in a project and shows it. Resolves to why it couldn't, or null. */
  send(text: string, to: 'main' | string): Promise<string | null>
  hide(): Promise<void>
  /** Shows the main chat in the window. */
  open(): Promise<void>
  /** The box needs this much height for what it shows. */
  size(height: number): void
  /** What the main chat does with what you asked here. */
  onReply(fn: (e: QuickReply) => void): () => void
  /** Called every time the box opens. */
  onShown(fn: () => void): () => void
}

/** `needs`: something waits for you in the chat itself. */
export type QuickReply = { type: 'text'; delta: string } | { type: 'step' } | { type: 'aside'; reply: string } | { type: 'needs' } | { type: 'end'; ok: boolean } | { type: 'error'; message: string }

const KEYS: Record<string, string> = { Mod: 'CommandOrControl', Ctrl: 'Control', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return' }

/** "Alt+Shift+Space" as Settings saves it (see lib/shortcuts), the way Electron names it. */
export const toAccelerator = (combo: string): string => combo.split('+').filter(Boolean).map((k) => KEYS[k] ?? k).join('+')
