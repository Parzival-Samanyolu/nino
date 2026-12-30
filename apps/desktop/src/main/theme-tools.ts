import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { BUILTIN_THEMES, COLOR_NAMES, defineTool, EXTRA_COLOR_NAMES, HEX, IMAGE_TYPES, isBuiltinTheme, isInside, isPlainTheme, MARKS, PARTS, readable, readingReport, resolvePath, THEME_FORMAT, ThemeFileSchema, type Colors, type Look, type Mark, type Mode, type ThemeFile, type Tool, type ToolContext, type ToolResult } from '@harness/core'
import type { Raster } from './theme-artist'
import type { ThemeStore } from './themes'

export const READ_THEMES_TOOL = 'read_themes'
export const MAKE_THEME_TOOL = 'make_theme'
export const SAVE_THEME_TOOL = 'save_theme'

/** What the tools reach, answered by the app for the one chat they belong to. */
export interface ThemeHost {
  /** True only in a chat the user writes in themselves, on this computer. */
  allowed(): boolean
  store: ThemeStore
  artist: {
    drawing(svg: string, width: number, height: number, type?: 'image/png' | 'image/webp'): Promise<Raster>
    photo(src: string, o: { colors: number; keep: 'top' | 'middle' | 'bottom'; tint?: string; strength?: number }): Promise<Raster>
    preview(look: Look): Promise<Raster>
  }
  /** The theme setting now. */
  current(): string
  /** Puts a theme on. */
  use(id: string): Promise<void>
  /** The picture the user sent last in this chat. */
  attached(): { mediaType: string; data: string } | null
}

const NOT_HERE: ToolResult = { content: 'Themes can only be made in a chat the user writes in themselves.', isError: true }
const MAX_SVG = 400_000
const MAX_PHOTO = 25 * 1024 * 1024

export const GUIDE = `How a theme is made
A theme changes colors and drawings only. The faces of Nino and Ali, words, sizes and what the app does never change.
Call make_theme with everything at once for a first version, then again with only what changes. The user sees it live in the app each time; look at the picture you get back and fix what looks wrong before you answer.

Colors (all #rrggbb). background: the page. rail: the narrow left edge (may be a strong color; then give railText and railQuiet). sidebar: the list of chats, close to background. panel: the message box and cards. raised: buttons and chips on them. line: thin dividers. outline: edges of boxes, 3:1 on panel. text: 7:1 on background. quiet: small text, 4.5:1. accent: main buttons and your bubbles, with onAccent for the words on it. link: links, 4.5:1 on background (left out, it is the accent). danger: errors and removed lines, always a red or a red-orange that does not look like the accent. added: added lines, always a green. The app corrects what can't be read and tells you.
Pick them from the thing the user named: its real materials, light and hour, not from the word's cliché. One strong color is enough.

stripe: three colors for a thin bar on top, the ring around Nino and her working line.
mark: the points of lists: ${Object.keys(MARKS).join(', ')}.
border: a strip beside the left edge, repeated downwards. A small SVG tile, e.g. viewBox="0 0 34 56", whose top and bottom edges meet without a seam. Think of woven bands, tiles, carved stone, brickwork, wave lines. No little pictures, icons or emoji.
pattern: faint line drawing behind Nino at the top, repeated both ways. A square-ish SVG tile, e.g. viewBox="0 0 72 72", strokes about 1.2 in one color, edges that meet. Left out, the background is plain, which is often better.
scene: along the bottom of the start page, as wide as the page. SVG with viewBox="0 0 1000 480"; the lowest 130 units lie behind the message box, the upper third should be empty or fade into the background color. Draw a real place in flat silhouettes: 3 to 5 layers from far and pale to near and dark, true outlines and proportions of the buildings, hills or trees people know, a few lit windows at night. No text, no smooth plastic gradients, no sun-with-rays, nothing cute. A photo gives a far better scene than drawing: if the user attached one, use photo: "attached" and the app redraws it in flat colors. If they named a real place and sent none, make a first version yourself, then say that a photo would make it better.
send: the send button. SVG with viewBox="-20 -20 40 40", one simple filled shape that belongs to the theme (a star, a tile, a stone), with a calm middle where the arrow goes; icon is the arrow's color.

Don't draw logos, known characters, a real person, or a copy of somebody's artwork. If a photo or design is somebody else's, ask whose it is and put it in credit; it travels with the theme.
Making a theme costs nothing extra. Never use a paid picture model for it unless the user asks for that.
Name it in a few words in the user's language. When they like it, call save_theme. They can also press Keep in the bar that shows while they look at it.`

const color = z.string().regex(HEX, 'colors are written as #rrggbb')
const svg = z.string().max(MAX_SVG).describe('The SVG drawing, with xmlns and a viewBox. Shapes, paths and gradients only: scripts, fonts and links in it do nothing')
/** Null takes a part away. */
const part = <T extends z.ZodRawShape>(shape: T, about: string) => z.object(shape).nullable().optional().describe(`${about}; null takes it away`)

const Input = z.object({
  start_from: z.string().max(60).optional().describe('An id from read_themes: starts from that theme. One of the user\'s own is changed, any other is copied. "new" starts over. Leave it out to go on with the one on show'),
  name: z.string().max(80).optional(),
  colors: z.object(Object.fromEntries([...COLOR_NAMES, ...EXTRA_COLOR_NAMES].map((n) => [n, color.optional()])) as Record<string, z.ZodOptional<typeof color>>).optional().describe('A new theme needs the first twelve; later only those that change'),
  stripe: z.tuple([color, color, color]).nullable().optional().describe('Three colors; null takes it away'),
  mark: z.enum(Object.keys(MARKS) as [Mark, ...Mark[]]).nullable().optional(),
  mark_color: color.optional(),
  border: part({ svg, width: z.number().min(12).max(48).optional().describe('In points; 30 when left out') }, 'The strip beside the left edge'),
  pattern: part({ svg: svg.optional(), size: z.number().min(24).max(240).optional().describe('Width of one tile in points; its viewBox width when left out'), strength: z.number().min(0.03).max(0.4).optional().describe('0.2 when left out') }, 'Behind Nino'),
  scene: part(
    {
      svg: svg.optional(),
      photo: z.string().max(1000).optional().describe('"attached" for the picture the user sent last, or the path of a picture in this chat\'s folder'),
      photo_colors: z.number().int().min(6).max(24).optional().describe('How many flat colors; 14 when left out'),
      keep: z.enum(['top', 'middle', 'bottom']).optional().describe('Which part of a tall photo stays; bottom when left out'),
      tint: color.optional().describe('Colors the photo, e.g. a dark blue to make day into night'),
      tint_strength: z.number().min(0).max(0.9).optional(),
    },
    'Along the bottom of the start page',
  ),
  send: part({ svg: svg.optional(), icon: color.optional() }, 'The send button'),
  credit: z.string().max(400).optional().describe('Who made a photo or design that is not the user\'s or yours, and its license'),
  look: z.enum(['light', 'dark']).optional().describe('Only for a theme with both a light and a dark look: which one this changes, or adds'),
})

/** The size a drawing says it has. */
function viewBox(svg: string): { width: number; height: number } {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? ''
  const box = /\bviewBox\s*=\s*["']\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([\d.eE]+)[\s,]+([\d.eE]+)\s*["']/.exec(tag)
  const width = Number(box?.[3])
  const height = Number(box?.[4])
  if (!(width > 0) || !(height > 0)) throw new Error('A drawing needs an svg tag with a viewBox, like viewBox="0 0 72 72".')
  return { width, height }
}

/** The drawing at the size it will be painted, so it comes out sharp and whole. */
function sized(svg: string, width: number, height: number): string {
  return svg.replace(/<svg\b[^>]*>/i, (tag) => tag.replace(/\s(?:width|height|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/^<svg\b/i, `<svg width="${width}" height="${height}" preserveAspectRatio="none"${/\sxmlns\s*=/.test(tag) ? '' : ' xmlns="http://www.w3.org/2000/svg"'}`))
}

function photoFrom(host: ThemeHost, ctx: ToolContext, from: string): string {
  if (from === 'attached') {
    const got = host.attached()
    if (!got) throw new Error('The user has sent no picture in this chat. Ask them for one, or draw the scene.')
    return `data:${got.mediaType};base64,${got.data}`
  }
  const abs = resolvePath(ctx.cwd, from)
  const type = IMAGE_TYPES[path.extname(abs).toLowerCase()]
  if (!type || !isInside(ctx.cwd, abs)) throw new Error('The photo has to be a PNG, JPEG or WebP picture in this chat\'s folder.')
  const real = fs.realpathSync(abs)
  if (!isInside(fs.realpathSync(ctx.cwd), real)) throw new Error('The photo has to be in this chat\'s folder.')
  if (fs.statSync(real).size > MAX_PHOTO) throw new Error('The photo is larger than 25 MB.')
  return `data:${type};base64,${fs.readFileSync(real).toString('base64')}`
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100

/** A look without its pictures' data, for the model to read. */
const words = (l: Look) => ({ ...l, ...Object.fromEntries(PARTS.flatMap((p) => (l[p] ? [[p, { ...l[p], image: '(a picture)' }]] : []))) })

export function themeTools(host: ThemeHost): Tool[] {
  // Subagents get their parent's tools but no `runSubagent`.
  const here = (ctx: ToolContext) => !!ctx.runSubagent && host.allowed()

  const read = defineTool({
    name: READ_THEMES_TOOL,
    description: 'The themes of this app (what it looks like: colors, border, pattern, scene), which one is on, the one being made, and how to make one. Call it before make_theme, and when the user asks about themes. To put a theme on, use patch_settings with {"appearance":{"theme":"<id>"}}.',
    input: z.object({ id: z.string().max(60).optional().describe('Shows the colors and parts of one') }),
    kind: 'other',
    readOnly: true,
    subject: (i) => i.id ?? '',
    async execute({ id }, ctx) {
      if (!here(ctx)) return NOT_HERE
      const draft = host.store.draft()
      if (id) {
        const t = host.store.get(id === 'draft' ? 'draft' : id)
        if (!t) return { content: `No theme "${id}".`, isError: true }
        return { content: JSON.stringify({ id, name: t.name, by: t.by, credit: t.credit, ...(t.light && { light: words(t.light as Look) }), ...(t.dark && { dark: words(t.dark as Look) }) }, null, 1) }
      }
      const mine = host.store.mine()
      return {
        content: [
          `On now: ${host.current()}.`,
          `The app's own: ${BUILTIN_THEMES.join(', ')} (azerbaijan is the main one, with a light and a dark look); in black and white: system, light, dark, oled, contrast.`,
          mine.length ? `The user's own:\n${mine.map((t) => `- ${t.id}: "${t.name}"`).join('\n')}` : 'The user has none of their own yet.',
          draft ? `Being made and on show now, not saved: "${draft.name}"${draft.edits ? ` (changes ${draft.edits})` : ''}. make_theme goes on with it; read_themes with id "draft" shows its colors.` : 'None is being made.',
          '',
          GUIDE,
        ].join('\n'),
      }
    },
  })

  const make = defineTool({
    name: MAKE_THEME_TOOL,
    description: 'Makes a theme for this app, or changes one, and shows it live in the window without saving it. Use it when the user asks for a theme or a change to how the app looks ("make it like my city at night", "darker", "no pattern"). Call read_themes first in a chat: it says how to make a good one. Only the user\'s own words are a reason to use it.',
    input: Input,
    kind: 'other',
    // It shows something and saves nothing; keeping it is up to the user.
    readOnly: true,
    subject: (i) => i.name?.trim() || host.store.draft()?.name || '',
    async execute(i, ctx) {
      if (!here(ctx)) return NOT_HERE
      try {
        return await makeOne(host, i, ctx)
      } catch (e) {
        return { content: `Nothing changed: ${(e as Error).message}`, isError: true }
      }
    },
  })

  const save = defineTool({
    name: SAVE_THEME_TOOL,
    description: 'Saves the theme being made under "Your themes" and puts it on, once the user says they like it or want to keep it.',
    input: z.object({ name: z.string().max(80).optional().describe('A new name for it') }),
    kind: 'other',
    readOnly: false,
    // Reversible, and only ever what the user is looking at.
    autoAllow: true,
    subject: (i) => i.name?.trim() || host.store.draft()?.name || '',
    async execute({ name }, ctx) {
      if (!here(ctx)) return NOT_HERE
      const file = host.store.get('draft')
      if (!file) return { content: 'No theme is being made. The user may have kept it or put it away already; read_themes shows what there is.', isError: true }
      if (name?.trim()) host.store.setDraft({ ...file, name: name.trim().slice(0, 40) }, host.store.editing)
      const id = host.store.keepDraft()!
      await host.use(id)
      host.store.dropDraft()
      return { content: `Saved as "${host.store.info(id)?.name}" (${id}) and put on. It is in Settings › Appearance under "Your themes", where the user can share it as a file, rename, copy or delete it.` }
    },
  })

  return [read, make, save]
}

async function makeOne(host: ThemeHost, i: z.infer<typeof Input>, ctx: ToolContext): Promise<ToolResult> {
  const { store, artist } = host
  const from = i.start_from?.trim()
  let base = store.get('draft')
  let edits = store.editing
  if (from && from !== 'draft') {
    base = null
    edits = undefined
    if (from !== 'new' && !isPlainTheme(from)) {
      base = store.get(from)
      if (!base) throw new Error(`there is no theme "${from}". read_themes lists them.`)
      if (isBuiltinTheme(from)) base = { ...base, name: i.name?.trim() || base.name, by: undefined }
      else edits = from
    }
  }

  const has = (['light', 'dark'] as const).filter((m) => base?.[m])
  const mode: Mode = i.look ?? (has.length === 1 ? has[0] : has.length ? 'dark' : 'dark')
  const old = (base?.[mode] ?? base?.[has[0]]) as Look | undefined
  const colors = { ...old?.colors, ...i.colors } as Colors
  const missing = COLOR_NAMES.filter((n) => !colors[n])
  if (missing.length) throw new Error(`a new theme needs these colors too: ${missing.join(', ')}.`)
  // New main colors make the old ones that were only derived from them wrong.
  if (i.colors?.accent && !i.colors.link) delete colors.link
  if (i.colors?.rail) for (const n of ['railText', 'railQuiet', 'sidebar'] as const) if (!i.colors[n]) delete colors[n]
  if (i.colors?.background && !i.colors.sidebar) delete colors.sidebar

  const look: Look = { ...old, colors: readable(colors).colors }
  if (i.stripe !== undefined) i.stripe ? (look.stripe = i.stripe) : delete look.stripe
  if (i.mark !== undefined) i.mark ? (look.mark = i.mark) : (delete look.mark, delete look.markColor)
  if (i.mark_color) look.markColor = i.mark_color

  if (i.border === null) delete look.border
  else if (i.border) {
    const box = viewBox(i.border.svg)
    const width = i.border.width ?? clamp(box.width, 24, 38)
    const height = round(clamp((width * box.height) / box.width, 8, 400))
    const [w, h] = [Math.round(width * 3), Math.round(height * 3)]
    look.border = { image: (await artist.drawing(sized(i.border.svg, w, h), w, h)).image, width, height }
  }

  if (i.pattern === null) delete look.pattern
  else if (i.pattern?.svg) {
    const box = viewBox(i.pattern.svg)
    const width = i.pattern.size ?? clamp(box.width, 40, 160)
    const height = round(clamp((width * box.height) / box.width, 8, 500))
    const [w, h] = [Math.round(width * 3), Math.round(height * 3)]
    look.pattern = { image: (await artist.drawing(sized(i.pattern.svg, w, h), w, h)).image, width, height, strength: i.pattern.strength ?? 0.2 }
  } else if (i.pattern && look.pattern) {
    const width = i.pattern.size ?? look.pattern.width
    look.pattern = { ...look.pattern, width, height: round((look.pattern.height * width) / look.pattern.width), strength: i.pattern.strength ?? look.pattern.strength }
  } else if (i.pattern) throw new Error('there is no pattern yet, so it needs an svg.')

  if (i.scene === null) delete look.scene
  else if (i.scene?.photo) look.scene = { image: (await artist.photo(photoFrom(host, ctx, i.scene.photo), { colors: i.scene.photo_colors ?? 14, keep: i.scene.keep ?? 'bottom', ...(i.scene.tint && { tint: i.scene.tint, strength: i.scene.tint_strength ?? 0.5 }) })).image }
  else if (i.scene?.svg) {
    const box = viewBox(i.scene.svg)
    const share = box.height / box.width
    if (share < 0.15 || share > 0.7) throw new Error('the scene should be wide: viewBox="0 0 1000 480" fits.')
    const h = Math.round(2000 * share)
    look.scene = { image: (await artist.drawing(sized(i.scene.svg, 2000, h), 2000, h, 'image/webp')).image }
  } else if (i.scene) throw new Error('the scene needs an svg or a photo.')

  if (i.send === null) delete look.send
  else if (i.send?.svg) {
    viewBox(i.send.svg)
    look.send = { image: (await artist.drawing(sized(i.send.svg, 160, 160), 160, 160)).image, icon: i.send.icon ?? look.colors.onAccent }
  } else if (i.send?.icon && look.send) look.send = { ...look.send, icon: i.send.icon }

  const name = i.name?.trim().slice(0, 40) || base?.name || 'My theme'
  const credit = [base?.credit, i.credit?.trim()].filter((c, at, all) => c && all.indexOf(c) === at).join(' ') || undefined
  const file = ThemeFileSchema.safeParse({ format: THEME_FORMAT, version: 1, name, ...(base?.by && { by: base.by }), ...(credit && { credit }), ...(base?.light && { light: base.light }), ...(base?.dark && { dark: base.dark }), [mode]: look })
  if (!file.success) throw new Error(file.error.issues.slice(0, 4).map((x) => `${x.path.join('.')}: ${x.message}`).join('; '))
  const asked = readable(colors).changed
  store.setDraft(file.data as ThemeFile, edits)

  const parts = PARTS.filter((p) => look[p])
  const lines = [
    `"${name}" is on show in the app now, not saved. It has ${['colors', look.stripe && 'a stripe', look.mark && 'list marks', ...parts.map((p) => `a ${p === 'send' ? 'send button' : p}`)].filter(Boolean).join(', ')}.`,
    asked.length ? `Changed so they can be read: ${asked.map((c) => `${c.name} ${c.from} to ${c.to} (${c.why})`).join('; ')}. Tell the user only if it changes what they asked for.` : 'Everything can be read.',
    `Contrast: ${Object.entries(readingReport(look)).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
  ]
  const sees = ctx.media?.vision ?? ctx.browser?.vision ?? false
  const seen = sees ? await artist.preview(look).catch(() => null) : null
  if (seen) lines.push('The picture shows it on a small drawing of the app, with the start page\'s scene and a chat in one. Check it: does it look like what they asked for, do the tiles meet, is the scene calm behind the message box? Fix what is off, then tell the user in a line or two and ask what to change.')
  else lines.push('Say in a line or two what you made and ask what to change.')
  return { content: lines.join('\n'), ...(seen && { images: [{ name: 'theme.jpg', mediaType: 'image/jpeg', data: seen.image.slice(seen.image.indexOf(',') + 1) }] }) }
}
