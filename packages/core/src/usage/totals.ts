import { usageCost } from '../providers/prices.js'
import type { UsageRecord, UsageTotals } from './tracker.js'

/** Providers paid by a plan: they bill nothing per token, so what they'd cost on the API is kept apart from money spent. */
const PLANS = new Set(['chatgpt', 'antigravity'])
export const isPlanProvider = (id: string): boolean => PLANS.has(id)

export const emptyTotals = (): UsageTotals => ({ requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, cost: 0, costPartial: false, unpriced: 0, apiCost: 0, apiPartial: false })

/** What a record without a price costs, now that its model may have one: at the price of its day. */
function lateCost(r: UsageRecord, source: string): number | undefined {
  return r.promptTokens + r.completionTokens === 0 ? undefined : usageCost(source, r.modelId, { promptTokens: r.promptTokens, completionTokens: r.completionTokens, cachedTokens: r.cachedTokens }, { at: r.ts })
}

export function addRecord(t: UsageTotals, r: UsageRecord): void {
  t.requests++
  t.promptTokens += r.promptTokens
  t.completionTokens += r.completionTokens
  t.cachedTokens += r.cachedTokens
  if (isPlanProvider(r.providerId)) {
    const value = r.apiCost ?? (r.providerId === 'chatgpt' ? lateCost(r, 'openai') : undefined)
    if (value == null) t.apiPartial = true
    else t.apiCost += value
    return
  }
  // Requests sent before their model had a price here. Only where every key is billed at list price.
  const cost = r.cost ?? (r.providerId === 'openai' || r.providerId === 'anthropic' ? lateCost(r, r.providerId) : undefined)
  if (cost == null) {
    t.unpriced++
    t.costPartial = true
  } else t.cost += cost
}
