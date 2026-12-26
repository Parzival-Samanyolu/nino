// The shape of the price list (prices.json) and the checks a downloaded one has to pass before it
// is used. No imports, so scripts/update-prices.mjs runs the same checks before it publishes one.

/** USD per million tokens. */
export interface Rates {
  in: number
  out: number
  /** Input read back from the provider's cache; without it, cached input costs the same as `in`. */
  cached?: number
  /** Input written to the cache, where that costs more than `in`. */
  write?: number
}

export interface Price extends Rates {
  /** Long prompts: the rates for the whole request once its input is over `tokens`. */
  over?: Rates & { tokens: number }
  /** An announced change: the rates from that moment on (an ISO date). */
  next?: Rates & { from: string }
  /** What fast (priority) processing multiplies the price by; 2 unless the provider says otherwise. */
  fast?: number
  /** Outside these UTC hours on weekdays, and all weekend, the price is multiplied by `factor`. */
  offPeak?: { factor: number; peak: [from: number, to: number][] }
  /** For scripts/update-prices.mjs: the public list says this [in, out, cached], and the maker's own page says otherwise. */
  list?: (number | null)[]
}

export interface PriceTable {
  version: 1
  /** The day it was last checked, YYYY-MM-DD. */
  updated: string
  providers: Record<string, Record<string, Price>>
}

export const MAX_PRICE_BYTES = 1_000_000
const MODEL_ID = /^[a-z0-9][\w.:/-]{0,99}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max

/** Sane rates, or null. A price of zero is only believed when `freeOk`. */
function rates(v: unknown, freeOk: boolean): Rates | null {
  if (!isObj(v) || !num(v.in, 1000) || !num(v.out, 5000)) return null
  if ((v.in === 0 || v.out === 0) && !(freeOk && v.in === 0 && v.out === 0)) return null
  if (v.cached !== undefined && (!num(v.cached, v.in) || (v.cached === 0 && v.in > 0))) return null
  if (v.write !== undefined && (!num(v.write, v.in * 3) || v.write < v.in)) return null
  return { in: v.in, out: v.out, ...(v.cached !== undefined && { cached: v.cached }), ...(v.write !== undefined && { write: v.write }) }
}

/** One model's price with everything in it checked, or null. */
export function checkPrice(v: unknown, freeOk = false): Price | null {
  const base = rates(v, freeOk)
  if (!base || !isObj(v)) return null
  const p: Price = { ...base }
  if (v.over !== undefined) {
    const over = rates(v.over, false)
    const tokens = isObj(v.over) ? v.over.tokens : undefined
    if (!over || !num(tokens, 10_000_000) || tokens < 1000 || over.in < base.in || over.out < base.out) return null
    p.over = { tokens, ...over }
  }
  if (v.next !== undefined) {
    const next = rates(v.next, false)
    const from = isObj(v.next) ? v.next.from : undefined
    if (!next || typeof from !== 'string' || !Number.isFinite(Date.parse(from))) return null
    p.next = { from, ...next }
  }
  if (v.fast !== undefined) {
    if (!num(v.fast, 10) || v.fast < 1) return null
    p.fast = v.fast
  }
  if (v.offPeak !== undefined) {
    const o = v.offPeak
    if (!isObj(o) || !num(o.factor, 1) || !o.factor || !Array.isArray(o.peak) || !o.peak.every((h) => Array.isArray(h) && h.length === 2 && num(h[0], 24) && num(h[1], 24) && h[0] < h[1])) return null
    p.offPeak = { factor: o.factor, peak: o.peak as [number, number][] }
  }
  return p
}

/** A changed price within reason: a slip of a few zeros isn't believed. */
export const nearEnough = (a: Rates, b: Rates): boolean => (a.in === 0 && b.in === 0) || (a.in > 0 && b.in > 0 && Math.max(a.in / b.in, b.in / a.in, a.out / b.out, b.out / a.out) <= 20)

/**
 * `known` with a newer list laid over it, or null when the list isn't one to trust: the wrong shape,
 * older than what's known, dated in the future, or missing most of a provider. A single model with a
 * senseless price keeps the known one, or stays unknown.
 */
export function newerPrices(raw: unknown, known: PriceTable, now = Date.now()): PriceTable | null {
  if (!isObj(raw) || raw.version !== 1 || typeof raw.updated !== 'string' || !DAY.test(raw.updated) || !isObj(raw.providers)) return null
  const day = Date.parse(raw.updated)
  if (!Number.isFinite(day) || day > now + 2 * 86_400_000 || raw.updated < known.updated) return null
  const providers: PriceTable['providers'] = {}
  for (const [id, models] of Object.entries(known.providers)) {
    const fresh = raw.providers[id]
    if (!isObj(fresh)) return null
    const out: Record<string, Price> = { ...models }
    let good = 0
    for (const [model, v] of Object.entries(fresh)) {
      if (!MODEL_ID.test(model)) continue
      const old = Object.hasOwn(models, model) ? models[model] : undefined
      const p = checkPrice(v, old?.in === 0)
      if (!p || (old && !nearEnough(p, old))) continue
      out[model] = p
      good++
    }
    if (good < Object.keys(models).length / 2) return null
    providers[id] = out
  }
  return { version: 1, updated: raw.updated, providers }
}
