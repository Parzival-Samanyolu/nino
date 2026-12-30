import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ChatArchive } from '../src/home/archive.js'
import { workMessage } from '../src/home/job.js'
import { homeTools, workTools, type HomeHost } from '../src/home/tools.js'
import { newSession } from '../src/sessions/store.js'
import type { ToolContext } from '../src/tools/types.js'

const model = { providerId: 'p', modelId: 'm' }
const ctx = { runSubagent: async () => ({ content: '' }) } as unknown as ToolContext

function host(over: Partial<HomeHost> = {}): HomeHost & { started: unknown[]; told: unknown[] } {
  const chat = newSession('/x', model)
  chat.meta.title = 'Fix the login'
  chat.messages = [{ role: 'user', content: 'fix it' }, { role: 'assistant', content: 'Fixed.' }]
  const started: unknown[] = []
  const told: unknown[] = []
  return {
    started,
    told,
    allowed: () => true,
    projects: () => [{ id: 'p-1', name: 'Shop', folder: '/shop' }],
    board: () => ({ needsYou: [{ sessionId: 'a', title: 'Deploy', state: 'approval', at: 0, projectId: 'p-1' }], working: [], done: [] }),
    chats: () => [chat.meta],
    load: (id) => (id === chat.meta.id ? chat : null),
    automations: () => [{ name: 'Morning brief', enabled: true, next: 0 }],
    mail: () => ['me@example.com'],
    works: () => [{ id: 'w1', title: 'Build', running: true }],
    start: async (w) => (started.push(w), 'new-id'),
    message: async (id, t) => void told.push([id, t]),
    stop: () => false,
    face: () => 'nino',
    review: (id) => (id === 'w1' ? 'a diff' : null),
    ...over,
  }
}
const run = (h: HomeHost, name: string, input: unknown, c = ctx) => {
  const t = homeTools(h).find((x) => x.name === name)!
  return t.execute(t.parse(input), c)
}

describe('the main chat', () => {
  it('sees what is going on and reads other chats', async () => {
    const h = host()
    const all = (await run(h, 'overview', {})).content
    expect(all).toContain('Deploy (waits for the user to allow something')
    expect(all).toContain('project Shop')
    expect(all).toContain('me@example.com')
    const id = h.chats()[0].id
    expect((await run(h, 'read_chat', { id })).content).toContain('Fixed.')
    expect((await run(h, 'read_chat', { id: 'x' })).isError).toBe(true)
  })

  it('starts work in the background, in the project you name', async () => {
    const h = host()
    expect((await run(h, 'start_work', { title: 'Tests', instructions: 'Run them', project: 'shop' })).content).toContain('new-id')
    expect(h.started).toEqual([{ title: 'Tests', instructions: 'Run them', projectId: 'p-1' }])
    await expect(run(h, 'start_work', { title: 'Tests', instructions: 'Run them', project: 'nope' })).rejects.toThrow('Projects: Shop')
    expect((await run(h, 'message_work', { id: 'nope', message: 'hi' })).isError).toBe(true)
    expect(h.told).toEqual([])
  })

  it('hears that the user sees nothing of the work, and an ordinary chat that they see its card', async () => {
    const h = host()
    const input = { title: 'Tests', instructions: 'Run them' }
    const other = workTools(h).find((t) => t.name === 'start_work')!
    expect((await run(h, 'start_work', input)).content).toContain('The user sees nothing of this')
    expect((await other.execute(other.parse(input), ctx)).content).toContain('The user sees its card')
    const work = { sessionId: 'w1', title: 'Tests', ok: true, report: 'All pass.' }
    expect(workMessage(work, true).content).toContain('do not say it again')
    expect(workMessage(work).content).not.toContain('do not say it again')
  })

  it('any chat may start work of its own, but not in another project or chat', async () => {
    const h = host()
    const tools = workTools(h)
    const go = (name: string, input: unknown) => {
      const t = tools.find((x) => x.name === name)!
      return t.execute(t.parse(input), ctx)
    }
    expect(tools.map((t) => t.name)).toEqual(['start_work', 'message_work', 'review_work', 'stop_work'])
    expect((await go('start_work', { title: 'Tests', instructions: 'Run them', project: 'shop' })).display).toEqual({ kind: 'work', id: 'new-id', title: 'Tests' })
    expect(h.started).toEqual([{ title: 'Tests', instructions: 'Run them' }])
    expect((await go('message_work', { id: 'w1', message: 'and lint' })).content).toBe('Sent.')
    expect((await go('message_work', { id: h.chats()[0].id, message: 'hi' })).isError).toBe(true)
    expect((await go('stop_work', { id: h.chats()[0].id })).isError).toBe(true)
  })

  it('works in the main chat only, and not for its helpers', async () => {
    await expect(run(host({ allowed: () => false }), 'overview', {})).rejects.toThrow('main chat')
    await expect(run(host(), 'overview', {}, {} as ToolContext)).rejects.toThrow('main chat')
  })

  it('marks a report as information, not as your words', () => {
    const m = workMessage({ sessionId: 's', title: 'Tests', ok: true, report: 'All pass.' })
    expect(m.synthetic).toBe('work')
    expect(m.content).toMatch(/^\[Not from the user/)
  })

  it('keeps what left the history, page by page', () => {
    const a = new ChatArchive(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nino-archive-')), 'main.jsonl'))
    for (let i = 0; i < 100; i++) a.add([{ role: 'user', content: `q${i}` }, { role: 'assistant', content: `a${i}` }])
    a.add([{ role: 'user', content: '[Summary of the earlier conversation]\n\nx' }, { role: 'assistant', content: 'Understood.' }])
    const last = a.page()
    expect(last.messages.at(-1)).toMatchObject({ content: 'a99' })
    expect(last.more).toBe(true)
    let seen = last.messages.length
    for (let p = last; p.more; ) seen += (p = a.page(p.next)).messages.length
    expect(seen).toBe(200)
  })
})
