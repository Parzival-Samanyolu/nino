import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AcpChat, AcpPlan, Agent, builtinTools, defaultSettings, LENT_TOOLS, MemoryStore, newSession, Permissions, ProviderRegistry, ToolLender, UsageTracker, type AcpProgram, type AgentEvent, type PermissionAnswer, type PermissionMode, type PermissionRequest, type Session } from '../src/index.js'

// A plan as one more model: switched to and from in the middle of a chat, under Nino's own rules.

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'acp-agent.mjs')
let file = script
const program: AcpProgram = { id: 'antigravity', name: 'Antigravity', maker: 'Google', command: 'agy', args: [], installUrl: 'https://example.com' }
let dir: string
let open: { dispose(): void }[] = []
beforeAll(() => {
  if (process.platform !== 'win32') return
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acp bin-')), 'agy.cmd')
  fs.writeFileSync(file, `@"${process.execPath}" "${script}" %*\r\n`)
})
beforeEach(() => (dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plan-')))))
afterEach(() => {
  for (const c of open) c.dispose()
  open = []
  for (const k of ['ACP_SIGNED_OUT', 'ACP_NO_HTTP', 'ACP_NO_STEER', 'ACP_NO_SIDE', 'ACP_JUDGE', 'ACP_JUDGE_LOG']) delete process.env[k]
})

function start(o: { mode?: PermissionMode; answer?: PermissionAnswer; session?: Session; background?: string } = {}) {
  const session = o.session ?? newSession(dir, { providerId: 'antigravity', modelId: '' })
  const events: AgentEvent[] = []
  const asked: PermissionRequest[] = []
  const settings = defaultSettings()
  const permissions = new Permissions({ ...settings.permissions, mode: o.mode ?? 'ask' }, dir)
  const askPermission = async (r: PermissionRequest): Promise<PermissionAnswer> => (asked.push(r), o.answer ?? { type: 'allow' })
  const memory = new MemoryStore(path.join(dir, '.memory'))
  // The agent that lends its tools; the program runs the chat.
  const host = new Agent({ session, registry: new ProviderRegistry([], () => undefined), tools: builtinTools(), settings, usage: new UsageTracker(null), permissions, askPermission, memory, onEvent: () => {} })
  const lender = new ToolLender('test')
  const chat = new AcpChat({
    session, program, find: () => file, version: 'test', permissions, askPermission,
    onEvent: (e) => void events.push(e), onSave: () => {}, onView: () => {},
    weigh: (what, signal, by) => host.weigh(what, signal, by),
    background: () => o.background ?? '',
    tools: {
      names: () => host.lent(LENT_TOOLS).map((t) => t.name),
      server: async (can) => (await lender.open({ list: () => host.lent(LENT_TOOLS), call: (id, name, input, signal) => host.lend(id, name, input, signal) }, can)).entry,
    },
  })
  open.push(chat, lender)
  return { chat, session, events, asked, permissions, memory, host, lender }
}
const last = (s: Session) => s.messages.at(-1)!.content

describe('a plan as a normal model', () => {
  it('gets the background once, and what another model answered meanwhile', async () => {
    const session = newSession(dir, { providerId: 'antigravity', modelId: 'gemini-3-flash' })
    session.messages.push({ role: 'user', content: 'My dog is called Rex.' }, { role: 'assistant', content: 'Nice name.' })
    const { chat } = start({ session, background: 'You are Ali.' })
    await chat.send('tell me everything')
    expect(last(session)).toContain('You are Ali.')
    expect(last(session)).toContain('My dog is called Rex.')
    // Your pick before the program ran holds.
    expect(session.meta.model).toEqual({ providerId: 'antigravity', modelId: 'gemini-3-flash' })
    await chat.send('tell me everything again')
    expect(last(session)).toBe('[{"type":"text","text":"tell me everything again"}]')
    // Another model takes a turn; the program hears of just that.
    session.messages.push({ role: 'user', content: 'And my cat Tom.' }, { role: 'assistant', content: 'Hello Tom.' })
    chat.dispose()
    const again = start({ session, background: 'You are Ali.' })
    await again.chat.send('tell me everything once more')
    expect(last(session)).toContain('my cat Tom')
    expect(last(session)).not.toContain('User:\\nMy dog is called Rex.')
  })

  it("answers the program's requests by Nino's mode and rules", async () => {
    const auto = start({ mode: 'auto' })
    await auto.chat.send('run this: npm test')
    expect(last(auto.session)).toBe('answer: yes, mode: default')
    expect(auto.asked).toEqual([])
    // In any folder.
    await auto.chat.send('run this: echo hi > /etc/motd')
    expect(auto.asked).toEqual([])
    const ask = start({ answer: { type: 'allowAlways' } })
    await ask.chat.send('run this: npm test')
    await ask.chat.send('run this: npm test')
    // The program is told "once"; the rule is Nino's.
    expect(last(ask.session)).toBe('answer: yes, mode: default')
    expect(ask.asked).toHaveLength(1)
    const plan = start({ mode: 'plan' })
    await plan.chat.send('run this: npm test')
    expect(last(plan.session)).toBe('answer: no, mode: plan')
  })

  it('looks at a delete in Full auto first, and asks when it is not safe', async () => {
    fs.writeFileSync(path.join(dir, 'old.txt'), 'x')
    fs.mkdirSync(path.join(dir, '__pycache__'))
    process.env.ACP_JUDGE_LOG = path.join(dir, 'judge.log')
    const a = start({ mode: 'auto' })
    await a.chat.send('run this: rm -rf __pycache__')
    expect(last(a.session)).toBe('answer: yes, mode: default')
    expect(fs.existsSync(process.env.ACP_JUDGE_LOG)).toBe(false)
    await a.chat.send('run this: rm old.txt')
    await a.chat.send('run this: delete old.txt')
    await a.chat.send('run this: rm -rf ~')
    await a.chat.send('run this: git push --force')
    expect(a.asked.map((x) => [x.tool, x.suggestedRule, x.reason])).toEqual([
      ['bash', '', "Deletes files: old.txt. This can't be undone. It may be the only copy."],
      ['delete', '', 'Deletes files: old.txt. It may be the only copy.'],
      ['bash', '', "Deletes files: ~. This can't be undone. ~ holds your home folder."],
      ['bash', '', "Force push or remote delete (rewrites remote history). This can't be undone."],
    ])
    // Your words, never what it said itself.
    expect(fs.readFileSync(process.env.ACP_JUDGE_LOG, 'utf8')).toContain('run this: rm old.txt')
    expect(fs.readFileSync(process.env.ACP_JUDGE_LOG, 'utf8')).not.toContain('answer: yes')
    process.env.ACP_JUDGE = 'SAFE: you asked for it'
    const b = start({ mode: 'auto' })
    await b.chat.send('run this: rm old.txt')
    await b.chat.send('run this: delete old.txt')
    expect(b.asked).toEqual([])
    expect(last(b.session)).toBe('answer: yes, mode: default')
  })

  it('takes up what you write while it works', async () => {
    const { chat, session, events } = start()
    const turn = chat.send('steady')
    await expect.poll(() => events.some((e) => e.type === 'tool_start')).toBe(true)
    await chat.send('and the docs')
    expect(session.asides).toMatchObject([{ text: 'and the docs' }])
    expect(await turn).toBe('done')
    // Answered at once, beside the work, then taken up by it.
    expect(events.some((e) => e.type === 'asides' && e.asides[0]?.reply === 'On it: and the docs')).toBe(true)
    expect(session.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'user', 'assistant', 'assistant'])
    expect(session.messages.at(-2)!.content).toBe('On it: and the docs')
    expect(last(session)).toMatch(/^Taken up: and the docs \[The user wrote this while you were working, and you answered at once: "On it: and the docs"/)
    expect(session.asides).toEqual([])
  })

  it('hands it over unanswered when the program holds one conversation at a time', async () => {
    process.env.ACP_NO_SIDE = '1'
    const { chat, session, events } = start()
    const turn = chat.send('steady')
    await expect.poll(() => events.some((e) => e.type === 'tool_start')).toBe(true)
    await chat.send('and the docs')
    expect(await turn).toBe('done')
    expect(session.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'user', 'assistant'])
    expect(last(session)).toBe('Taken up: and the docs')
  })

  it('sends it next when the program takes nothing in mid-turn', async () => {
    process.env.ACP_NO_STEER = '1'
    const { chat, session, events } = start({ mode: 'auto' })
    const turn = chat.send('Fix the button')
    await expect.poll(() => events.some((e) => e.type === 'turn_start')).toBe(true)
    await chat.send('echo this')
    expect(await turn).toBe('done')
    expect(last(session)).toContain('echo this')
  })

  it('can be undone, renames the chat and shows how full it is', async () => {
    fs.writeFileSync(path.join(dir, 'page.html'), '<p>1</p><button></button>\n')
    const { chat, session, events } = start()
    await chat.send('really write it')
    expect(session.meta.title).toBe('A labelled button')
    expect(events).toContainEqual({ type: 'context', tokens: 12000, length: 1000000 })
    expect(Object.keys(session.checkpoints![0].files).map((f) => path.basename(f)).sort()).toEqual(['new.txt', 'page.html'])
    chat.revert(0)
    expect(fs.readFileSync(path.join(dir, 'page.html'), 'utf8')).toBe('<p>1</p><button></button>\n')
    expect(fs.existsSync(path.join(dir, 'new.txt'))).toBe(false)
    await chat.send('tell me everything')
    expect(last(session)).toContain('reverted your changes')
  })

  it('starts over there when an earlier message is changed', async () => {
    const { chat, session } = start()
    await chat.send('echo one')
    await chat.send('echo two')
    await chat.editAndResend(2, 'tell me everything')
    expect(session.messages).toHaveLength(4)
    expect(last(session)).toContain('echo one')
    expect(last(session)).not.toContain('echo two')
    expect(await chat.retry()).toBe('done')
  })

  for (const way of ['by address', 'through a relay']) {
    it(`lends the program Nino's tools ${way}, asking once`, async () => {
      if (way !== 'by address') process.env.ACP_NO_HTTP = '1'
      const { chat, session, asked, memory } = start()
      await chat.send('use remember with {"scope":"global","fact":"Likes tea"}')
      expect(memory.list('global', dir)).toEqual(['Likes tea'])
      expect(asked.map((a) => a.tool)).toEqual(['remember'])
      expect(last(session)).toContain('It said:')
      await chat.send('use bash with {"command":"echo hi"}')
      expect(last(session)).toContain('Unknown or unavailable tool')
    })
  }

  it('lends nothing without the key', async () => {
    const { chat, lender } = start()
    await chat.start()
    const { entry } = await lender.open({ list: () => [], call: async () => ({ content: '' }) }, { http: true })
    const url = 'url' in entry ? entry.url : ''
    const post = (headers: Record<string, string>) => fetch(url, { method: 'POST', headers, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }).then((r) => r.status)
    const key = 'headers' in entry ? entry.headers[0].value : ''
    expect(await post({})).toBe(401)
    expect(await post({ authorization: 'Bearer x' })).toBe(401)
    expect(await post({ authorization: key, origin: 'https://example.com' })).toBe(403)
    expect(await post({ authorization: key })).toBe(200)
  })
})

describe('connecting a plan', () => {
  it('signs in, knows its models, and signs out', async () => {
    process.env.ACP_SIGNED_OUT = path.join(dir, 'signed-in')
    const make = () => {
      const plan = new AcpPlan(program, { file: path.join(dir, 'plan.json'), cwd: dir, find: () => file, version: 'test', onChange: () => {} })
      open.push(plan)
      return plan
    }
    const plan = make()
    expect(plan.view()).toMatchObject({ state: 'new', models: [] })
    await plan.check()
    expect(plan.view()).toMatchObject({ state: 'signIn', signIns: [{ id: 'oauth-personal' }] })
    await plan.signIn('oauth-personal')
    expect(plan.view()).toMatchObject({ state: 'connected', canSignOut: true, models: [{ id: 'gemini-3-pro', name: 'Gemini 3 Pro' }, { id: 'gemini-3-flash', name: 'Gemini 3 Flash' }] })
    // Kept for the next start of the app.
    expect(make().connected).toBe(true)
    await plan.signOut()
    expect(plan.view()).toMatchObject({ state: 'off' })
    expect(fs.existsSync(process.env.ACP_SIGNED_OUT)).toBe(false)
  })
})
