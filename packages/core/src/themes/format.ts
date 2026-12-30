import { z } from 'zod'
import { pictureSize } from '../media/size.js'
import { contrast, HEX } from './color.js'
import { MARKS, PARTS, readable, type Look, type Mark, type Mode, type Part, type Reading } from './look.js'

// A theme file: colors, pictures and a few simple choices, as JSON. There is no field for code, for
// a web address or for a path, and a picture is only taken as the bytes of a PNG, JPEG or WebP, so a
// theme from somebody else can change how the app looks and nothing more.

export const THEME_EXT = '.ninotheme'
export const THEME_FORMAT = 'nino-theme'
export const MAX_THEME_BYTES = 12 * 1024 * 1024
const MAX_PICTURE_BYTES = 3 * 1024 * 1024
/** The longest side of a picture, per part, in pixels. */
export const MAX_SIDE: Record<Part, number> = { border: 1200, pattern: 1600, scene: 4096, send: 512 }

const hex = z.string().regex(HEX, 'colors are written as #rrggbb').transform((s) => s.toLowerCase())
const line = (max: number) => z.string().transform((s) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max))

const TYPES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP',
}

export interface Picture {
  type: string
  bytes: Uint8Array
}

/** The bytes of a picture in a theme, or null when it isn't one: anything else in there stays out. */
export function pictureOf(image: string): Picture | null {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(image)
  if (!m) return null
  const bytes = new Uint8Array(Buffer.from(m[2], 'base64'))
  return bytes.length && TYPES[m[1]](bytes) ? { type: m[1], bytes } : null
}

const picture = (part: Part) =>
  z
    .string()
    .max(Math.ceil((MAX_PICTURE_BYTES * 4) / 3) + 64, 'a picture is larger than 3 MB')
    .refine((s) => {
      const p = pictureOf(s)
      const size = p && pictureSize(p.bytes)
      return !!size && size.width <= MAX_SIDE[part] && size.height <= MAX_SIDE[part]
    }, `the ${part} is not a PNG, JPEG or WebP picture of a size the app can use`)

const ColorsSchema = z.object({
  background: hex,
  rail: hex,
  panel: hex,
  raised: hex,
  line: hex,
  outline: hex,
  text: hex,
  quiet: hex,
  accent: hex,
  onAccent: hex,
  danger: hex,
  added: hex,
  sidebar: hex.optional(),
  link: hex.optional(),
  railText: hex.optional(),
  railQuiet: hex.optional(),
})

export const LookSchema = z.object({
  colors: ColorsSchema,
  stripe: z.tuple([hex, hex, hex]).optional(),
  mark: z.enum(Object.keys(MARKS) as [Mark, ...Mark[]]).optional(),
  markColor: hex.optional(),
  border: z.object({ image: picture('border'), width: z.number().min(8).max(60), height: z.number().min(8).max(400) }).optional(),
  pattern: z.object({ image: picture('pattern'), width: z.number().min(8).max(500), height: z.number().min(8).max(500), strength: z.number().min(0.03).max(0.4) }).optional(),
  scene: z.object({ image: picture('scene') }).optional(),
  send: z.object({ image: picture('send'), icon: hex }).optional(),
})

export const ThemeFileSchema = z
  .object({
    format: z.literal(THEME_FORMAT),
    version: z.literal(1),
    name: line(40).pipe(z.string().min(1, 'the theme has no name')),
    by: line(60).optional(),
    credit: line(400).optional(),
    light: LookSchema.optional(),
    dark: LookSchema.optional(),
  })
  .refine((t) => t.light || t.dark, 'the theme has no colors')

export type ThemeFile = z.infer<typeof ThemeFileSchema>

export class ThemeError extends Error {
  /** `newer`: made by a later version of the app. */
  constructor(readonly reason: 'not-a-theme' | 'newer' | 'too-large' | 'broken', message: string) {
    super(message)
    this.name = 'ThemeError'
  }
}

/**
 * Reads a theme file. Every field that isn't part of a theme is dropped, and colors nobody could read
 * are put right, so what comes out can always be used.
 */
export function readTheme(text: string): { theme: ThemeFile; changed: Reading['changed'] } {
  if (text.length > MAX_THEME_BYTES) throw new ThemeError('too-large', 'The file is too large for a theme.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ThemeError('not-a-theme', 'The file is not a Nino theme.')
  }
  const head = raw as { format?: unknown; version?: unknown } | null
  if (!head || typeof head !== 'object' || head.format !== THEME_FORMAT) throw new ThemeError('not-a-theme', 'The file is not a Nino theme.')
  if (typeof head.version === 'number' && head.version > 1) throw new ThemeError('newer', 'The theme was made with a newer version of Nino.')
  const res = ThemeFileSchema.safeParse(raw)
  if (!res.success) throw new ThemeError('broken', issues(res.error))
  return tidyTheme(res.data)
}

export const issues = (e: z.ZodError) => [...new Set(e.issues.slice(0, 6).map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)))].join('; ')

/** Colors put right, and each look under the mode its background says it is. */
export function tidyTheme(theme: ThemeFile): { theme: ThemeFile; changed: Reading['changed'] } {
  const { light, dark, ...rest } = theme
  const out: ThemeFile = { ...rest }
  const changed: Reading['changed'] = []
  for (const look of [light, dark]) {
    if (!look) continue
    const r = readable(look.colors)
    changed.push(...r.changed)
    const place: Mode = out[r.mode] ? (r.mode === 'light' ? 'dark' : 'light') : r.mode
    out[place] = { ...look, colors: r.colors }
  }
  return { theme: out, changed }
}

export const writeTheme = (theme: ThemeFile): string => `${JSON.stringify(theme, null, 1)}\n`

/** A theme's picture parts, each with its data. */
export function picturesOf(look: Look): Partial<Record<Part, string>> {
  return Object.fromEntries(PARTS.flatMap((p) => (look[p] ? [[p, look[p]!.image]] : [])))
}

/** The numbers behind "can this be read", for the one who makes the theme. */
export function readingReport(look: Look): Record<string, number> {
  const c = look.colors
  const r = (a: string, b: string) => Math.round(contrast(a, b) * 10) / 10
  return {
    'text on background': r(c.text, c.background),
    'small text on background': r(c.quiet, c.background),
    'links on background': r(c.link ?? c.accent, c.background),
    'words on buttons': r(c.onAccent, c.accent),
    'errors on panel': r(c.danger, c.panel),
    'added lines on panel': r(c.added, c.panel),
  }
}
