#!/usr/bin/env node
// A stand-in for a program that speaks ACP version 1 over stdio, for tests and demos. It answers
// from a script and touches nothing. ACP_SIGNED_OUT=<file>: needs a sign-in until <file> exists.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import readline from 'node:readline'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const pace = Number(process.env.ACP_PACE ?? 0)
const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
const gate = process.env.ACP_SIGNED_OUT
const signedIn = () => !gate || fs.existsSync(gate)
const config = { model: 'gemini-3-pro', thought: 'medium', mode: 'default' }
const choice = (value, name) => ({ value, name })
const options = () => [
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: config.model, options: [{ group: 'g', name: 'Gemini', options: [choice('gemini-3-pro', 'Gemini 3 Pro'), choice('gemini-3-flash', 'Gemini 3 Flash')] }] },
  { id: 'thought', name: 'Thinking', category: 'thought_level', type: 'select', currentValue: config.thought, options: [choice('low', 'Low'), choice('medium', 'Medium'), choice('high', 'High')] },
  { id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue: config.mode, options: [choice('default', 'Default'), choice('accept_edits', 'Accept edits'), choice('plan', 'Plan')] },
]
const asks = new Map()
let next = 1000
const ask = (method, params) => new Promise((r) => (asks.set(++next, r), out({ id: next, method, params })))
let cancelled = false
/** What arrived while a turn was running; the turn takes it up. */
const steered = []
let busy = null
let busyIn = ''
let server = null

/** One call to the tool server the client gave, by address or by starting it. */
async function callLent(name, args) {
  const calls = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }]
  if (server.url) {
    let last
    for (const c of calls) {
      const r = await fetch(server.url, { method: 'POST', headers: { 'content-type': 'application/json', ...Object.fromEntries(server.headers.map((h) => [h.name, h.value])) }, body: JSON.stringify(c) })
      if (r.status === 200) last = await r.json()
    }
    return last.result
  }
  const child = spawn(server.command, server.args, { env: { ...process.env, ...Object.fromEntries(server.env.map((e) => [e.name, e.value])) }, stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = readline.createInterface({ input: child.stdout })
  for (const c of calls) child.stdin.write(`${JSON.stringify(c)}\n`)
  for await (const l of lines) {
    const m = JSON.parse(l)
    if (m.id === 2) return (child.kill(), m.result)
  }
}
let count = 0

async function turn(sessionId, prompt) {
  const say = (update) => out({ method: 'session/update', params: { sessionId, update } })
  const speak = async (text) => {
    for (const part of text.match(/.{1,12}/gs)) (say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } }), await wait(pace / 8))
  }
  const text = prompt.map((b) => b.text ?? b.name ?? b.type).join('|')
  if (/tell me everything/.test(text)) return (await speak(JSON.stringify(prompt)), 'end_turn')
  if (/really write/.test(text)) {
    const file = `${process.cwd()}/page.html`
    const oldText = fs.readFileSync(file, 'utf8')
    const newText = oldText.replace('<button></button>', '<button>Save</button>')
    const call = { toolCallId: `w${++next}`, title: 'Edit page.html', kind: 'edit', content: [{ type: 'diff', path: file, oldText, newText }], locations: [{ path: file }] }
    fs.writeFileSync(file, newText)
    fs.writeFileSync(`${process.cwd()}/new.txt`, 'new')
    say({ sessionUpdate: 'tool_call', ...call, status: 'completed' })
    say({ sessionUpdate: 'tool_call', toolCallId: `n${++next}`, title: 'Write new.txt', kind: 'edit', status: 'completed', content: [{ type: 'diff', path: `${process.cwd()}/new.txt`, oldText: null, newText: 'new' }] })
    say({ sessionUpdate: 'usage_update', used: 12000, size: 1000000 })
    say({ sessionUpdate: 'session_info_update', title: 'A labelled button' })
    return (await speak('Written.'), 'end_turn')
  }
  const command = /run this: (.+)/.exec(text)?.[1]
  if (command) {
    const kind = command.startsWith('delete ') ? 'delete' : 'execute'
    const toolCall = { toolCallId: `c${++next}`, title: command, kind, status: 'pending', rawInput: kind === 'execute' ? { command } : {}, ...(kind === 'delete' && { locations: [{ path: `${process.cwd()}/${command.slice(7)}` }] }) }
    say({ sessionUpdate: 'tool_call', ...toolCall })
    const { outcome } = await ask('session/request_permission', { sessionId, toolCall, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] })
    say({ sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: outcome.optionId === 'yes' ? 'completed' : 'failed' })
    return (await speak(`answer: ${outcome.optionId ?? outcome.outcome}, mode: ${config.mode}`), 'end_turn')
  }
  const lent = /use (\w+) with (\{.*\})/.exec(text)
  if (lent) {
    const toolCall = { toolCallId: `t${++next}`, title: `${lent[1]} (nino MCP server)`, kind: 'other', status: 'pending', rawInput: JSON.parse(lent[2]) }
    say({ sessionUpdate: 'tool_call', ...toolCall })
    await ask('session/request_permission', { sessionId, toolCall, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] })
    const got = await callLent(lent[1], JSON.parse(lent[2]))
    say({ sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: got.isError ? 'failed' : 'completed', content: [{ type: 'content', content: got.content[0] }] })
    return (await speak(`It said: ${got.content[0].text}`), 'end_turn')
  }
  if (/steady/.test(text)) {
    say({ sessionUpdate: 'tool_call', toolCallId: 'st', title: 'Build', kind: 'execute', status: 'in_progress', rawInput: { command: 'make' } })
    for (let i = 0; i < 400 && !steered.length && !cancelled; i++) await wait(5)
    say({ sessionUpdate: 'tool_call_update', toolCallId: 'st', status: 'completed' })
    if (cancelled) return 'cancelled'
    return (await speak(`Taken up: ${steered.splice(0).join(', ')}`), 'end_turn')
  }
  if (/echo/.test(text)) return (await speak(text), 'end_turn')
  if (/crash/.test(text)) (process.stderr.write('out of memory\n'), process.exit(3))
  if (/long/.test(text)) {
    say({ sessionUpdate: 'tool_call', toolCallId: 'slow', title: 'Sleep', kind: 'execute', status: 'in_progress', rawInput: { command: 'sleep 60' } })
    while (!cancelled) await wait(5)
    return 'cancelled'
  }
  say({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Look first.' } })
  await speak('I will look at the page first. ')
  say({ sessionUpdate: 'plan', entries: [{ content: 'Read the page', status: 'in_progress', priority: 'high' }, { content: 'Fix the button', status: 'pending', priority: 'high' }] })
  const at = (n) => `${process.cwd()}/${n}`
  // Two at once, ending in the other order.
  say({ sessionUpdate: 'tool_call', toolCallId: 'r1', title: 'Read page.html', kind: 'read', status: 'pending', locations: [{ path: at('page.html') }] })
  say({ sessionUpdate: 'tool_call', toolCallId: 'r2', title: 'Read app.css', kind: 'read', status: 'pending' })
  say({ sessionUpdate: 'tool_call_update', toolCallId: 'r2', locations: [{ path: at('app.css') }], status: 'in_progress' })
  await wait(pace)
  say({ sessionUpdate: 'tool_call_update', toolCallId: 'r2', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'body {}' } }] })
  say({ sessionUpdate: 'tool_call_update', toolCallId: 'r1', status: 'completed' })
  await speak('The button has no label. ')
  const diff = { type: 'diff', path: at('page.html'), oldText: '<button></button>\n', newText: '<button>Save</button>\n' }
  const toolCall = { toolCallId: 'e1', title: 'Edit page.html', kind: 'edit', status: 'pending', content: [diff], locations: [{ path: at('page.html') }] }
  say({ sessionUpdate: 'tool_call', ...toolCall })
  const { outcome } = await ask('session/request_permission', { sessionId, toolCall, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'always', name: 'Always allow edits in this folder', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] })
  if (cancelled || outcome.outcome === 'cancelled') return 'cancelled'
  say({ sessionUpdate: 'tool_call_update', toolCallId: 'e1', status: outcome.optionId === 'no' ? 'failed' : 'completed' })
  await speak(outcome.optionId === 'no' ? 'I left it as it was.' : `Done (${outcome.optionId}).`)
  say({ sessionUpdate: 'plan', entries: [{ content: 'Read the page', status: 'completed', priority: 'high' }, { content: 'Fix the button', status: 'completed', priority: 'high' }] })
  return 'end_turn'
}

const handlers = {
  initialize: () => ({ protocolVersion: Number(process.env.ACP_SPEAKS ?? 1), agentCapabilities: { loadSession: true, promptCapabilities: { image: false, embeddedContext: true }, mcpCapabilities: { http: !process.env.ACP_NO_HTTP }, auth: { logout: {} } }, agentInfo: { name: 'stand-in', version: '1' }, authMethods: [{ id: 'oauth-personal', name: 'Continue with Google' }, { id: 'terminal-login', type: 'terminal', name: 'Log in from the terminal' }] }),
  authenticate: async ({ methodId }) => (await wait(pace), fs.writeFileSync(gate, methodId), {}),
  logout: () => (gate && fs.rmSync(gate, { force: true }), {}),
  'session/new': ({ mcpServers }) => {
    if (!signedIn()) throw { code: -32000, message: 'Authentication required' }
    if (!count || mcpServers?.length) server = mcpServers?.[0] ?? null
    return { sessionId: `s${++count}-${process.pid}`, configOptions: options() }
  },
  'session/load': ({ sessionId, mcpServers }) => {
    server = mcpServers?.[0] ?? null
    if (sessionId === 'gone') throw { code: -32002, message: 'Not found' }
    out({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'an old message' } } } })
    return { configOptions: options() }
  },
  // A second conversation's choices are its own.
  'session/set_config_option': ({ sessionId, configId, value }) => ((!busy || sessionId === busyIn) && (config[configId] = value), { configOptions: options() }),
  'session/prompt': async ({ sessionId, prompt }) => {
    // A second conversation beside the running turn.
    if (busy && sessionId !== busyIn) {
      if (process.env.ACP_NO_SIDE) throw { code: -32603, message: 'Busy' }
      const text = prompt.map((b) => b.text ?? '').join(' ')
      const judging = text.startsWith("You guard a person's files")
      if (judging && process.env.ACP_JUDGE_LOG) fs.appendFileSync(process.env.ACP_JUDGE_LOG, text)
      const asked = text.split('# What the user just wrote').at(-1).trim()
      for (const part of (judging ? (process.env.ACP_JUDGE ?? 'ASK: it may be the only copy') : `On it: ${asked}`).match(/.{1,12}/gs)) (out({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } } } }), await wait(pace / 8))
      return { stopReason: 'end_turn', usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 } }
    }
    if (busy) {
      if (process.env.ACP_NO_STEER) throw { code: -32603, message: 'Busy' }
      return (steered.push(prompt.map((b) => b.text).join(' ')), { stopReason: await busy })
    }
    cancelled = false
    busyIn = sessionId
    busy = turn(sessionId, prompt)
    try {
      return { stopReason: await busy, usage: { inputTokens: 1200, outputTokens: 300, cachedReadTokens: 8000, thoughtTokens: 100, totalTokens: 9600 } }
    } finally {
      busy = null
    }
  },
}

process.stdout.write('starting up\n') // Stray output a client must skip.
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line)
  if (!m.method) return void asks.get(m.id)?.(m.result ?? { outcome: { outcome: 'cancelled' } })
  if (m.method === 'session/cancel') return void (cancelled ||= !busyIn || m.params.sessionId === busyIn)
  try {
    if (!handlers[m.method]) throw { code: -32601, message: 'Unknown method' }
    out({ id: m.id, result: await handlers[m.method](m.params) })
  } catch (e) {
    out({ id: m.id, error: { code: e.code ?? -32603, message: e.message } })
  }
}).on('close', () => process.exit(0))
