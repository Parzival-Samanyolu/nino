import { formatNumber, type Lang } from '@harness/core/i18n'

/** Token counts as "950", "1.2k", "34k", "1.05M", with the language's decimal separator. */
export function tokens(lang: Lang, n: number): string {
  const fixed = (v: number, digits: number) => formatNumber(lang, v, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
  if (n < 1000) return fixed(n, 0)
  if (n < 1_000_000) return `${fixed(n / 1000, n < 10_000 ? 1 : 0)}k`
  return `${fixed(n / 1_000_000, 2)}M`
}

/** USD as "$0.0042" or "$1.25" (two decimals from a cent up); `partial` adds "+" when some costs are unknown. */
export function cost(lang: Lang, usd: number, partial = false): string {
  const digits = usd === 0 ? 0 : usd < 0.01 ? 4 : 2
  const s = `$${formatNumber(lang, usd, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
  return partial ? `${s}+` : s
}

/** Per-token USD → "$x / M tokens"; `free` is the word for a zero price, in the interface language. */
export function perMillion(perToken?: number, free = 'free'): string {
  if (perToken == null) return '—'
  const m = perToken * 1_000_000
  if (m === 0) return free
  // Never rounded to another price: $0.003, $0.105 and $12.50 stay what they are.
  const v = Number(m.toPrecision(3))
  return `$${Number.isInteger(v) ? v : Number(v.toFixed(2)) === v ? v.toFixed(2) : v}`
}

/** A path with the home folder as ~. For showing only. */
export function tilde(p: string, home: string): string {
  return home && (p === home || p.startsWith(`${home}/`) || p.startsWith(`${home}\\`)) ? `~${p.slice(home.length)}` : p
}

export function basename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p
}

/** Names of the plans' models: their programs give ids with a name for each. */
const planModels = new Map<string, string>()
export function nameModels(plans: readonly { id: string; models: readonly { id: string; name: string }[] }[]) {
  for (const p of plans) for (const m of p.models) if (m.id) planModels.set(m.id, m.name)
}

/** "anthropic/claude-sonnet-5" → "claude-sonnet-5"; OpenRouter's own routers keep their prefix ("openrouter/free"). */
export function modelLabel(id: string): string {
  const named = planModels.get(id)
  if (named) return named
  if (!id.includes('/') || id.startsWith('openrouter/')) return id
  return id.split('/').slice(1).join('/')
}
