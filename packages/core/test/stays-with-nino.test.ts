import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AppController as Controller } from '../../../apps/desktop/src/main/controller.js'
import type { AppState, UiEvent } from '../../../apps/desktop/src/shared/ipc.js'
import { ScheduleSchema } from '../src/index.js'
import { tmpDir } from './helpers.js'

// The app's own controller, with a stand-in for Electron and for the model: what you say to Nino
// stays with Nino, and nothing but you changes which chat the window shows.

vi.mock('electron', () => ({
  app: { getPath: () => '', getLocale: () => 'en', getPreferredSystemLanguages: () => ['en'], getAppPath: () => '', isPackaged: false },
  Menu: {},
  shell: {},
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
}))

type Reply = { say?: string; call?: [string, unknown]; wait?: Promise<void> }
let answer: (ask: string, results: number) => Reply
let server: http.Server
let dir: string
let nino: Controller
let events: UiEvent[]
/** What the model was asked, with everything around it. */
let asked: { ask: string; system: string; all: string }[]

const chunk = (delta: unknown, finish_reason: string | null = null) => `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'm', choices: [{ index: 0, delta, finish_reason }] })}\n\n`

async function start(settings: Record<string, unknown> = {}) {
  const shop = path.join(dir, 'shop')
  fs.mkdirSync(shop, { recursive: true })
  const data = path.join(dir, 'data')
  fs.mkdirSync(data, { recursive: true })
  fs.writeFileSync(
    path.join(data, 'settings.json'),
    JSON.stringify({
      app: { onboarded: true, layoutChosen: true, projectsMade: true },
      projects: [{ id: 'shop', name: 'Shop', folder: shop }],
      providers: [{ id: 'mock', name: 'Mock', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requiresKey: false }],
      models: { default: { providerId: 'mock', modelId: 'm' } },
      memory: { autoReview: false },
      ...settings,
    }),
  )
  const { AppController } = await import('../../../apps/desktop/src/main/controller.js')
  events = []
  nino = new AppController(data, '0.0.0', (e) => events.push(e))
  await nino.restoreWorkspace()
}

const until = async (what: string, fn: () => boolean) => {
  for (const end = Date.now() + 8000; !fn(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`Waited too long for ${what}`)
}
const text = (s: AppState) => JSON.stringify(s.session?.messages)

beforeEach(async () => {
  dir = fs.realpathSync(tmpDir())
  asked = []
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', async () => {
      if (req.method !== 'POST') return res.end('{"data":[{"id":"m"}]}')
      const { messages, tools } = JSON.parse(body) as { messages: { role: string; content: unknown }[]; tools?: unknown[] }
      const last = messages.findLastIndex((m) => m.role === 'user')
      if (tools?.length) asked.push({ ask: JSON.stringify(messages[last]?.content), system: JSON.stringify(messages.filter((m) => m.role === 'system')), all: body })
      const r = tools?.length ? answer(String(messages[last]?.content), messages.slice(last).filter((m) => m.role === 'tool').length) : { say: 'A title' }
      await r.wait
      res.setHeader('content-type', 'text/event-stream')
      if (r.call) res.write(chunk({ tool_calls: [{ index: 0, id: `c${Date.now()}`, type: 'function', function: { name: r.call[0], arguments: JSON.stringify(r.call[1]) } }] }))
      else res.write(chunk({ content: r.say }))
      res.end(`${chunk({}, r.call ? 'tool_calls' : 'stop')}data: [DONE]\n\n`)
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
})

afterEach(async () => {
  await nino?.dispose()
  server.closeAllConnections()
  server.close()
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

it('keeps what you say in the quick entry box with Nino, unless you pick a project', async () => {
  answer = () => ({ say: 'Hello from Nino.' })
  await start()
  const main = nino.mainChatId
  expect(nino.shownId).toBe(main)
  // In another chat meanwhile: the box doesn't take the window along.
  const other = (await nino.newProjectChat('shop')).session!.meta.id
  for (const say of [() => nino.askMain('hi'), () => nino.quickStart('hi again', '')]) {
    expect(await say()).toBeNull()
    expect(nino.shownId).toBe(other)
  }
  await until('the answers', () => !nino.state().runningSessions.length)
  expect(events.some((e) => e.type === 'state' && e.show)).toBe(false)
  const state = await nino.openMain()
  expect(text(state)).toContain('hi again')
  expect(state.looseChats).toEqual([])
  // With a project it's a chat there, and it is shown.
  expect(await nino.quickStart('fix the cart', 'shop')).toBeNull()
  expect(nino.shownId).not.toBe(main)
  expect(nino.state().projectId).toBe('shop')
  expect(events.some((e) => e.type === 'state' && e.show)).toBe(true)
  await until('that answer', () => !nino.state().runningSessions.length)
})

for (const where of ['the main chat', 'a project chat'] as const) {
  it(`shows a helper's work, question and result in ${where}, and nowhere else`, async () => {
    let go = () => {}
    const held = new Promise<void>((r) => (go = r))
    answer = (ask, n) => {
      if (/which you handed over/.test(ask)) return { say: 'Noted.' }
      if (/tidy it up/.test(ask)) return n ? { say: 'Started.' } : { call: ['start_work', { title: 'Tidy the shop', instructions: 'HELPER: write done.txt' }] }
      if (/HELPER/.test(ask)) return n ? { say: 'The shop is tidy.', wait: held } : { call: ['write_file', { path: 'done.txt', content: 'x' }] }
      return { say: 'Noted.' }
    }
    await start()
    if (where === 'a project chat') await nino.newProjectChat('shop')
    const chat = nino.shownId!
    await nino.sendMessage('tidy it up')
    // It asks here, and you can go on talking.
    await until('its question', () => events.some((e) => e.type === 'permission'))
    const ask = events.find((e) => e.type === 'permission')!
    expect(nino.shownId).toBe(chat)
    const [work] = nino.state().works
    expect(work).toMatchObject({ chat, title: 'Tidy the shop' })
    expect(ask).toMatchObject({ sessionId: work.id })
    await nino.sendMessage('how are you?')
    expect(text(nino.state())).toContain('Noted.')
    // Asking for the job itself, from Tasks, a notification or the menu bar, leads to this chat.
    expect((await nino.openSession(work.id)).session!.meta.id).toBe(chat)
    if (ask.type === 'permission') nino.respond(work.id, ask.request.callId, { type: 'allow' })
    await until('the file', () => fs.readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith('done.txt')))
    expect(nino.readWork(work.id)!.messages.length).toBeGreaterThan(1)
    go()
    await until('its report', () => text(nino.state()).includes('The shop is tidy.'))
    expect(nino.shownId).toBe(chat)
    // In the main chat it stays with her: she looks it over and tells it herself.
    const report = nino.state().session!.messages.findLast((m) => m.role === 'user' && m.work)!
    expect(report).toMatchObject({ work: { sessionId: work.id, ok: true, report: 'The shop is tidy.', files: 1 } })
    expect((report as { work: { quiet?: boolean } }).work.quiet).toBe(where === 'the main chat' ? true : undefined)
    expect(/The user knows nothing of this yet/.test(String(report.content))).toBe(where === 'the main chat')
    await until('her word on it', () => !nino.state().runningSessions.length)
    expect(nino.state().session!.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'Noted.' })
    const lists = nino.state()
    expect([...lists.projects.flatMap((p) => p.sessions), ...lists.looseChats].map((s) => s.id)).not.toContain(work.id)
    expect(events.some((e) => e.type === 'state' && (e.show || e.state.session?.meta.id !== chat) && events.indexOf(e) > events.indexOf(ask))).toBe(false)
  })
}

it('tells a job who it works for, and says nothing when you stop it', async () => {
  const held = new Promise<void>(() => {})
  answer = (ask, n) => (/tidy it up/.test(ask) ? (n ? { say: 'On it.' } : { call: ['start_work', { title: 'Tidy the shop', instructions: 'HELPER: tidy' }] }) : /HELPER/.test(ask) ? { say: 'Never said.', wait: held } : { say: 'Noted.' })
  await start()
  await nino.sendMessage('tidy it up')
  await until('the job', () => asked.some((x) => /HELPER/.test(x.ask)))
  expect(asked.find((x) => /HELPER/.test(x.ask))!.system).toContain('Nino talks with the user, planned this job and handed it to you.')
  expect(asked.find((x) => /tidy it up/.test(x.ask))!.system).toContain('never speak of a job')
  const [work] = nino.state().works
  nino.endWork(work.id)
  await until('the stop', () => !nino.state().runningSessions.length)
  const said = nino.state().session!.messages
  expect(said.some((m) => m.role === 'user' && m.work)).toBe(false)
  // She learns it with your next message.
  await nino.sendMessage('and now?')
  await until('her answer', () => text(nino.state()).includes('Noted.'))
  expect(asked.at(-1)!.all).toContain('The user stopped the work \\"Tidy the shop\\"')
})

it('keeps quiet about a job that closing the app cut off, as it is picked up again', async () => {
  const held = new Promise<void>(() => {})
  answer = (ask, n) => (/tidy it up/.test(ask) ? (n ? { say: 'On it.' } : { call: ['start_work', { title: 'Tidy the shop', instructions: 'HELPER: tidy' }] }) : { say: 'Never said.', wait: held })
  await start()
  await nino.sendMessage('tidy it up')
  await until('the job', () => asked.some((x) => /HELPER/.test(x.ask)))
  await nino.dispose()
  await start()
  expect((await nino.openMain()).session!.messages.some((m) => m.role === 'user' && m.work)).toBe(false)
  await nino.pickUp()
  await until('the job again', () => nino.state().runningSessions.length > 0)
  expect(nino.state().works[0]).toMatchObject({ title: 'Tidy the shop' })
  // One that was cut off long ago isn't: she says how it ended.
  await nino.dispose()
  const sessions = path.join(dir, 'data', 'sessions')
  for (const f of fs.readdirSync(sessions)) {
    const s = JSON.parse(fs.readFileSync(path.join(sessions, f), 'utf8'))
    if (s.meta.work) fs.writeFileSync(path.join(sessions, f), JSON.stringify({ ...s, meta: { ...s.meta, updatedAt: Date.now() - 30 * 86_400_000 } }))
  }
  await start()
  await nino.pickUp()
  const last = (await nino.openMain()).session!.messages.at(-1)
  expect(last).toMatchObject({ role: 'user', work: { title: 'Tidy the shop', ok: false } })
  expect(JSON.stringify(last)).toContain('The app was closed before I was done.')
})

it('runs an automation in the main chat while another chat stays on screen', async () => {
  let go = () => {}
  const held = new Promise<void>((r) => (go = r))
  answer = (ask) => (/LOOK/.test(ask) ? { say: 'Two letters came.', wait: held } : { say: 'Noted.' })
  await start({ schedules: [ScheduleSchema.parse({ id: 'post', name: 'Post', cwd: dir, prompt: 'LOOK at the post', when: { kind: 'daily', time: '09:00' }, after: { chat: true } })] })
  const other = (await nino.newProjectChat('shop')).session!.meta.id
  nino.runScheduleNow('post')
  await until('the run', () => nino.state().works.length === 1)
  const [run] = nino.state().works
  expect(run).toMatchObject({ chat: nino.mainChatId, title: 'Post', run: true })
  expect(nino.shownId).toBe(other)
  go()
  await until('its result', () => nino.state().main.unread)
  expect(nino.shownId).toBe(other)
  expect(nino.state().works).toEqual([])
  expect(text(await nino.openMain())).toContain('Two letters came.')
})

it('keeps jobs that older versions put in chats of their own', async () => {
  answer = () => ({ say: 'Noted.' })
  const sessions = path.join(dir, 'data', 'sessions')
  fs.mkdirSync(sessions, { recursive: true })
  const meta = { id: 'old-job', title: 'Tidy the web app', cwd: dir, model: { providerId: 'mock', modelId: 'm' }, createdAt: Date.now() - 1000, updatedAt: Date.now() - 500, fromMain: true, ended: 'done' }
  fs.writeFileSync(path.join(sessions, 'old-job.json'), JSON.stringify({ meta, messages: [{ role: 'user', content: 'Tidy it' }, { role: 'assistant', content: 'It is tidy.' }], todos: [] }))
  await start()
  const state = nino.state()
  expect([...state.projects.flatMap((p) => p.sessions), ...state.looseChats].map((s) => s.id)).toContain('old-job')
  // Its card in the main chat reads it there.
  expect(nino.readWork('old-job')!.messages).toHaveLength(2)
  expect(nino.shownId).toBe(nino.mainChatId)
})
