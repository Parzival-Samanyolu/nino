import { apart, contrast, fromLch, legible, luminance, mix, toLch } from './color.js'

// What a theme looks like, and the CSS variables that make the app look that way. The window, the
// quick entry box and the menu bar panel all use this, so nothing here may need Node or zod.

export const COLOR_NAMES = ['background', 'rail', 'panel', 'raised', 'line', 'outline', 'text', 'quiet', 'accent', 'onAccent', 'danger', 'added'] as const
export const EXTRA_COLOR_NAMES = ['sidebar', 'link', 'railText', 'railQuiet'] as const
export type ColorName = (typeof COLOR_NAMES)[number]
export type Colors = Record<ColorName, string> & Partial<Record<(typeof EXTRA_COLOR_NAMES)[number], string>>

export const MARKS = { dot: '•', diamond: '◆', star: '✦', square: '▪', ring: '○' } as const
export type Mark = keyof typeof MARKS
export const PARTS = ['border', 'pattern', 'scene', 'send'] as const
export type Part = (typeof PARTS)[number]
export type Mode = 'light' | 'dark'

/** `image` is a data: URL in a theme file, and a nino-media: address in the window. */
export interface Look {
  colors: Colors
  /** Three colors for the bar along the top, the ring around Nino and the line that shows her at work. */
  stripe?: [string, string, string]
  /** The points of a list. */
  mark?: Mark
  markColor?: string
  /** A strip beside the rail, repeated downwards. Sizes are in points. */
  border?: { image: string; width: number; height: number }
  /** Behind Nino at the top of a chat, repeated both ways. */
  pattern?: { image: string; width: number; height: number; strength: number }
  /** Along the bottom of the start page. */
  scene?: { image: string }
  /** The send button; `icon` is the arrow's color. */
  send?: { image: string; icon: string }
}

/** A theme as the windows know it. */
export interface ThemeInfo {
  id: string
  /** Empty for the app's own themes, whose names are translated. */
  name: string
  by?: string
  credit?: string
  light?: Look
  dark?: Look
}

export const DEFAULT_THEME = 'azerbaijan'
/** The app's own color themes, in the order they are shown. Each is a file in resources/themes. */
export const BUILTIN_THEMES = ['azerbaijan', 'carpet', 'yanar-dag', 'old-city', 'sheki', 'goygol', 'paper', 'caspian', 'pomegranate'] as const
export type BuiltinTheme = (typeof BUILTIN_THEMES)[number]
/** Black and white: they are drawn by styles.css alone. */
export const PLAIN_THEMES = ['system', 'light', 'dark', 'oled', 'contrast'] as const
export type PlainTheme = (typeof PLAIN_THEMES)[number]
export const MY_THEME = /^my:[a-z0-9][a-z0-9-]{0,47}$/
export const isPlainTheme = (id: string): id is PlainTheme => (PLAIN_THEMES as readonly string[]).includes(id)
export const isBuiltinTheme = (id: string): id is BuiltinTheme => (BUILTIN_THEMES as readonly string[]).includes(id)

/** The look on screen: the asked or the computer's one of two, or the only one there is. */
export function lookOf(theme: ThemeInfo, dark: boolean): Look | null {
  return (dark ? (theme.dark ?? theme.light) : (theme.light ?? theme.dark)) ?? null
}

export const modeOf = (background: string): Mode => (luminance(background) > 0.18 ? 'light' : 'dark')

/** How much of its own color lies behind a changed line. */
const WASH = 0.17

/** What a look is painted with in one window. `base` is the black and white theme under it. */
export interface Dress {
  id: string
  base: Mode
  vars: Record<string, string>
  /** What it has besides colors, for CSS to key on. */
  parts: string
}

const url = (image: string) => `url("${image.replace(/["\\\n\r]/g, '')}")`

/** A rail that stands out from the page (Carpet's red) keeps to itself: the list of chats beside it stays calm. */
const sidebarOf = (c: Colors) => c.sidebar ?? (contrast(c.rail, c.background) > 2 ? mix(c.background, c.raised, 0.55) : c.rail)

export function dress(id: string, look: Look): Dress {
  const c = look.colors
  const link = c.link ?? c.accent
  const sidebar = sidebarOf(c)
  const railText = c.railText ?? c.text
  const railQuiet = c.railQuiet ?? c.quiet
  const vars: Record<string, string> = {
    '--bg': c.background,
    '--bg-side': sidebar,
    '--panel': c.panel,
    '--panel-2': c.raised,
    '--selected': mix(c.raised, c.accent, 0.1),
    '--border': c.line,
    '--control-border': c.outline,
    '--text': c.text,
    '--muted': c.quiet,
    '--accent': link,
    '--accent-strong': c.accent,
    '--accent-soft': mix(c.background, c.accent, 0.16),
    '--on-accent': c.onAccent,
    '--ok': c.text,
    '--warn': c.text,
    '--info': c.text,
    '--danger': c.danger,
    '--add': c.added,
    '--add-bg': mix(c.panel, c.added, WASH),
    '--del': c.danger,
    '--del-bg': mix(c.panel, c.danger, WASH),
    '--code-bg': sidebar,
    '--rail-bg': c.rail,
    '--rail-text': railText,
    '--rail-quiet': railQuiet,
    '--rail-hover': mix(c.rail, railText, 0.12),
    '--rail-line': mix(c.rail, railText, 0.16),
  }
  const parts: string[] = []
  if (look.stripe) {
    look.stripe.forEach((color, i) => (vars[`--stripe-${i + 1}`] = color))
    parts.push('stripe')
  }
  if (look.mark) {
    vars['--mark'] = `"${MARKS[look.mark]}  "`
    vars['--mark-color'] = look.markColor ?? link
    parts.push('mark')
  }
  if (look.border) {
    vars['--strip'] = url(look.border.image)
    vars['--strip-w'] = `${look.border.width}px`
    vars['--strip-h'] = `${look.border.height}px`
    parts.push('border')
  }
  if (look.pattern) {
    vars['--pattern'] = url(look.pattern.image)
    vars['--pattern-size'] = `${look.pattern.width}px ${look.pattern.height}px`
    vars['--pattern-strength'] = String(look.pattern.strength)
    parts.push('pattern')
  }
  if (look.scene) {
    vars['--scene'] = url(look.scene.image)
    parts.push('scene')
  }
  if (look.send) {
    vars['--send'] = url(look.send.image)
    vars['--send-icon'] = look.send.icon
    parts.push('send')
  }
  return { id, base: modeOf(c.background), vars, parts: parts.join(' ') }
}

/** Every variable `dress` can set, so a theme without one of them clears what the last theme left. */
export const DRESS_VARS = [
  ...['bg', 'bg-side', 'panel', 'panel-2', 'selected', 'border', 'control-border', 'text', 'muted', 'accent', 'accent-strong', 'accent-soft', 'on-accent', 'ok', 'warn', 'info', 'danger', 'add', 'add-bg', 'del', 'del-bg', 'code-bg'],
  ...['rail-bg', 'rail-text', 'rail-quiet', 'rail-hover', 'rail-line', 'stripe-1', 'stripe-2', 'stripe-3', 'mark', 'mark-color'],
  ...['strip', 'strip-w', 'strip-h', 'pattern', 'pattern-size', 'pattern-strength', 'scene', 'send', 'send-icon'],
].map((v) => `--${v}`)

export interface Reading {
  mode: Mode
  colors: Colors
  /** The colors that had to change, with what they were. */
  changed: { name: string; from: string; to: string; why: string }[]
}

/**
 * A theme's colors, changed as little as it takes so everything can be read: words, buttons, errors
 * and code changes. What is already readable stays exactly as it was asked for.
 */
export function readable(asked: Colors): Reading {
  const c = { ...asked }
  const changed: Reading['changed'] = []
  const set = (name: keyof Colors, to: string, why: string) => {
    if (c[name]?.toLowerCase() === to.toLowerCase()) return
    if (c[name]) changed.push({ name, from: c[name]!, to, why })
    c[name] = to
  }
  const mode = modeOf(c.background)
  // The page and what lies on it are light or dark enough for words, and belong together.
  const ink = mode === 'light' ? '#000000' : '#ffffff'
  set('background', legible(c.background, [ink], 11), 'too close to the middle for words')
  for (const name of ['panel', 'raised', 'sidebar'] as const) {
    const at = c[name]
    if (!at) continue
    const near = contrast(at, c.background) > 1.9 ? mix(c.background, at, 0.35) : at
    set(name, legible(near, [ink], 9), 'too far from the background for words')
  }
  if (contrast(sidebarOf(c), ink) < 9) c.sidebar = mix(c.background, c.raised, 0.55)
  const pages = [c.background, c.panel, c.raised, sidebarOf(c)]
  set('text', legible(c.text, pages, 7), 'text on the page')
  set('quiet', legible(c.quiet, pages, 4.5), 'small text on the page')
  set('outline', legible(c.outline, [c.background, c.panel], 3), 'edges of buttons and boxes')
  if (contrast(c.line, c.background) > contrast(c.outline, c.background)) set('line', mix(c.background, c.outline, 0.5), 'thin lines')

  // Words on the accent: the asked color if it reads, else the better of nearly black and nearly white.
  if (contrast(c.onAccent, c.accent) < 4.5) {
    const best = contrast('#ffffff', c.accent) >= contrast('#101010', c.accent) ? '#ffffff' : '#101010'
    set('onAccent', best, 'words on buttons')
    set('accent', legible(c.accent, [best], 4.5), 'words on buttons')
  }
  if (contrast(c.accent, c.background) < 1.6) set('accent', legible(c.accent, [c.background], 1.6), 'buttons on the page')
  if (contrast(c.accent, c.onAccent) < 4.5) set('onAccent', legible(c.onAccent, [c.accent], 4.5), 'words on buttons')
  const soft = mix(c.background, c.accent, 0.16)
  const link = legible(c.link ?? c.accent, [c.background, c.panel, soft], 4.5)
  if (link !== (c.link ?? c.accent)) c.link ? set('link', link, 'links') : (c.link = link)

  // Errors look like errors and additions like additions, whatever the theme's own color is.
  const red = mode === 'light' ? '#b3261e' : '#ff8f86'
  const green = mode === 'light' ? '#157a3a' : '#6fd08c'
  const hue = (hex: string) => (toLch(hex).h + 360) % 360
  const warm = (hex: string) => toLch(hex).c > 0.06 && (hue(hex) < 75 || hue(hex) > 345)
  const fresh = (hex: string) => toLch(hex).c > 0.04 && hue(hex) > 105 && hue(hex) < 200
  if (!warm(c.danger)) set('danger', red, 'errors')
  if (!fresh(c.added)) set('added', green, 'added lines')
  // The wash behind a changed line is made of its own color, so it moves along.
  const clear = (hex: string) => {
    for (let i = 0; i < 4; i++) hex = legible(hex, [c.background, c.panel, mix(c.panel, hex, WASH)], 4.5)
    return hex
  }
  set('added', clear(c.added), 'added lines')
  set('danger', clear(c.danger), 'errors')
  // An accent of nearly the same red: errors move along the reds and oranges, away from it.
  const own = [c.accent, c.link ?? c.accent]
  const away = (hex: string) => Math.min(...own.map((o) => apart(hex, o)))
  if (away(c.danger) < 0.075) {
    const { c: chroma } = toLch(c.danger)
    const others = [22, 52, 34, 8].flatMap((h) => (mode === 'light' ? [0.48, 0.38] : [0.83, 0.72]).map((l) => clear(fromLch({ l, c: Math.max(chroma, 0.12), h }))))
    set('danger', others.find((o) => away(o) >= 0.09) ?? others.sort((x, y) => away(y) - away(x))[0], 'errors beside the theme color')
  }

  // The rail may be any color; its words follow it.
  const railText = legible(c.railText ?? c.text, [c.rail], 7)
  const railQuiet = legible(c.railQuiet ?? c.quiet, [c.rail], 4.5)
  if (railText !== (c.railText ?? c.text)) c.railText ? set('railText', railText, 'words on the left edge') : (c.railText = railText)
  if (railQuiet !== (c.railQuiet ?? c.quiet)) c.railQuiet ? set('railQuiet', railQuiet, 'words on the left edge') : (c.railQuiet = railQuiet)
  return { mode, colors: c, changed }
}
