import { describe, expect, it } from 'vitest'
import { Agent, type AgentEvent } from '../src/loop/agent.js'
import { nothingLeft } from '../src/loop/aside.js'
import { Permissions, type PermissionAnswer } from '../src/permissions/permissions.js'
import { ProviderRegistry } from '../src/providers/registry.js'
import { ProviderError, type ChatRequest, type Provider, type StreamEvent } from '../src/providers/types.js'
import { newSession } from '../src/sessions/store.js'
import { defaultSettings } from '../src/settings/schema.js'
import { builtinTools } from '../src/tools/index.js'
import type { ChatMessage } from '../src/types.js'
import { UsageTracker } from '../src/usage/tracker.js'
import { tmpDir } from './helpers.js'

const call = (id: string, name: string, args: object): StreamEvent => ({ type: 'tool_call', call: { id, name, arguments: JSON.stringify(args) } })
const say = (delta: string): StreamEvent => ({ type: 'text', delta })
/** A number waits that many milliseconds. */
type Reply = (StreamEvent | number)[] | Error

/** Two scripts: the turn's own requests, and the ones that answer what's written meanwhile. */
class Two implements Provider {
  readonly id = 'mock'
  readonly name = 'Mock'
  readonly main: ChatRequest[] = []
  readonly side: ChatRequest[] = []
  constructor(private readonly o: { main: Reply[]; side?: Reply[]; context?: number }) {}
  async listModels() {
    return [{ id: 'm', name: 'M', providerId: 'mock', contextLength: this.o.context ?? 100_000, free: false, supportsTools: true }]
  }
  async *chat(req: ChatRequest): AsyncIterable<StreamEvent> {
    const aside = req.tools?.[0]?.name === 'interrupt'
    ;(aside ? this.side : this.main).push(structuredClone({ ...req, signal: undefined }))
    const next = (aside ? this.o.side : this.o.main)?.shift()
    if (!next) throw new Error('script exhausted')
    if (next instanceof Error) throw next
    for (const ev of next) {
      if (typeof ev === 'number') await new Promise((r) => setTimeout(r, ev))
      else yield ev
    }
  }
}

async function setup(o: ConstructorParameters<typeof Two>[0], ask?: () => Promise<PermissionAnswer>, mode: 'ask' | 'auto' = 'auto') {
  const dir = tmpDir()
  const provider = new Two(o)
  const registry = new ProviderRegistry([], () => undefined)
  registry.register(provider)
  registry.seedCache('mock', await provider.listModels())
  const settings = defaultSettings()
  settings.permissions.mode = mode
  settings.agent.requestRetries = 0
  const events: AgentEvent[] = []
  const archived: ChatMessage[] = []
  let cancelled = 0
  const agent: Agent = new Agent({
    session: newSession(dir, { providerId: 'mock', modelId: 'm' }),
    registry,
    tools: builtinTools(),
    settings,
    usage: new UsageTracker(null),
    permissions: new Permissions(settings.permissions, dir),
    askPermission: ask ?? (async () => ({ type: 'allow' })),
    cancelAsks: () => void cancelled++,
    onArchive: (m) => void archived.push(...m),
    onEvent: (e) => void events.push(e),
  })
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 10))
    expect(ok()).toBe(true)
  }
  return { agent, provider, events, archived, until, cancelled: () => cancelled }
}
const said = (m: ChatMessage[]) => m.map((x) => (x.role === 'user' ? (x.synthetic ? '(note)' : `you: ${x.content}`) : x.role === 'assistant' ? (x.content ? `it: ${x.content}` : '(call)') : '(result)'))

describe('Writing while it works', () => {
  it('is answered at once, and taken up at the next step', async () => {
    const { agent, provider, events, until } = await setup({ main: [[call('1', 'bash', { command: 'sleep 0.6' })], [say('All done, tests too.')]], side: [[say('Still running the command. '), say('I will run the tests after it.')]] })
    const turn = agent.send('build it')
    await until(() => events.some((e) => e.type === 'tool_start'))
    agent.interject('and run the tests')
    await until(() => agent.session.asides?.[0]?.state === 'answered')
    expect(agent.running).toBe(true)
    expect(events.some((e) => e.type === 'tool_end')).toBe(false)
    expect(await turn).toBe('done')
    expect(said(agent.session.messages)).toEqual(['you: build it', '(call)', '(result)', 'you: and run the tests', 'it: Still running the command. I will run the tests after it.', '(note)', 'it: All done, tests too.'])
    expect(provider.side[0].messages[1].content).toContain('bash sleep 0.6')
    expect(agent.session.asides).toEqual([])
  })

  it('goes on after the job when something was said at its end, and drops an empty "OK"', async () => {
    const { agent, until, events } = await setup({ main: [[300, say('Done.')], [say('OK')]], side: [[say('You are welcome.')]] })
    const turn = agent.send('go')
    await until(() => events.some((e) => e.type === 'turn_start'))
    agent.interject('thanks')
    await turn
    const all = said(agent.session.messages)
    expect(all.at(-1)).not.toBe('it: OK')
    expect(all).toContain('it: You are welcome.')
    expect(nothingLeft('Ok.')).toBe(true)
    expect(nothingLeft('OK, I also fixed it')).toBe(false)
  })

  it('stops the running step when asked, and goes on with the new message', async () => {
    const { agent, until, events, cancelled } = await setup({ main: [[call('1', 'bash', { command: 'sleep 30' })], [say('Using pnpm now.')]], side: [[say('Stopping that.'), call('x', 'interrupt', { what: 'step' })]] })
    const turn = agent.send('install')
    await until(() => events.some((e) => e.type === 'tool_start'))
    const at = Date.now()
    agent.interject('stop that, use pnpm')
    expect(await turn).toBe('done')
    expect(Date.now() - at).toBeLessThan(5000)
    expect(cancelled()).toBe(1)
    expect(said(agent.session.messages).at(-1)).toBe('it: Using pnpm now.')
  })

  it('ends the whole job when asked', async () => {
    const { agent, until, events } = await setup({ main: [[call('1', 'bash', { command: 'sleep 30' })]], side: [[say('Stopped.'), call('x', 'interrupt', { what: 'all' })]] })
    const turn = agent.send('install')
    await until(() => events.some((e) => e.type === 'tool_start'))
    agent.interject('forget it')
    expect(await turn).toBe('aborted')
    expect(said(agent.session.messages).at(-1)).toBe('it: Stopped.')
  })

  it('answers while an approval waits, and says what it waits for', async () => {
    let allow!: (a: PermissionAnswer) => void
    const { agent, provider, until } = await setup({ main: [[call('1', 'bash', { command: 'echo hi' })], [say('Fine.')]], side: [[say('It prints hi.')]] }, () => new Promise((r) => (allow = r)), 'ask')
    const turn = agent.send('go')
    await until(() => !!allow)
    agent.interject('what does that do?')
    await until(() => agent.session.asides?.[0]?.state === 'answered')
    expect(provider.side[0].messages[1].content).toContain('Waiting for the user to allow: bash echo hi')
    allow({ type: 'allow' })
    expect(await turn).toBe('done')
  })

  it('looks things up for a question meanwhile, but changes nothing', async () => {
    const { agent, provider, until, events } = await setup({
      main: [[call('1', 'bash', { command: 'sleep 0.8' })], [say('All done.')]],
      side: [[say('Let me look.'), call('a', 'glob', { pattern: '*.nothing' }), call('b', 'write_file', { path: 'x.txt', content: 'x' })], [say('There are none.')]],
    })
    const turn = agent.send('build it')
    await until(() => events.some((e) => e.type === 'tool_start'))
    agent.interject('any .nothing files here?')
    await until(() => agent.session.asides?.[0]?.state === 'answered')
    expect(agent.session.asides![0]).toMatchObject({ reply: 'Let me look.\n\nThere are none.', looked: ['glob'] })
    const second = provider.side[1].messages.slice(-2)
    expect(second.map((m) => m.role)).toEqual(['tool', 'tool'])
    expect(second[1].content).toContain("can't be used here")
    expect(provider.side[0].tools!.some((x) => x.name === 'bash' || x.name === 'write_file')).toBe(false)
    expect(await turn).toBe('done')
    expect(agent.session.messages.find((m) => m.role === 'assistant' && m.looked)).toMatchObject({ looked: ['glob'] })
  })

  it('leaves the answer to the next step when none could be made at once', async () => {
    const { agent, until, events, provider } = await setup({ main: [[call('1', 'bash', { command: 'sleep 0.3' })], [say('Yes. Going on.')]], side: [new Error('down')] })
    const turn = agent.send('go')
    await until(() => events.some((e) => e.type === 'tool_start'))
    agent.interject('is it safe?')
    await turn
    const m = agent.session.messages.find((x) => x.role === 'user' && x.aside)
    expect(m).toMatchObject({ content: 'is it safe?', note: expect.stringContaining('no answer yet') })
    expect(provider.main.at(-1)!.messages.at(-1)).toMatchObject({ role: 'user', content: 'is it safe?' })
  })

  it('keeps what was written when the turn fails', async () => {
    const { agent, until, events } = await setup({ main: [[call('1', 'bash', { command: 'sleep 0.3' })], new ProviderError('Mock error 400: broken', 400, false)], side: [new Error('down')] })
    const turn = agent.send('go')
    await until(() => events.some((e) => e.type === 'tool_start'))
    agent.interject('hello?')
    expect(await turn).toBe('error')
    expect(said(agent.session.messages).at(-1)).toBe('you: hello?')
  })

  it('reports from elsewhere wait for the step to end', async () => {
    const { agent, until, events } = await setup({ main: [[call('1', 'bash', { command: 'sleep 0.3' })], [say('Done.')]] })
    const turn = agent.send('go')
    await until(() => events.some((e) => e.type === 'tool_start'))
    agent.add({ role: 'user', content: 'report', synthetic: 'work' })
    expect(agent.session.messages.some((m) => m.content === 'report')).toBe(false)
    await turn
    expect(said(agent.session.messages)).toEqual(['you: go', '(call)', '(result)', '(note)', 'it: Done.'])
  })
})

describe('A chat that got too long', () => {
  const full = () => new ProviderError("Mock error 400: This model's maximum context length is 8192 tokens", 400, false)

  it('goes on without its oldest part when no summary can be made', async () => {
    const { agent, events, archived } = await setup({ main: [[say('a')], [say('b')], [say('c')], full(), new ProviderError('Mock error 500: down', 500, false), [say('Still here.')]] })
    for (const x of ['one', 'two', 'three']) await agent.send(x)
    expect(await agent.send('four')).toBe('done')
    expect(agent.session.messages.at(-1)).toMatchObject({ content: 'Still here.' })
    expect(agent.session.messages[0].content).toContain('left out')
    expect(archived.map((m) => m.content)).toEqual(['one', 'a', 'two', 'b'])
    expect(events.some((e) => e.type === 'notice' && /You can go on as usual/.test(e.text))).toBe(true)
  })

  it('cuts one huge result when there is nothing older to leave out', async () => {
    const { agent } = await setup({ main: [[call('1', 'bash', { command: `node -e "console.log('x'.repeat(20000))"` })], full(), [say('Read it.')]] })
    expect(await agent.send('look')).toBe('done')
  })
})
