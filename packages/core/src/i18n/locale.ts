import type { Lang } from './index.js'

// Dates, lists and names in the reader's language. Electron's own language data has no Azerbaijani
// ("M01 1, Thu"), so Azerbaijani is written here; the other languages come from Intl.

const AZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr']
const AZ_MONTHS_SHORT = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek']
const AZ_DAYS = ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə']
const AZ_DAYS_SHORT = ['B.', 'B.E.', 'Ç.A.', 'Ç.', 'C.A.', 'C.', 'Ş.']
const AZ_UNITS: Record<string, [short: string, long: string]> = {
  second: ['san', 'saniyə'],
  minute: ['dəq', 'dəqiqə'],
  hour: ['saat', 'saat'],
  day: ['gün', 'gün'],
  week: ['hft', 'həftə'],
  month: ['ay', 'ay'],
  year: ['il', 'il'],
}
const AZ_LANGUAGES: Record<string, string> = { en: 'ingilis', tr: 'türk', az: 'Azərbaycan', ru: 'rus', de: 'alman', fr: 'fransız', es: 'ispan', it: 'italyan', pt: 'portuqal', nl: 'holland', pl: 'polyak', uk: 'ukrayna', ar: 'ərəb', fa: 'fars', hi: 'hind', zh: 'çin', ja: 'yapon', ko: 'koreya', ka: 'gürcü', he: 'ivrit', sv: 'isveç', cs: 'çex', el: 'yunan', hu: 'macar', ro: 'rumın', id: 'indoneziya', vi: 'vyetnam', kk: 'qazax', uz: 'özbək' }

const two = (n: number) => String(n).padStart(2, '0')

function azDate(d: Date, o: Intl.DateTimeFormatOptions): string {
  const plain = !o.weekday && !o.day && !o.month && !o.year && !o.hour && !o.minute && !o.second && !o.dateStyle && !o.timeStyle
  if (plain) o = { day: 'numeric', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }
  if (o.dateStyle) o = { ...o, day: 'numeric', month: 'short', year: 'numeric' }
  if (o.timeStyle) o = { ...o, hour: '2-digit', minute: '2-digit', ...(o.timeStyle !== 'short' && { second: '2-digit' }) }
  const named = o.month === 'long' || o.month === 'short' || o.month === 'narrow'
  const day = named
    ? [o.day && d.getDate(), (o.month === 'long' ? AZ_MONTHS : AZ_MONTHS_SHORT)[d.getMonth()], o.year && d.getFullYear()].filter(Boolean).join(' ')
    : [o.day && two(d.getDate()), o.month && two(d.getMonth() + 1), o.year && d.getFullYear()].filter(Boolean).join('.')
  const weekday = o.weekday && (o.weekday === 'long' ? AZ_DAYS : AZ_DAYS_SHORT)[d.getDay()]
  const time = [o.hour && two(d.getHours()), o.minute && two(d.getMinutes()), o.second && two(d.getSeconds())].filter(Boolean).join(':')
  return [day, weekday, time].filter(Boolean).join(', ')
}

/** Like `Date.toLocaleString`. */
export function formatDate(lang: Lang, ts: number, opts?: Intl.DateTimeFormatOptions): string {
  const d = new Date(ts)
  return lang === 'az' ? azDate(d, opts ?? {}) : d.toLocaleString(lang, opts)
}

/** "yesterday", "today" or "tomorrow", for -1, 0 or 1. */
export function formatDay(lang: Lang, days: -1 | 0 | 1): string {
  return lang === 'az' ? ['dünən', 'bu gün', 'sabah'][days + 1] : new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(days, 'day')
}

/** "a, b and c". */
export function formatList(lang: Lang, items: string[]): string {
  if (lang === 'az') return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} və ${items.at(-1)}`
  return new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(items)
}

/** A language's name, by its code. */
export function languageName(lang: Lang, code: string): string {
  if (lang === 'az') return AZ_LANGUAGES[code] ?? code
  return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code
}

/** Numbers as Azerbaijani writes them (1.234,5), which is as Turkish does but for the percent sign. */
export function azNumber(n: number, o: Intl.NumberFormatOptions = {}): string {
  const { style, unit, unitDisplay, ...rest } = o
  const plain = (x: number, more: Intl.NumberFormatOptions = {}) => new Intl.NumberFormat('tr', { ...rest, ...more }).format(x)
  if (style === 'percent') return `${plain(n * 100, { maximumFractionDigits: o.maximumFractionDigits ?? 0 })}%`
  if (style === 'unit') return `${plain(n)} ${AZ_UNITS[unit ?? '']?.[unitDisplay === 'long' ? 1 : 0] ?? unit ?? ''}`.trim()
  if (o.notation === 'compact') return new Intl.NumberFormat('en', o).format(n).replace('.', ',')
  return new Intl.NumberFormat('tr', o).format(n)
}
