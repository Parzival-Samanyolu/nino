import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { turnUsage } from '../src/acp/chat.js'
import { passesFilters, priceLabel, sortModels } from '../src/providers/catalog.js'
import { OpenAICompatProvider } from '../src/providers/openai-compat.js'
import { checkPrice, newerPrices, type PriceTable } from '../src/providers/price-check.js'
import { PriceUpdates, PRICES_URL } from '../src/providers/price-updates.js'
import builtIn from '../src/providers/prices.json'
import { listCost, listPricing, planCost, planPricing, priceSource, pricesDate, resetPrices, usageCost, usePrices, withListPrice } from '../src/providers/prices.js'
import { BUILTIN_PROVIDERS } from '../src/settings/schema.js'
import type { ModelInfo } from '../src/types.js'
import { UsageTracker } from '../src/usage/tracker.js'
import { sseResponse } from './helpers.js'

const table = builtIn as unknown as PriceTable
const M = 1_000_000
/** USD per million tokens, as makers publish them: input, output, cached input. */
const perM = (source: string, id: string, at?: number) => {
  const p = listPricing(source, id, at)
  return p && [p.prompt, p.completion, p.cacheRead].map((v) => v && Number((v * M).toPrecision(6)))
}
const model = (id: string, more: Partial<ModelInfo> = {}): ModelInfo => ({ id, name: id, providerId: 'x', free: false, supportsTools: true, ...more })
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'prices-'))
const DEC = Date.parse('2026-12-28T12:00:00Z')

afterEach(resetPrices)

describe('the built-in price list', () => {
  it('passes the checks a downloaded one has to pass', () => {
    expect(newerPrices(table, { ...table, updated: '2026-01-01' }, DEC)).not.toBeNull()
    for (const models of Object.values(table.providers)) for (const [id, p] of Object.entries(models)) expect(checkPrice(p, p.in === 0), id).not.toBeNull()
  })

  // Read on the makers' own price pages on 2026-12-26.
  it.each<[string, string, (number | undefined)[]]>([
    ['anthropic', 'claude-opus-5-6', [4, 20, 0.2]],
    ['anthropic', 'claude-sonnet-5-6', [2, 10, 0.1]],
    ['anthropic', 'claude-fable-5-2', [8, 40, 0.2]],
    ['anthropic', 'claude-haiku-5-5', [0.1, 0.5, 0.01]],
    ['anthropic', 'claude-haiku-4-5-20251001', [1, 5, 0.1]],
    ['openai', 'gpt-6.3-astra', [8, 40, 0.4]],
    ['openai', 'gpt-6.2-sol', [2, 10, 0.1]],
    ['openai', 'gpt-6.1-terra-2026-10-26', [1, 5, 0.05]],
    ['openai', 'gpt-6-luna', [0.1, 0.5, 0.01]],
    ['openai', 'gpt-5.5', [5, 30, 0.5]],
    ['google', 'models/gemini-4-neon', [3, 15, 0.15]],
    ['google', 'gemini-helium', [1.5, 7.5, 0.075]],
    ['google', 'gemini-3.1-pro-preview', [2, 12, 0.2]],
    ['mistral', 'mistral-large-4-0', [0.7, 2.1, 0.07]],
    ['xai', 'grok-4.7', [2, 6, 0.5]],
    ['groq', 'openai/gpt-oss-120b', [0.33, 0.71, 0.165]],
    ['cerebras', 'gpt-oss-120b', [0.35, 0.75, undefined]],
    ['zai', 'glm-5.4', [1.4, 4.4, 0.26]],
    ['deepseek', 'deepseek-v4-pro', [1.32, 3.96, 0.044]],
  ])('%s %s', (source, id, want) => expect(perM(source, id, DEC)).toEqual(want))

  it('has every model of the ChatGPT plan', () => {
    for (const id of ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna']) expect(listPricing('openai', id), id).toBeDefined()
  })

  it('never takes the price of a similar name', () => {
    for (const id of ['claude-opus-5-7', 'claude-opus-5-6-fast', 'claude', 'constructor', '__proto__']) expect(listPricing('anthropic', id), id).toBeUndefined()
    expect(listPricing('openai', 'gpt-6.4-astra')).toBeUndefined()
    expect(listPricing('openai', 'claude-opus-5-6')).toBeUndefined()
    expect(listPricing(undefined, 'gpt-6-luna')).toBeUndefined()
    expect(listCost('openai', 'nope', { input: 1, output: 1 })).toBeUndefined()
  })

  it('follows an announced change from its day on', () => {
    expect(perM('google', 'gemini-3.8-flash', DEC)).toEqual([0.75, 3.75, 0.075])
    expect(perM('google', 'gemini-3.8-flash', Date.parse('2027-01-02T00:00:00Z'))).toEqual([1.5, 7.5, 0.15])
  })
})

describe('what a request costs', () => {
  it('bills cached input, cache writes, batch and fast requests at their own rates', () => {
    expect(usageCost('openai', 'gpt-6-astra', { promptTokens: 200_000, cachedTokens: 150_000, completionTokens: 10_000 })).toBeCloseTo(0.05 * 10 + 0.15 * 1 + 0.01 * 50)
    expect(usageCost('openai', 'gpt-6.2-sol', { promptTokens: 200_000, cachedTokens: 50_000, cacheWriteTokens: 100_000, completionTokens: 0 })).toBeCloseTo(0.05 * 2 + 0.05 * 0.1 + 0.1 * 2.5)
    expect(usageCost('openai', 'gpt-6-astra', { promptTokens: 100_000, completionTokens: 0, priceFactor: 0.5 })).toBeCloseTo(0.5)
    expect(usageCost('openai', 'gpt-6-astra', { promptTokens: 100_000, completionTokens: 0 }, { fast: true })).toBeCloseTo(2)
    expect(usageCost('openai', 'gpt-5.5', { promptTokens: 100_000, completionTokens: 0 }, { fast: true })).toBeCloseTo(1.25)
    expect(listCost('anthropic', 'claude-opus-5-6', { input: 0, cacheRead: M, cacheWrite: M, output: 0 })).toBeCloseTo(0.2 + 5)
  })

  it('bills long prompts at the long rate, for the whole request', () => {
    expect(usageCost('openai', 'gpt-6.3-astra', { promptTokens: 272_000, completionTokens: 1000 })).toBeCloseTo(0.272 * 8 + 0.001 * 40)
    expect(usageCost('openai', 'gpt-6.3-astra', { promptTokens: 300_000, cachedTokens: 100_000, completionTokens: 1000 })).toBeCloseTo(0.2 * 16 + 0.1 * 0.8 + 0.001 * 60)
    expect(usageCost('xai', 'grok-4.7', { promptTokens: 200_000, completionTokens: 0 })).toBeCloseTo(0.2 * 4)
  })

  it('halves DeepSeek’s price outside its busy hours', () => {
    const at = (when: string) => usageCost('deepseek', 'deepseek-flash', { promptTokens: M, completionTokens: 0 }, { at: Date.parse(when) })
    expect(at('2026-12-28T02:00:00Z')).toBeCloseTo(0.3)
    expect(at('2026-12-28T12:00:00Z')).toBeCloseTo(0.15)
    expect(at('2026-12-27T02:00:00Z')).toBeCloseTo(0.15) // a Sunday
  })

  it('prices replies from a maker that reports none, at the speed it says it ran at', async () => {
    const config = BUILTIN_PROVIDERS.find((c) => c.id === 'openai')!
    const ask = async (tier: string) => {
      const chunk = { service_tier: tier, choices: [{ delta: { content: 'hi' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 400, cache_write_tokens: 200 } } }
      const p = new OpenAICompatProvider({ config, apiKey: 'k', fetch: (async () => sseResponse([chunk])) as unknown as typeof fetch })
      for await (const e of p.chat({ model: 'gpt-6.2-sol', messages: [], speed: 'fast' })) if (e.type === 'usage') return e.usage.cost
    }
    const plain = (400 * 2 + 400 * 0.1 + 200 * 2.5 + 100 * 10) / M
    expect(await ask('default')).toBeCloseTo(plain, 9)
    expect(await ask('priority')).toBeCloseTo(plain * 2, 9)
  })
})

describe('prices in the model list', () => {
  it('knows whose prices apply at an address', () => {
    for (const p of BUILTIN_PROVIDERS.filter((b) => ['openai', 'google', 'mistral', 'xai', 'groq', 'cerebras', 'zai', 'anthropic'].includes(b.id))) expect(priceSource(p.baseUrl), p.id).toBe(p.id)
    expect(priceSource('https://openrouter.ai/api/v1')).toBeUndefined()
    expect(priceSource('https://api.openai.com.example.com/v1')).toBeUndefined()
    expect(priceSource('not a url')).toBeUndefined()
  })

  it('fills in what the provider leaves out, and only that', () => {
    const google = 'https://generativelanguage.googleapis.com/v1beta/openai'
    expect(withListPrice(model('gemini-4-neon'), google)).toMatchObject({ pricing: { prompt: 3 / M }, free: false })
    expect(withListPrice(model('gemini-4-neon'), google).freeTier).toBeUndefined()
    expect(withListPrice(model('gemini-helium'), google).freeTier).toBe(true)
    expect(withListPrice(model('gemini-3.1-pro-preview'), google).freeTier).toBeUndefined()
    expect(withListPrice(model('gemma-4-31b-it'), google).free).toBe(true)
    expect(withListPrice(model('gemini-9'), google).pricing).toBeUndefined()
    const own = { prompt: 1, completion: 2 }
    expect(withListPrice(model('gpt-6-luna', { pricing: own }), 'https://api.openai.com/v1').pricing).toBe(own)
  })

  it('doesn’t call a model free that charges by the request', async () => {
    const config = BUILTIN_PROVIDERS.find((c) => c.id === 'openrouter')!
    const data = [
      { id: 'a', pricing: { prompt: '0', completion: '0', request: '0.01' } },
      { id: 'b:free', pricing: { prompt: '0', completion: '0' } },
      { id: 'c', pricing: { prompt: '0.000004', completion: '0.00002', request: '0', input_cache_read: '0.0000002' } },
      { id: 'd', pricing: { prompt: '-1', completion: '-1' } },
    ]
    const p = new OpenAICompatProvider({ config, apiKey: 'k', fetch: (async () => new Response(JSON.stringify({ data }))) as typeof fetch })
    const [a, b, c, d] = await p.listModels()
    expect([a.free, b.free, c.free, d.free]).toEqual([false, true, false, false])
    expect([a.pricing, d.pricing]).toEqual([undefined, undefined])
    expect(c.pricing).toEqual({ prompt: 0.000004, completion: 0.00002, cacheRead: 0.0000002 })
  })

  it('says a price isn’t known, and marks a plan’s', () => {
    expect(priceLabel(model('a'))).toBe('price not known')
    expect(priceLabel(model('a', { apiPricing: { prompt: 8 / M, completion: 40 / M } }))).toBe('plan · ≈ $8/M in · $40/M out')
    expect(priceLabel(model('a', { pricing: { prompt: 0.105 / M, completion: 12.5 / M } }))).toBe('$0.105/M in · $12.5/M out')
    const at = (id: string, prompt: number) => model(id, { pricing: { prompt, completion: 1 } })
    expect(sortModels([model('unknown'), at('b', 2), model('plan', { apiPricing: { prompt: 1, completion: 1 } })], 'price').map((m) => m.id)).toEqual(['plan', 'b', 'unknown'])
  })

  it('keeps models a free key can use under "free only"', () => {
    const f = { freeOnly: true, toolsOnly: false }
    expect(passesFilters(model('a', { pricing: { prompt: 1, completion: 1 }, freeTier: true }), f, true)).toBe(true)
    expect(passesFilters(model('a', { pricing: { prompt: 1, completion: 1 } }), f, true)).toBe(false)
  })
})

describe('plans', () => {
  it('finds the maker’s price behind the plan’s name for a model, whatever its thinking level', () => {
    expect(planPricing('gemini-4-neon-xhigh')).toEqual(listPricing('google', 'gemini-4-neon'))
    expect(planPricing('gemini-helium')).toEqual(listPricing('google', 'gemini-helium'))
    expect(planPricing('claude-opus-5-5-thinking')).toEqual(listPricing('anthropic', 'claude-opus-5-5'))
    // Several models at once have no one price.
    expect(planPricing('gemini-pro-orchestrator')).toBeUndefined()
  })

  it('reads a turn’s tokens whether or not the cached ones are inside the input', () => {
    // As Antigravity reports them: apart, adding up to the total.
    expect(turnUsage({ usage: { inputTokens: 173_185, outputTokens: 16_333, cachedReadTokens: 3_166_650, totalTokens: 3_356_168 } })).toEqual({ promptTokens: 3_339_835, completionTokens: 16_333, cachedTokens: 3_166_650 })
    expect(turnUsage({ usage: { inputTokens: 1000, outputTokens: 50, cachedReadTokens: 800, totalTokens: 1050 } })).toEqual({ promptTokens: 1000, completionTokens: 50, cachedTokens: 800 })
    expect(turnUsage({ usage: { inputTokens: 1000, outputTokens: 50, thoughtTokens: 30, totalTokens: 1080 } })).toEqual({ promptTokens: 1000, completionTokens: 80 })
    expect(turnUsage({ usage: { inputTokens: 1000, outputTokens: 50, thoughtTokens: 30, totalTokens: 1050 } })).toEqual({ promptTokens: 1000, completionTokens: 50 })
    expect(turnUsage({ stopReason: 'end_turn' })).toBeUndefined()
    expect(turnUsage({ usage: { inputTokens: 0, outputTokens: 0 } })).toBeUndefined()
  })

  it('doesn’t take a turn’s many requests for one long prompt', () => {
    expect(planCost('gemini-3.1-pro-preview', { promptTokens: M, completionTokens: 0 }, DEC)).toBeCloseTo(2)
  })
})

describe('usage', () => {
  const base = { ts: DEC, sessionId: 's', promptTokens: 100_000, completionTokens: 0, cachedTokens: 0, cost: null }

  it('keeps what plans are worth apart from money spent', () => {
    const usage = new UsageTracker(path.join(tmp(), 'usage.jsonl'))
    usage.record({ ...base, providerId: 'openai', modelId: 'gpt-6.2-sol', cost: 0.5 })
    usage.record({ ...base, providerId: 'chatgpt', modelId: 'gpt-6.1-terra', apiCost: 1 })
    usage.record({ ...base, providerId: 'chatgpt', modelId: 'gpt-6.1-terra' }) // written before its value was
    usage.record({ ...base, providerId: 'antigravity', modelId: 'gemini-4-neon', apiCost: 0.3 })
    const s = usage.summary('s').session
    expect(s.cost).toBeCloseTo(0.5)
    expect(s.costPartial).toBe(false)
    expect(s.apiCost).toBeCloseTo(1.4)
    expect(s.apiPartial).toBe(false)
    // A turn whose program reported no tokens: counted, its worth unknown.
    usage.record({ ...base, promptTokens: 0, providerId: 'antigravity', modelId: 'gemini-4-neon' })
    expect(usage.forProvider('antigravity', 30, DEC).totals).toMatchObject({ requests: 2, apiPartial: true, costPartial: false })
  })

  it('prices old requests whose model had no price then, and counts those that still have none', () => {
    const usage = new UsageTracker(path.join(tmp(), 'usage.jsonl'))
    usage.record({ ...base, providerId: 'anthropic', modelId: 'claude-opus-5-6' })
    usage.record({ ...base, providerId: 'nvidia', modelId: 'some/model' })
    const s = usage.summary('s').session
    expect(s.cost).toBeCloseTo(0.4)
    expect(s).toMatchObject({ unpriced: 1, costPartial: true })
  })
})

describe('newer prices without a new version', () => {
  const newer = (change: (t: any) => void = () => {}) => {
    const t = structuredClone(table) as any
    t.updated = '2026-12-28'
    change(t)
    return t
  }

  it('uses a sound list: new models, changed prices', () => {
    const list = newer((t) => {
      t.providers.openai['gpt-7'] = { in: 3, out: 9, cached: 0.3 }
      t.providers.openai['gpt-6-luna'] = { in: 0.2, out: 0.5, cached: 0.01 }
    })
    expect(usePrices(list, DEC)).toBe(true)
    expect(perM('openai', 'gpt-7')).toEqual([3, 9, 0.3])
    expect(perM('openai', 'gpt-6-luna')).toEqual([0.2, 0.5, 0.01])
    expect(pricesDate()).toBe('2026-12-28')
  })

  it('refuses one that’s broken, older, from the future or half empty', () => {
    const bad: unknown[] = [
      null,
      'x',
      [],
      {},
      newer((t) => (t.version = 2)),
      newer((t) => (t.updated = '2026-01-01')),
      newer((t) => (t.updated = '2030-01-01')),
      newer((t) => (t.updated = 'soon')),
      newer((t) => delete t.providers.openai),
      newer((t) => (t.providers.openai = {})),
    ]
    for (const b of bad) expect(usePrices(b, DEC)).toBe(false)
    expect(pricesDate()).toBe(table.updated)
  })

  it('leaves out single prices that make no sense', () => {
    const with_ = (v: unknown) =>
      newer((t) => {
        t.providers.openai['gpt-6-luna'] = v
        t.providers.openai['gpt-7'] = v
      })
    for (const v of [{ in: 0, out: 0 }, { in: -1, out: 1 }, { in: '1', out: 1 }, { in: 1e9, out: 1 }, { in: 1, out: 2, cached: 5 }, { in: 1 }, null]) {
      expect(usePrices(with_(v), DEC)).toBe(true)
      expect(perM('openai', 'gpt-6-luna')).toEqual([0.1, 0.5, 0.01])
      expect(perM('openai', 'gpt-7')).toBeUndefined()
      resetPrices()
    }
    // A thousand times the known price is a slip, not a change.
    usePrices(with_({ in: 100, out: 500 }), DEC)
    expect(perM('openai', 'gpt-6-luna')).toEqual([0.1, 0.5, 0.01])
  })

  it('looks once a day, sends nothing, and remembers for when there’s no network', async () => {
    const file = path.join(tmp(), 'prices.json')
    const list = newer((t) => (t.providers.openai['gpt-7'] = { in: 3, out: 9 }))
    let now = DEC
    const get = vi.fn(async () => new Response(JSON.stringify(list)))
    const onChange = vi.fn()
    const updates = new PriceUpdates({ file, fetch: get as unknown as typeof fetch, now: () => now, onChange })
    expect(await updates.daily()).toBe(true)
    expect(await updates.daily()).toBe(false)
    expect(get).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledTimes(1)
    const [url, init] = get.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(PRICES_URL)
    expect(Object.keys(init).sort()).toEqual(['credentials', 'signal'])
    now += 86_400_000
    await updates.daily()
    expect(get).toHaveBeenCalledTimes(2)

    // The next start, offline.
    resetPrices()
    const offline = new PriceUpdates({ file, fetch: (() => Promise.reject(new Error('offline'))) as typeof fetch, now: () => now + 86_400_000 })
    expect(perM('openai', 'gpt-7')).toEqual([3, 9, undefined])
    expect(await offline.daily()).toBe(false)
    expect(perM('openai', 'gpt-7')).toEqual([3, 9, undefined])
  })

  it('keeps its own prices when the answer is no list', async () => {
    for (const answer of [new Response('<html>'), new Response('', { status: 404 }), new Response('{}'), new Response(' '.repeat(2_000_000))]) {
      const file = path.join(tmp(), 'prices.json')
      expect(await new PriceUpdates({ file, fetch: (async () => answer) as typeof fetch, now: () => DEC }).update()).toBe(false)
      expect(fs.existsSync(file)).toBe(false)
    }
    expect(pricesDate()).toBe(table.updated)
  })
})
