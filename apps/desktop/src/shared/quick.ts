/** What the quick entry box needs to know, and all it can do. */
export interface QuickState {
  theme: 'dark' | 'light' | 'oled' | 'contrast'
  language: string
  systemLanguages: string[]
  platform: string
  nino: { show: boolean; move: boolean; character: 'nino' | 'ali' }
  fontFamily: string
  projects: { id: string; name: string }[]
  /** The project on screen in the main window, or null. */
  projectId: string | null
  model: string
}

export interface QuickApi {
  state(): Promise<QuickState>
  /** Starts a chat. Resolves to why it couldn't, or null. */
  send(text: string, projectId: string | null): Promise<string | null>
  hide(): Promise<void>
  /** Called every time the box opens. */
  onShown(fn: () => void): () => void
}

const KEYS: Record<string, string> = { Mod: 'CommandOrControl', Ctrl: 'Control', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return' }

/** "Alt+Shift+Space" as Settings saves it (see lib/shortcuts), the way Electron names it. */
export const toAccelerator = (combo: string): string => combo.split('+').filter(Boolean).map((k) => KEYS[k] ?? k).join('+')
