import type { TaskItem } from '@harness/core/tasks'
import type { Dress } from './themes'

/** The panel's card, without the room for its shadow. */
export const PANEL_WIDTH = 304

/** What the panel at the menu bar icon needs to know, and all it can do. */
export interface PanelState {
  theme: 'dark' | 'light' | 'oled' | 'contrast'
  /** The color theme over it, if one is on. */
  dress: Dress | null
  language: string
  systemLanguages: string[]
  platform: string
  nino: { show: boolean; move: boolean; character: 'nino' | 'ali' }
  fontFamily: string
  needsYou: TaskItem[]
  working: TaskItem[]
  /** The automation that comes next. */
  next: { id: string; name: string; at: number } | null
  /** The quick entry shortcut, where it's on. */
  shortcut: string | null
}

export type PanelAct = { type: 'chat'; id: string } | { type: 'automation'; id: string } | { type: 'ask' | 'main' | 'app' | 'settings' | 'quit' }

export interface PanelApi {
  state(): Promise<PanelState>
  /** The page listens now. */
  ready(): void
  act(a: PanelAct): void
  hide(): void
  /** The card needs this much height. */
  size(height: number): void
  /** Called every time the panel opens; `above` when it opens upwards. */
  onShown(fn: (above: boolean) => void): () => void
  onChanged(fn: () => void): () => void
  onClosing(fn: () => void): () => void
}
