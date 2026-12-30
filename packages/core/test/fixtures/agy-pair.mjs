#!/usr/bin/env node
// A stand-in for a plan's program (ACP version 1) that plays both parts of a whole job: the one you
// talk to, who hands it over with the app's tools, and the other one, who does it. AGY_LOG: what it was sent.
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
const chats = new Map()
let next = 0
const options = [{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'gemini-3-pro', options: [{ value: 'gemini-3-pro', name: 'Gemini 3 Pro' }] }]

async function tool(chat, name, args) {
  const r = await fetch(chat.server.url, { method: 'POST', headers: { 'content-type': 'application/json', ...Object.fromEntries(chat.server.headers.map((h) => [h.name, h.value])) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: name ? 'tools/call' : 'tools/list', params: name ? { name, arguments: args } : {} }) })
  const { result } = await r.json()
  return name ? result.content[0].text : result.tools.map((t) => t.name)
}

async function turn(id, prompt) {
  const chat = chats.get(id)
  const text = prompt.map((b) => b.text ?? b.resource?.text ?? '').join('\n')
  fs.appendFileSync(process.env.AGY_LOG, `${JSON.stringify({ pid: process.pid, chat: id, tools: await tool(chat), text })}\n`)
  const say = (t) => out({ method: 'session/update', params: { sessionId: id, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } } } })
  const last = prompt.at(-1).text ?? ''
  if (/which you handed over/.test(last)) {
    const seen = await tool(chat, 'review_work', { id: /\(id ([\w-]+)\)/.exec(last)[1] })
    return say(/x\.count/.test(seen) ? 'The cart adds up again.' : `Not right: ${seen}`)
  }
  if (/total is wrong/.test(last)) {
    const made = await tool(chat, 'start_work', { title: 'Fix the cart total', instructions: 'JOB: total() ignores count', project: 'shop', check: 'node cart.test.js' })
    if (!/^Started/.test(made)) return say(made)
    return say('I am on it.')
  }
  if (/JOB|it failed/.test(last)) {
    const file = path.join(chat.cwd, 'cart.js')
    const oldText = fs.readFileSync(file, 'utf8')
    const newText = /it failed/.test(last) ? oldText.replace('x.price,', 'x.price * x.count,') : `// cart\n${oldText}`
    fs.writeFileSync(file, newText)
    out({ method: 'session/update', params: { sessionId: id, update: { sessionUpdate: 'tool_call', toolCallId: `e${++next}`, title: 'Edit cart.js', kind: 'edit', status: 'completed', content: [{ type: 'diff', path: file, oldText, newText }], locations: [{ path: file }] } } })
    return say('Count is used now.')
  }
  say('Noted.')
}

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  if (method === 'initialize') return out({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true }, promptCapabilities: { embeddedContext: true } }, authMethods: [] } })
  if (method === 'session/new' || method === 'session/load') {
    const sessionId = params.sessionId ?? `s-${process.pid}-${++next}`
    chats.set(sessionId, { cwd: params.cwd, server: params.mcpServers[0] })
    return out({ id, result: { sessionId, configOptions: options } })
  }
  if (method === 'session/prompt') return void turn(params.sessionId, params.prompt).then(() => out({ id, result: { stopReason: 'end_turn' } }), (e) => out({ id, error: { code: -32603, message: e.message } }))
  out({ id, result: { configOptions: options } })
})
