import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AcpChat, ACP_PROGRAMS, acpProgram, findProgram, TERMINAL_PROGRAMS, newSession, type AcpProgram, type AgentEvent, type PermissionAnswer, type PermissionRequest, type Session } from '../src/index.js'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'acp-agent.mjs')
/** Windows starts no .mjs by itself: there it's a command file, as npm makes them, in a folder with a space. */
let file = script
const program: AcpProgram = { id: 'antigravity', name: 'Antigravity', maker: 'Google', command: 'agy', args: [], installUrl: 'https://example.com' }

let dir: string
let chats: AcpChat[] = []
beforeAll(() => {
  if (process.platform !== 'win32') return
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acp bin-')), 'agy.cmd')
  fs.writeFileSync(file, `@"${process.execPath}" "${script}" %*\r\n`)
})
beforeEach(() => (dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'acp-')))))
afterEach(() => {
  for (const c of chats) c.dispose()
  chats = []
  delete process.env.ACP_SIGNED_OUT
  delete process.env.ACP_SPEAKS
})

function open(answer: (r: PermissionRequest) => PermissionAnswer | Promise<PermissionAnswer> = () => ({ type: 'allow' }), session: Session = newSession(dir, { providerId: 'antigravity', modelId: '' }), find: () => string | null = () => file) {
  const events: AgentEvent[] = []
  /** Whether the chat counted as running at each event. */
  const running: [string, boolean][] = []
  const asked: PermissionRequest[] = []
  const used: unknown[][] = []
  // What the window would hold after these events (App's reducer).
  const shown: Session['messages'] = [...session.messages]
  const chat = new AcpChat({
    session, program, find, version: 'test',
    onEvent: (e) => {
      events.push(e)
      running.push([e.type, chat.running])
      if (e.type === 'message') shown.splice(e.index, shown.length, e.message)
    },
    onSave: () => {}, onView: () => {},
    askPermission: async (r) => (asked.push(r), answer(r)),
    onUsage: (...u) => used.push(u),
  })
  chats.push(chat)
  return { chat, session, events, asked, shown, running, used }
}
const kinds = (s: Session) => s.messages.map((m) => (m.role === 'assistant' ? `assistant:${(m.toolCalls ?? []).map((c) => c.name).join('+')}` : m.role))

describe('a chat run by another program (ACP)', () => {
  it('turns a turn into the same messages, cards and plan as any chat', async () => {
    const { chat, session, events, asked, shown } = open()
    await chat.send('Fix the button')
    expect(kinds(session)).toEqual(['user', 'assistant:read_file+read_file', 'tool', 'tool', 'assistant:edit_file', 'tool', 'assistant:'])
    expect(shown).toEqual(session.messages)
    const [, read, , , , , last] = session.messages
    expect(read).toMatchObject({ content: 'I will look at the page first. ', reasoning: 'Look first.' })
    // The second call's file came later, in an update.
    expect(read.role === 'assistant' && read.toolCalls!.map((c) => path.basename(JSON.parse(c.arguments).path))).toEqual(['page.html', 'app.css'])
    expect(last).toMatchObject({ content: 'Done (yes).' })
    expect(session.displays?.e1).toMatchObject({ kind: 'diff', added: 1, removed: 1 })
    expect(session.todos.map((t) => t.status)).toEqual(['completed', 'completed'])
    expect(asked[0]).toMatchObject({ by: 'Antigravity', tool: 'edit_file', subject: 'page.html', suggestedRule: 'Always allow edits in this folder', input: { new_string: '<button>Save</button>\n' } })
    expect(events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
    expect(session.meta).toMatchObject({ title: 'Fix the button', acp: { program: 'antigravity' }, model: { providerId: 'antigravity', modelId: 'gemini-3-pro' } })
  })

  it('passes on the tokens the program reports, once a turn', async () => {
    const { chat, used } = open()
    await chat.send('echo')
    const turn = ['gemini-3-pro', { promptTokens: 9200, completionTokens: 400, cachedTokens: 8000 }]
    expect(used).toEqual([turn])
    // What's written meanwhile goes into the same turn, whose answer doesn't count twice.
    const busy = chat.send('steady')
    await new Promise((r) => setTimeout(r, 100))
    await chat.send('one more thing')
    await busy
    // The reply beside the work is counted too.
    expect(used).toEqual([turn, ['gemini-3-pro', { promptTokens: 100, completionTokens: 10 }], turn])
  })

  it('counts as running from its first event until its last', async () => {
    const { chat, running } = open()
    await chat.send('echo')
    expect(running.at(-1)).toEqual(['turn_end', false])
    expect(running.slice(0, -1).every(([, on]) => on)).toBe(true)
  })

  it('answers approvals with exactly what you chose', async () => {
    const always = open(() => ({ type: 'allowAlways' }))
    await always.chat.send('Fix it')
    expect(always.session.messages.at(-1)).toMatchObject({ content: 'Done (always).' })
    const no = open(() => ({ type: 'deny' }))
    await no.chat.send('Fix it')
    expect(no.session.messages.at(-1)).toMatchObject({ content: 'I left it as it was.' })
    expect(no.session.denied).toEqual(['e1'])
    expect(no.events.find((e) => e.type === 'tool_end' && e.callId === 'e1')).toMatchObject({ denied: true })
  })

  it("offers the program's own sign-in, and goes on after it", async () => {
    process.env.ACP_SIGNED_OUT = path.join(dir, 'signed-in')
    const { chat, session } = open()
    await chat.send('echo')
    expect(chat.view()).toMatchObject({ state: 'signIn', signIns: [{ id: 'oauth-personal', name: 'Continue with Google' }] })
    // Nothing is posted while it can't be answered.
    expect(session.messages).toEqual([])
    await chat.signIn('oauth-personal')
    expect(chat.view().state).toBe('ready')
    await chat.send('echo')
    expect(session.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'echo' })
  })

  it('changes its model and thinking, and keeps them for the chat', async () => {
    const a = open()
    await a.chat.start()
    expect(a.chat.view().options.map((o) => [o.category, o.value, o.choices.length])).toEqual([['model', 'gemini-3-pro', 2], ['thought_level', 'medium', 3], ['mode', 'default', 3]])
    await a.chat.setOption('model', 'gemini-3-flash')
    expect(a.session.meta.model.modelId).toBe('gemini-3-flash')
    a.chat.dispose()
    const b = open(undefined, a.session)
    await b.chat.start()
    expect(b.chat.view().options[0].value).toBe('gemini-3-flash')
  })

  it('stops, even while an approval is open', async () => {
    const { chat, session, events } = open()
    const sent = chat.send('long')
    await expect.poll(() => events.some((e) => e.type === 'tool_start')).toBe(true)
    chat.stop()
    await sent
    expect(events.at(-1)).toEqual({ type: 'turn_end', reason: 'aborted' })
    expect(session.messages.at(-1)).toMatchObject({ role: 'tool', toolCallId: 'slow' })
    let release: (a: PermissionAnswer) => void = () => {}
    const waiting = open(() => new Promise((r) => (release = r)))
    const turn = waiting.chat.send('Fix it')
    await expect.poll(() => waiting.asked.length).toBe(1)
    waiting.chat.stop()
    release({ type: 'allow' })
    await turn
    expect(waiting.events.at(-1)).toEqual({ type: 'turn_end', reason: 'aborted' })
    expect(waiting.session.messages.some((m) => m.role === 'assistant' && m.content.includes('Done'))).toBe(false)
  })

  it('picks an old chat up again without repeating it, and hands it over when it is gone', async () => {
    const a = open()
    await a.chat.send('echo')
    const before = structuredClone(a.session.messages)
    a.chat.dispose()
    const b = open(undefined, a.session)
    await b.chat.start()
    expect(a.session.messages).toEqual(before)
    b.chat.dispose()
    a.session.meta.acp!.session = 'gone'
    const c = open(undefined, a.session)
    await c.chat.start()
    expect(c.events).toEqual([])
    await c.chat.send('tell me everything')
    expect(a.session.messages.at(-1)!.content).toContain('conversation-so-far')
    expect(a.session.messages.at(-1)!.content).toContain('User:\\necho')
  })

  it('says why it could not start or went away', async () => {
    const missing = open(undefined, undefined, () => null)
    await missing.chat.start()
    expect(missing.chat.view()).toMatchObject({ state: 'failed', error: 'Antigravity is not installed.' })
    process.env.ACP_SPEAKS = '2'
    const newer = open()
    await newer.chat.start()
    expect(newer.chat.view().error).toMatch(/version 2/)
    delete process.env.ACP_SPEAKS
    const { chat, events } = open()
    await chat.send('crash')
    expect(events.at(-1)).toEqual({ type: 'turn_end', reason: 'error' })
    expect(chat.view()).toMatchObject({ state: 'failed', error: 'out of memory' })
    // The next message starts it again.
    await chat.send('echo')
    expect(events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
  })

  it.skipIf(process.platform === 'win32')('finds a program on the PATH', () => {
    const bin = path.join(dir, 'agy')
    fs.writeFileSync(bin, '#!/bin/sh\n')
    expect(findProgram('agy', { PATH: dir }, 'linux', '/nobody')).toBeNull()
    fs.chmodSync(bin, 0o755)
    expect(findProgram('agy', { PATH: `/nowhere:${dir}` }, 'linux', '/nobody')).toBe(bin)
  })

  it.runIf(process.platform === 'win32')('finds a Windows command file on the PATH', () => {
    const bin = path.join(dir, 'agy.cmd')
    fs.writeFileSync(bin, '')
    expect(findProgram('agy', { Path: `C:\\nowhere;${dir}` }, 'win32', 'C:\\nobody')).toBe(bin)
  })
})

describe('programs that keep their own window', () => {
  it('are opened as published and never run as a chat', () => {
    for (const p of TERMINAL_PROGRAMS) {
      expect(p.args).toEqual([])
      expect(acpProgram(p.id)).toBeUndefined()
      expect(ACP_PROGRAMS.some((a) => a.command === p.command)).toBe(false)
    }
  })
})
