import { useEffect, useSyncExternalStore } from 'react'
import { BUILTIN_THEMES, DEFAULT_THEME, dress, isPlainTheme, lookOf, type Look, type ThemeInfo } from '@harness/core/themes'
import type { Settings, UiEvent } from '../../../shared/ipc'
import type { ThemeOffer, ThemesNow } from '../../../shared/themes'
import { api } from './api'
import { changeTheme } from './motion'

// The color themes as the window knows them: the app's own (read once), yours, the one being made,
// and a file somebody opened. Main keeps the files; pictures come from nino-media: addresses.

interface Known extends ThemesNow {
  own: Record<string, ThemeInfo>
  offer: ThemeOffer | null
}

let known: Known = { draft: null, mine: [], own: {}, offer: null }
const watchers = new Set<() => void>()
const set = (next: Partial<Known>) => {
  known = { ...known, ...next }
  watchers.forEach((w) => w())
}
export const useThemes = () => useSyncExternalStore((w) => (watchers.add(w), () => void watchers.delete(w)), () => known)

let started = false
function start() {
  if (started) return
  started = true
  api.onEvent((e: UiEvent) => {
    if (e.type === 'themes') set(e.now)
    else if (e.type === 'theme_offer') set({ offer: e.offer })
  })
  void api.themes.now().then(set, () => {})
  void api.themes.waiting().then((offer) => offer && set({ offer }), () => {})
}

async function own(id: string): Promise<ThemeInfo | null> {
  if (known.own[id]) return known.own[id]
  const info = await api.themes.info(id).catch(() => null)
  if (info) set({ own: { ...known.own, [id]: info } })
  return info
}

/** Reads all of the app's own, for the pictures to pick from. */
export function useOwnThemes(): ThemeInfo[] {
  const { own: all } = useThemes()
  useEffect(() => void BUILTIN_THEMES.forEach((id) => void own(id)), [])
  return BUILTIN_THEMES.flatMap((id) => all[id] ?? [])
}

export const offerTheme = (offer: ThemeOffer | null) => set({ offer })

export const isThemeFile = (name: string) => name.toLowerCase().endsWith('.ninotheme')

/** Loads a look's pictures first, so a new theme never shows without them. Not for long, though. */
const ready = (look: Look) =>
  Promise.race([
    Promise.all(
      [look.border, look.pattern, look.scene, look.send].flatMap((p) => {
        if (!p) return []
        const img = new Image()
        img.src = p.image
        return img.decode().catch(() => {})
      }),
    ),
    new Promise((r) => setTimeout(r, 700)),
  ])

/** Keeps the window in the theme of the settings, or in the one being made. */
export function useWearing(appearance: Settings['appearance'] | undefined) {
  const { draft, mine } = useThemes()
  useEffect(start, [])
  const theme = appearance?.theme
  const mode = appearance?.themeMode
  useEffect(() => {
    if (!theme) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    let over = false
    const apply = async () => {
      const dark = mode === 'light' || mode === 'dark' ? mode === 'dark' : media.matches
      const info = draft ?? (isPlainTheme(theme) ? null : ((theme.startsWith('my:') ? (mine.find((t) => t.id === theme) ?? (await own(theme))) : await own(theme)) ?? (await own(DEFAULT_THEME))))
      const look = info && lookOf(info, dark)
      if (look && document.documentElement.dataset.ready !== undefined) await ready(look)
      if (over) return
      if (look) {
        const d = dress(info.id, look)
        changeTheme(d.base, d)
      } else changeTheme(theme === 'dark' || theme === 'light' || theme === 'oled' || theme === 'contrast' ? theme : dark ? 'dark' : 'light', null)
    }
    const again = () => void apply()
    again()
    media.addEventListener('change', again)
    return () => ((over = true), media.removeEventListener('change', again))
  }, [theme, mode, draft, mine])
}

// ---------- asking Nino ----------

const TALK = 'nino:talk'
/** Opens the main chat with words begun in the message box. */
export const talkToNino = (text: string) => void window.dispatchEvent(new CustomEvent(TALK, { detail: text }))
export function useTalkToNino(open: (text: string) => void) {
  useEffect(() => {
    const on = (e: Event) => open((e as CustomEvent<string>).detail)
    window.addEventListener(TALK, on)
    return () => window.removeEventListener(TALK, on)
  })
}
