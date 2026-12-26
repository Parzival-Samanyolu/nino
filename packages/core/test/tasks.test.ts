import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { newSession, SessionStore, taskBoard, type AutomationRun, type TaskSources } from '../src/index.js'

const now = Date.UTC(2026, 11, 26)
const H = 3_600_000
const chat = (id: string, ago: number, more: Partial<TaskSources['chats'][number]> = {}) => ({ id, title: id, updatedAt: now - ago * H, ...more })
const run = (id: string, more: Partial<AutomationRun> = {}): AutomationRun => ({ id, automationId: 'a', name: `run ${id}`, sessionId: `s-${id}`, trigger: 'schedule', startedAt: now - H, finishedAt: now - H / 2, status: 'done', summary: '', read: true, drafts: [], ...more }) as AutomationRun
const draft = (status: string) => ({ id: status, status }) as AutomationRun['drafts'][number]
const board = (s: Partial<TaskSources>) => taskBoard({ chats: [], running: [], awaiting: [], questions: [], runs: [], now, ...s })
const ids = (b: ReturnType<typeof board>) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, (v as { title: string; state: string }[]).map((x) => `${x.title}:${x.state}`)]))

describe('the Tasks page', () => {
  it('sorts chats of every project by who they wait on', () => {
    const b = board({
      chats: [chat('old', 24 * 8), chat('fixed', 3, { projectId: 'p1' }), chat('asks', 1), chat('ok?', 2), chat('busy', 0), chat('cut', 4, { ended: 'aborted' }), chat('crashed', 5, { ended: 'running' })],
      running: ['busy', 'asks', 'ok?'], awaiting: ['asks', 'ok?'], questions: ['asks'],
    })
    expect(ids(b)).toEqual({ needsYou: ['asks:question', 'ok?:approval'], working: ['busy:working'], done: ['fixed:done', 'cut:stopped', 'crashed:failed'] })
    expect(b.done[0].projectId).toBe('p1')
  })

  it('lists an automation once, under its own name, and its emails while they wait', () => {
    const b = board({
      chats: [chat('s-1', 1), chat('s-2', 1), chat('s-3', 1), chat('mail chat', 2)],
      running: ['s-1'],
      runs: [run('1', { status: 'running', finishedAt: null }), run('2', { drafts: [draft('pending'), draft('sent')] }), run('3', { status: 'failed' }), run('4', { automationId: '', sessionId: 'mail chat', name: 'mail chat', drafts: [draft('pending')] }), run('5', { automationId: '', sessionId: 'mail chat', drafts: [draft('sent')] })],
    })
    expect(ids(b)).toEqual({ needsYou: ['run 2:review', 'mail chat:review'], working: ['run 1:working'], done: ['run 3:failed', 'mail chat:done'] })
    expect(b.needsYou[0]).toMatchObject({ count: 1, runId: '2' })
  })

  it('knows how a saved chat ended, also one saved before this', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-'))
    const store = new SessionStore(dir)
    const s = newSession(dir, { providerId: 'p', modelId: 'm' })
    s.turn = { state: 'error', at: now }
    store.save(s)
    expect(store.list()[0].ended).toBe('error')
    const old = newSession(dir, { providerId: 'p', modelId: 'm' })
    fs.writeFileSync(path.join(dir, `${old.meta.id}.json`), JSON.stringify({ ...old, turn: { state: 'aborted', at: now } }))
    expect(store.list().find((m) => m.id === old.meta.id)?.ended).toBe('aborted')
  })
})
