#!/usr/bin/env node
// Brings prices.json up to date from the public price list that LiteLLM's community keeps on GitHub.
//
//   node scripts/update-prices.mjs [--mark] <out.json> [list.json or address]
//
// Starts from packages/core/src/providers/prices.json, whose prices were checked against the
// makers' own pages. A model that isn't there is added; one whose price changed in the public list
// is updated. Where the maker's page and the public list disagree, the entry carries what the list
// said (`list`) and stays as it is until the list says something new. --mark writes those `list`
// notes: run it after correcting a price by hand (with prices.json itself as <out.json>).
//
// .github/workflows/prices.yml runs this every day and publishes the result on the `prices` branch,
// where the app reads it. Nothing here is trusted by the app: it checks the file again.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkPrice, nearEnough, newerPrices } from '../packages/core/src/providers/price-check.ts'

const LIST = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json'
const OURS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../packages/core/src/providers/prices.json')

/** Our provider → the list's name for it. */
const PROVIDERS = { anthropic: 'anthropic', openai: 'openai', google: 'gemini', mistral: 'mistral', xai: 'xai', groq: 'groq', cerebras: 'cerebras', zai: 'zai', deepseek: 'deepseek' }
/** Not chat models, or names the maker no longer answers to. */
const SKIP = /^ft:|\/container$|audio|realtime|image|tts|transcribe|search|deep-research|embedding|omni|lyria|genie|voxtral|computer-use|prompt-guard|learnlm|^gemini-exp|^gemini-gemma|^deepseek-(chat|coder|reasoner|r1|v3)/

const args = process.argv.slice(2)
const mark = args[0] === '--mark' && !!args.shift()
const [out, from = LIST] = args
if (!out) throw new Error('usage: node scripts/update-prices.mjs [--mark] <out.json> [list.json or address]')

const ours = JSON.parse(fs.readFileSync(OURS, 'utf8'))
const list = JSON.parse(/^https:/.test(from) ? await (await fetch(from)).text() : fs.readFileSync(from, 'utf8'))

const perM = (v) => (typeof v === 'number' ? Number((v * 1e6).toPrecision(8)) : undefined)
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
function convert(v) {
  const rates = (suffix) => {
    const r = { in: perM(v[`input_cost_per_token${suffix}`]), out: perM(v[`output_cost_per_token${suffix}`]), cached: perM(v[`cache_read_input_token_cost${suffix}`]), write: perM(v[`cache_creation_input_token_cost${suffix}`]) }
    if (r.cached === 0) delete r.cached
    if (!(r.write > r.in)) delete r.write
    return clean(r)
  }
  const tier = Object.keys(v).map((k) => /^input_cost_per_token_above_(\d+)k_tokens$/.exec(k)?.[1]).find(Boolean)
  const p = rates('')
  if (tier && v[`input_cost_per_token_above_${tier}k_tokens`] > 0) p.over = { tokens: tier * 1000, ...rates(`_above_${tier}k_tokens`) }
  const fast = perM(v.input_cost_per_token_priority) / p.in
  if (fast > 1 && Math.abs(fast - 2) > 0.01) p.fast = Number(fast.toFixed(2))
  return checkPrice(p)
}
const undated = (id) => id.replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')
const key = (p) => [p.in, p.out, p.cached ?? null]
const same = (a, b) => a.in === b.in && a.out === b.out && (a.cached === undefined || b.cached === undefined || a.cached === b.cached)

const say = []
for (const [provider, theirs] of Object.entries(PROVIDERS)) {
  const mine = (ours.providers[provider] ??= {})
  const rows = new Map()
  for (const [name, v] of Object.entries(list)) {
    if (v?.litellm_provider !== theirs || !['chat', 'responses'].includes(v.mode)) continue
    const prefixed = name.startsWith(`${theirs}/`)
    const id = prefixed ? name.slice(theirs.length + 1) : name
    if (SKIP.test(id) || (theirs === 'gemini' && !prefixed) || (rows.has(id) && !prefixed)) continue
    const p = convert(v)
    if (p) rows.set(id, p)
  }
  for (const [id, now] of [...rows].sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))) {
    const old = mine[id]
    const where = `${provider} ${id}`
    if (!old) {
      const plain = undated(id) !== id && (mine[undated(id)] ?? rows.get(undated(id)))
      if (plain && same(plain, now)) continue
      mine[id] = now
      say.push(`new      ${where}: ${key(now)}`)
    } else if (same(old, now)) {
      delete old.list
    } else if (mark) {
      old.list = key(now)
      say.push(`kept     ${where}: ${key(old)}, the list says ${key(now)}`)
    } else if (old.list && String(old.list) === String(key(now))) {
      continue
    } else if (!nearEnough(old, now)) {
      say.push(`refused  ${where}: ${key(old)} → ${key(now)}`)
    } else {
      mine[id] = { ...now, ...(old.fast && !now.fast && { fast: old.fast }), ...(old.offPeak && { offPeak: old.offPeak }) }
      say.push(`changed  ${where}: ${key(old)} → ${key(now)}`)
    }
  }
}

const table = { version: 1, updated: new Date().toISOString().slice(0, 10), providers: {} }
for (const provider of Object.keys(PROVIDERS)) table.providers[provider] = Object.fromEntries(Object.entries(ours.providers[provider]).sort(([a], [b]) => (a < b ? -1 : 1)))
// The app's own checks, on the finished file.
const read = newerPrices(table, { ...table, updated: '2026-01-01' })
if (!read || Object.entries(table.providers).some(([p, models]) => Object.keys(models).some((id) => !checkPrice(models[id], models[id].in === 0) || !read.providers[p][id]))) throw new Error('The finished list does not pass the checks.')

// One model a line, so a change reads as one.
const body = Object.entries(table.providers).map(([p, models]) => `    ${JSON.stringify(p)}: {\n${Object.entries(models).map(([id, v]) => `      ${JSON.stringify(id)}: ${JSON.stringify(v)}`).join(',\n')}\n    }`)
fs.writeFileSync(out, `{\n  "version": 1,\n  "updated": ${JSON.stringify(table.updated)},\n  "providers": {\n${body.join(',\n')}\n  }\n}\n`)
console.log(say.join('\n') || 'nothing changed')
