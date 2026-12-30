import type { Dress, Look, Mode, Part, ThemeInfo } from '@harness/core/themes'

export type { Dress, Look, Mode, ThemeInfo }

/** The theme somebody is making with Nino, on show until it is kept or put away. */
export interface ThemeDraft extends ThemeInfo {
  /** The theme of yours it will replace; a new one otherwise. */
  edits?: string
  /** Colors that were changed so they can be read. */
  fixed: number
}

/** A theme file somebody opened, before it is added. */
export interface ThemeOffer {
  /** Names it for `themes.accept`. */
  ticket: string
  theme: ThemeInfo
}

/** What the window is told whenever a theme is made, changed, kept or put away. */
export interface ThemesNow {
  draft: ThemeDraft | null
  /** Your own themes, by name. */
  mine: ThemeInfo[]
}

/** A picture of a theme; `v` changes with it, so the page never shows an old one. */
export const themePicture = (id: string, mode: Mode, part: Part, v: number | string): string => `nino-media://theme/${encodeURIComponent(id)}/${mode}/${part}?v=${v}`
