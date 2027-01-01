import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_THEME, dress, isBuiltinTheme, isPlainTheme, lookOf, MAX_THEME_BYTES, MY_THEME, PARTS, pictureOf, readTheme, THEME_EXT, ThemeError, tidyTheme, writeTheme, type Dress, type Mode, type Part, type Picture, type ThemeFile, type ThemeInfo } from '@harness/core'
import { themePicture, type ThemeDraft, type ThemeOffer, type ThemesNow } from '../shared/themes'

export const DRAFT = 'draft'
const MAX_MINE = 200
/** Offers wait for an answer in the window; more than a few means nobody is looking. */
const MAX_OFFERS = 5

/**
 * The color themes: the app's own, a file each in its resources, and yours, a file each in the data
 * folder. Both are the same format and are read the same way. Only names and colors stay in memory;
 * a picture is read from its file when the window asks for it.
 */
export class ThemeStore {
  private readonly known = new Map<string, { info: ThemeInfo; at: number }>()
  /** Themes that could not be read, so a broken file is not tried over and over. */
  private readonly broken = new Map<string, number>()
  /** The last theme whose pictures were asked for: they are asked for one after another. */
  private open: { key: string; file: ThemeFile } | null = null
  private made: { file: ThemeFile; edits?: string; fixed: number; v: number } | null = null
  private readonly offers = new Map<string, ThemeFile>()
  private n = 0

  constructor(
    private readonly own: string,
    private readonly dir: string,
    private readonly changed: () => void = () => {},
    private readonly warn: (text: string) => void = () => {},
  ) {
    // A theme in the making outlives a restart, so nothing somebody worked on is lost.
    try {
      const text = fs.readFileSync(this.draftFile, 'utf8')
      const { theme } = readTheme(text)
      const { edits } = JSON.parse(text) as { edits?: unknown }
      this.made = { file: theme, fixed: 0, v: ++this.n, ...(typeof edits === 'string' && MY_THEME.test(edits) && this.stat(edits) && { edits }) }
    } catch {
      /* none */
    }
  }

  private get draftFile() {
    return path.join(this.dir, `.${DRAFT}${THEME_EXT}`)
  }

  private fileOf(id: string): string | null {
    if (isBuiltinTheme(id)) return path.join(this.own, `${id}${THEME_EXT}`)
    return MY_THEME.test(id) ? path.join(this.dir, `${id.slice(3)}${THEME_EXT}`) : null
  }

  /** A number that changes with the file. Its size counts too: two writes can fall in one tick of the clock (Windows). */
  private stat(id: string): number | null {
    const file = this.fileOf(id)
    try {
      if (!file) return null
      const { mtimeMs, size } = fs.statSync(file)
      return Math.round(mtimeMs) * 1000 + (size % 1000)
    } catch {
      return null
    }
  }

  private read(id: string): ThemeFile {
    const file = this.fileOf(id)!
    if (fs.statSync(file).size > MAX_THEME_BYTES) throw new ThemeError('too-large', 'The file is too large for a theme.')
    return readTheme(fs.readFileSync(file, 'utf8')).theme
  }

  /** The theme without its pictures' data: addresses the window can load them from instead. */
  private light(id: string, t: ThemeFile, v: number): ThemeInfo {
    const info: ThemeInfo = { id, name: isBuiltinTheme(id) ? '' : t.name, ...(t.by && { by: t.by }), ...(t.credit && { credit: t.credit }) }
    for (const mode of ['light', 'dark'] as const) {
      const look = t[mode]
      if (!look) continue
      const copy = { ...look }
      for (const part of PARTS) if (copy[part]) (copy as Record<Part, unknown>)[part] = { ...copy[part], image: themePicture(id, mode, part, v) }
      info[mode] = copy
    }
    return info
  }

  /** A theme by id, or null when it is gone or broken. */
  info(id: string): ThemeInfo | null {
    const at = this.stat(id)
    if (at === null) return (this.known.delete(id), null)
    const had = this.known.get(id)
    if (had?.at === at) return had.info
    if (this.broken.get(id) === at) return null
    try {
      const info = this.light(id, this.read(id), at)
      this.known.set(id, { info, at })
      return info
    } catch (e) {
      this.broken.set(id, at)
      this.warn(`Theme ${isBuiltinTheme(id) ? id : 'of your own'} can't be read: ${(e as Error).message}`)
      return null
    }
  }

  /** The whole theme, pictures included. */
  get(id: string): ThemeFile | null {
    if (id === DRAFT) return this.made?.file ?? null
    const at = this.stat(id)
    if (at === null) return null
    const key = `${id}@${at}`
    if (this.open?.key === key) return this.open.file
    try {
      const file = this.read(id)
      this.open = { key, file }
      return file
    } catch {
      return null
    }
  }

  mine(): ThemeInfo[] {
    let names: string[] = []
    try {
      names = fs.readdirSync(this.dir)
    } catch {
      /* none yet */
    }
    const ids = names.filter((n) => n.endsWith(THEME_EXT)).map((n) => `my:${n.slice(0, -THEME_EXT.length)}`).filter((id) => MY_THEME.test(id))
    return ids.slice(0, MAX_MINE).flatMap((id) => this.info(id) ?? []).sort((a, b) => a.name.localeCompare(b.name))
  }

  draft(): ThemeDraft | null {
    const d = this.made
    return d && { ...this.light(DRAFT, d.file, d.v), name: d.file.name, fixed: d.fixed, ...(d.edits && { edits: d.edits }) }
  }

  now(): ThemesNow {
    return { draft: this.draft(), mine: this.mine() }
  }

  /**
   * What a window wears for a setting: null for black and white. A theme that is gone or broken is
   * the main theme instead, and if even that can't be read the app is black and white, never closed.
   */
  dress(id: string, dark: boolean): Dress | null {
    if (isPlainTheme(id)) return null
    const info = this.info(id) ?? this.info(DEFAULT_THEME)
    const look = info && lookOf(info, dark)
    return look ? dress(info.id, look) : null
  }

  /** One picture, for the window's `nino-media://theme/…` addresses. */
  picture(id: string, mode: string, part: string, small = false): Picture | null {
    if ((mode !== 'light' && mode !== 'dark') || !(PARTS as readonly string[]).includes(part)) return null
    // The app's own scenes come small too, for the cards to pick a theme from.
    if (small && part === 'scene' && isBuiltinTheme(id)) {
      try {
        return { type: 'image/webp', bytes: fs.readFileSync(path.join(this.own, 'small', `${id}-${mode}.webp`)) }
      } catch {
        /* The whole one will do. */
      }
    }
    const offer = this.offers.get(id)
    const image = (offer ?? this.get(id))?.[mode as Mode]?.[part as Part]?.image
    return image ? pictureOf(image) : null
  }

  private write(id: string, theme: ThemeFile) {
    fs.mkdirSync(this.dir, { recursive: true })
    const file = this.fileOf(id)!
    fs.writeFileSync(`${file}.tmp`, writeTheme(theme))
    fs.renameSync(`${file}.tmp`, file)
    this.known.delete(id)
    this.open = null
  }

  /** A free id made from the name, in letters every file system takes. */
  private idFor(name: string): string {
    const plain = name
      .replace(/[əƏ]/g, 'e')
      .replace(/[ıİ]/g, 'i')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
      .replace(/-+$/, '')
    const base = `my:${plain || 'theme'}`
    for (let i = 1; ; i++) {
      const id = i === 1 ? base : `${base}-${i}`
      if (this.stat(id) === null) return id
    }
  }

  private add(theme: ThemeFile): string {
    if (this.mine().length >= MAX_MINE) throw new Error('There are too many themes already.')
    const id = this.idFor(theme.name)
    this.write(id, theme)
    this.changed()
    return id
  }

  // ---------- making one ----------

  /** Shows a theme in the making. */
  setDraft(theme: ThemeFile, edits?: string): ThemeDraft {
    const { theme: file, changed } = tidyTheme(theme)
    this.made = { file, fixed: changed.length, v: ++this.n, ...(edits && this.stat(edits) !== null && { edits }) }
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(this.draftFile, JSON.stringify({ ...file, ...(this.made.edits && { edits }) }))
    this.changed()
    return this.draft()!
  }

  get editing(): string | undefined {
    return this.made?.edits
  }

  dropDraft() {
    if (!this.made) return
    this.made = null
    fs.rmSync(this.draftFile, { force: true })
    this.changed()
  }

  /** Keeps the theme in the making under "Your themes" and returns its id. It stays on show until `dropDraft`, once the kept one is on. */
  keepDraft(): string | null {
    const d = this.made
    if (!d) return null
    let id = d.edits
    if (id && this.stat(id) !== null) this.write(id, d.file)
    else id = this.add(d.file)
    return id
  }

  // ---------- yours ----------

  rename(id: string, name: string) {
    const theme = MY_THEME.test(id) && this.get(id)
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40)
    if (!theme || !clean) return
    this.write(id, { ...theme, name: clean })
    this.changed()
  }

  /** A copy of any theme, the app's own included, to change as you like. */
  copy(id: string, name: string): string | null {
    const theme = this.get(id)
    return theme && this.add({ ...theme, name: name.replace(/\s+/g, ' ').trim().slice(0, 40) || theme.name })
  }

  remove(id: string) {
    const file = MY_THEME.test(id) && this.fileOf(id)
    if (!file) return
    fs.rmSync(file, { force: true })
    this.known.delete(id)
    this.open = null
    if (this.made?.edits === id) delete this.made.edits
    this.changed()
  }

  /** The file to share, and a name for it. */
  export(id: string, name?: string): { name: string; text: string } | null {
    const theme = this.get(id)
    if (!theme) return null
    const title = name || theme.name
    // Windows and macOS between them refuse these.
    return { name: `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '') || 'theme'}${THEME_EXT}`, text: writeTheme({ ...theme, name: title }) }
  }

  // ---------- from somebody else ----------

  /** Reads a theme file and shows what it is; nothing is added until `accept`. */
  offer(text: string): ThemeOffer {
    const { theme } = readTheme(text)
    const ticket = `offer-${++this.n}`
    this.offers.set(ticket, theme)
    for (const old of [...this.offers.keys()].slice(0, -MAX_OFFERS)) this.offers.delete(old)
    return { ticket, theme: { ...this.light(ticket, theme, this.n), name: theme.name } }
  }

  accept(ticket: string): string | null {
    const theme = this.offers.get(ticket)
    if (!theme) return null
    this.offers.delete(ticket)
    return this.add(theme)
  }

  decline(ticket: string) {
    this.offers.delete(ticket)
  }
}
