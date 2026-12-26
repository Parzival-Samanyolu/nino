import type { ModelInfo, ModelPricing, Usage } from '../types.js'
import { newerPrices, type Price, type PriceTable, type Rates } from './price-check.js'
import builtIn from './prices.json'

// What models cost at their makers, for the providers whose own model lists say nothing about it.
// The list ships with the app (prices.json, checked against the makers' pages) and a newer one is
// laid over it when it has been downloaded (price-updates.ts). A model that isn't in it has no
// price: it is never guessed from a similar name.

const BUILT_IN = builtIn as unknown as PriceTable
let table: PriceTable = BUILT_IN

/** Uses a downloaded list if it's sound and not older than the one in use. */
export function usePrices(raw: unknown, now = Date.now()): boolean {
  const next = newerPrices(raw, table, now)
  if (next) table = next
  return !!next
}

/** Back to the list the app came with. */
export function resetPrices(): void {
  table = BUILT_IN
}

/** The day the prices in use were last checked, YYYY-MM-DD. */
export const pricesDate = (): string => table.updated

const HOSTS: Record<string, string> = {
  'api.anthropic.com': 'anthropic',
  'api.openai.com': 'openai',
  'generativelanguage.googleapis.com': 'google',
  'api.mistral.ai': 'mistral',
  'api.x.ai': 'xai',
  'api.groq.com': 'groq',
  'api.cerebras.ai': 'cerebras',
  'api.z.ai': 'zai',
  'api.deepseek.com': 'deepseek',
}

/** Whose prices apply at an address; undefined for one the list doesn't cover. */
export function priceSource(baseUrl: string): string | undefined {
  try {
    return HOSTS[new URL(baseUrl).hostname]
  } catch {
    return undefined
  }
}

function priceOf(source: string, model: string): Price | undefined {
  const models = table.providers[source]
  const id = model.replace(/^models\//, '')
  // A dated snapshot ("-20251001", "-2026-10-26") costs what the model does, unless it's listed itself.
  for (const name of [id, id.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')]) if (models && Object.hasOwn(models, name)) return models[name]
  return undefined
}

function ratesAt(p: Price, at: number): Rates {
  return p.next && at >= Date.parse(p.next.from) ? p.next : p
}

function inPeak(peak: [number, number][], at: number): boolean {
  const d = new Date(at)
  const hour = d.getUTCHours()
  return d.getUTCDay() % 6 !== 0 && peak.some(([from, to]) => hour >= from && hour < to)
}

/** Per-token prices for the model picker, or undefined for a model without a known one. */
export function listPricing(source: string | undefined, model: string, at = Date.now()): ModelPricing | undefined {
  const p = source && priceOf(source, model)
  if (!p) return undefined
  const r = ratesAt(p, at)
  return { prompt: r.in / 1e6, completion: r.out / 1e6, ...(r.cached !== undefined && { cacheRead: r.cached / 1e6 }) }
}

/** Input is split into what was sent fresh, read from the cache and written to it. */
export interface Tokens {
  input: number
  cacheRead?: number
  cacheWrite?: number
  output: number
}

export interface CostOptions {
  at?: number
  /** 0.5 for batch requests. */
  factor?: number
  /** Fast (priority) processing. */
  fast?: boolean
  /** The tokens are the sum of several requests, so none of them is known to be a long one. */
  summed?: boolean
}

/** What a request costs in USD at list prices, or undefined for a model without a known price. */
export function listCost(source: string | undefined, model: string, t: Tokens, o: CostOptions = {}): number | undefined {
  const p = source && priceOf(source, model)
  if (!p) return undefined
  const at = o.at ?? Date.now()
  const read = t.cacheRead ?? 0
  const write = t.cacheWrite ?? 0
  const long = p.over && !o.summed && t.input + read + write > p.over.tokens
  const r = long ? p.over! : ratesAt(p, at)
  const factor = (o.factor ?? 1) * (o.fast ? (p.fast ?? 2) : 1) * (p.offPeak && !inPeak(p.offPeak.peak, at) ? p.offPeak.factor : 1)
  return (factor * (t.input * r.in + read * (r.cached ?? r.in) + write * (r.write ?? r.in) + t.output * r.out)) / 1e6
}

/** `listCost` for a usage report, whose prompt tokens include the cached ones. */
export function usageCost(source: string | undefined, model: string, u: Usage, o: CostOptions = {}): number | undefined {
  const cacheRead = Math.min(u.cachedTokens ?? 0, u.promptTokens)
  const cacheWrite = Math.min(u.cacheWriteTokens ?? 0, u.promptTokens - cacheRead)
  return listCost(source, model, { input: u.promptTokens - cacheRead - cacheWrite, cacheRead, cacheWrite, output: u.completionTokens }, { factor: u.priceFactor, ...o })
}

/** Providers whose keys may be on a free tier, which nothing here can see. */
const FREE_TIERS = new Set(['google', 'groq', 'mistral'])
/** Google's models that its free tier leaves out. */
const PAID_ONLY = /^gemini-(4-(argon|carbon|neon)|[\d.]+-pro|pro)\b/

/** Fills in the price of a model whose provider doesn't say it. */
export function withListPrice(m: ModelInfo, baseUrl: string): ModelInfo {
  const source = priceSource(baseUrl)
  if (m.pricing || m.free || !source) return m
  const pricing = listPricing(source, m.id)
  if (!pricing) return m
  if (pricing.prompt === 0 && pricing.completion === 0) return { ...m, pricing, free: true }
  return { ...m, pricing, ...(FREE_TIERS.has(source) && !PAID_ONLY.test(m.id) && { freeTier: true }) }
}

// ---------------------------------------------------------------- plans

/** The name a plan's program gives a model, without how hard it thinks: "gemini-4-neon-xhigh" is Gemini Neon. */
const plainId = (id: string) => id.toLowerCase().replace(/^models\//, '').replace(/(-(minimal|low|medium|high|xhigh|extra|max|thinking))+$/, '')

/** Whose model a plan's program offers (Google's plan has Claude models too), and its name in the list. */
function planModel(id: string): [source: string, model: string] | undefined {
  for (const model of [id, plainId(id)]) for (const source of ['google', 'anthropic', 'openai']) if (priceOf(source, model)) return [source, model]
  return undefined
}

/** What a plan's model costs on its maker's API, for comparison: the plan bills nothing per token. */
export function planPricing(id: string): ModelPricing | undefined {
  const m = planModel(id)
  return m && listPricing(...m)
}

/** What a plan's turn would have cost on the API. The program adds up all of a turn's requests. */
export function planCost(id: string, u: Usage, at?: number): number | undefined {
  const m = planModel(id)
  return m && usageCost(m[0], m[1], u, { summed: true, at })
}
