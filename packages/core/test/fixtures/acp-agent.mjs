#!/usr/bin/env node
// A stand-in for a program that speaks ACP version 1 over stdio, for tests and demos. It answers
// from a script and touches nothing. ACP_SIGNED_OUT=<file>: needs a sign-in until <file> exists.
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
let count = 0

async function turn(sessionId, prompt) {
  const say = (update) => out({ method: 'session/update', params: { sessionId, update } })
  const speak = async (text) => {
    for (const part of text.match(/.{1,12}/gs)) (say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } }), await wait(pace / 8))
  }
  const text = prompt.map((b) => b.text ?? b.name ?? b.type).join('|')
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
  initialize: () => ({ protocolVersion: Number(process.env.ACP_SPEAKS ?? 1), agentCapabilities: { loadSession: true, promptCapabilities: { image: false } }, agentInfo: { name: 'stand-in', version: '1' }, authMethods: [{ id: 'oauth-personal', name: 'Continue with Google' }, { id: 'terminal-login', type: 'terminal', name: 'Log in from the terminal' }] }),
  authenticate: async ({ methodId }) => (await wait(pace), fs.writeFileSync(gate, methodId), {}),
  'session/new': () => {
    if (!signedIn()) throw { code: -32000, message: 'Authentication required' }
    return { sessionId: `s${++count}-${process.pid}`, configOptions: options() }
  },
  'session/load': ({ sessionId }) => {
    if (sessionId === 'gone') throw { code: -32002, message: 'Not found' }
    out({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'an old message' } } } })
    return { configOptions: options() }
  },
  'session/set_config_option': ({ configId, value }) => ((config[configId] = value), { configOptions: options() }),
  'session/prompt': async ({ sessionId, prompt }) => ((cancelled = false), { stopReason: await turn(sessionId, prompt) }),
}

process.stdout.write('starting up\n') // Stray output a client must skip.
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line)
  if (!m.method) return void asks.get(m.id)?.(m.result ?? { outcome: { outcome: 'cancelled' } })
  if (m.method === 'session/cancel') return void (cancelled = true)
  try {
    if (!handlers[m.method]) throw { code: -32601, message: 'Unknown method' }
    out({ id: m.id, result: await handlers[m.method](m.params) })
  } catch (e) {
    out({ id: m.id, error: { code: e.code ?? -32603, message: e.message } })
  }
}).on('close', () => process.exit(0))
