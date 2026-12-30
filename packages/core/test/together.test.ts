import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppController as Controller } from '../../../apps/desktop/src/main/controller.js'
import type { AppState, UiEvent } from '../../../apps/desktop/src/shared/ipc.js'
import { afterFailure, failureMark, isTestFile, jobChanges, MAX_TRIES, reviewText } from '../src/home/job.js'
import { aboutThePair, PAIR } from '../src/context/prompt/sections.js'
import { newSession, type WorkMeta } from '../src/sessions/store.js'
import { tmpDir } from './helpers.js'

// Whole jobs, done by the two together, in the app's own controller: Nino hands a job over, the app
// runs the check that proves it and hands the job back while it fails, and Nino looks it over before
// you hear of it. The model is a script; everything else is real (files, commands, chats on disk).

vi.mock('electron', () => ({
  app: { getPath: () => '', getLocale: () => 'en', getPreferredSystemLanguages: () => ['en'], getAppPath: () => '', isPackaged: false },
  Menu: {},
  shell: {},
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
}))

interface Asked {
  /** The last message that is no tool result. */
  last: string
  system: string
  /** Tool results since then. */
  results: string[]
  /** The request is Ali's (or the helper's): it's a job. */
  job: boolean
}
type Reply = { say?: string; call?: [string, unknown]; wait?: Promise<void>; fail?: number }
let answer: (a: Asked) => Reply
let asked: Asked[]
let server: http.Server
let dir: string
let shop: string
let nino: Controller
let events: UiEvent[]
let notes: { title: string; body: string }[]

const chunk = (delta: unknown, finish_reason: string | null = null) => `data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'm', choices: [{ index: 0, delta, finish_reason }] })}\n\n`

async function start(settings: Record<string, unknown> = {}) {
  const data = path.join(dir, 'data')
  fs.mkdirSync(data, { recursive: true })
  if (!fs.existsSync(path.join(data, 'settings.json')))
    fs.writeFileSync(
      path.join(data, 'settings.json'),
      JSON.stringify({
        app: { onboarded: true, layoutChosen: true, projectsMade: true },
        projects: [{ id: 'shop', name: 'Shop', folder: shop }],
        providers: [{ id: 'mock', name: 'Mock', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requiresKey: false }],
        models: { default: { providerId: 'mock', modelId: 'm' } },
        memory: { autoReview: false },
        permissions: { mode: 'auto' },
        agent: { requestRetries: 0 },
        ...settings,
      }),
    )
  const { AppController } = await import('../../../apps/desktop/src/main/controller.js')
  events = []
  notes = []
  nino = new AppController(data, '0.0.0', (e) => events.push(e), (n) => notes.push(n))
  await nino.restoreWorkspace()
}

const until = async (what: string, fn: () => boolean) => {
  for (const end = Date.now() + 15_000; !fn(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`Waited too long for ${what}: ${JSON.stringify(nino.state().session?.messages.map((m) => String(m.content).slice(0, 300)))}`)
}
const idle = () => until('everything to end', () => !nino.state().runningSessions.length && !nino.state().works.some((w) => w.checking))
const text = (s: AppState) => JSON.stringify(s.session?.messages)
const job = () => nino.state().works[0]

const CART = 'exports.total = (items) => items.reduce((sum, x) => sum + x.price, 0)\n'
const FIXED = 'exports.total = (items) => items.reduce((sum, x) => sum + x.price * x.count, 0)\n'
const TEST = "const { total } = require('./cart.js')\nif (total([{ price: 2, count: 3 }]) !== 6) { console.error('total is ' + total([{ price: 2, count: 3 }]) + ', not 6'); process.exit(1) }\nconsole.log('all good')\n"

beforeEach(async () => {
  dir = fs.realpathSync(tmpDir())
  shop = path.join(dir, 'shop')
  fs.mkdirSync(shop)
  fs.writeFileSync(path.join(shop, 'cart.js'), CART)
  fs.writeFileSync(path.join(shop, 'cart.test.js'), TEST)
  asked = []
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', async () => {
      if (req.method !== 'POST') return res.end('{"data":[{"id":"m"}]}')
      const { messages, tools } = JSON.parse(body) as { messages: { role: string; content: string }[]; tools?: unknown[] }
      const at = messages.findLastIndex((m) => m.role === 'user' && !String(m.content).startsWith('<system-reminder>'))
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
      const a: Asked = { last: String(messages[at]?.content), system, results: messages.slice(at).filter((m) => m.role === 'tool').map((m) => String(m.content)), job: system.includes('# This job') }
      if (tools?.length) asked.push(a)
      const r = tools?.length ? answer(a) : { say: 'A title' }
      await r.wait
      if (r.fail) return (res.statusCode = r.fail), res.end('{"error":{"message":"no"}}')
      res.setHeader('content-type', 'text/event-stream')
      if (r.call) res.write(chunk({ tool_calls: [{ index: 0, id: `c${Math.random()}`, type: 'function', function: { name: r.call[0], arguments: JSON.stringify(r.call[1]) } }] }))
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

const HAND: [string, unknown] = ['start_work', { title: 'Fix the cart total', instructions: 'JOB: total() ignores count', project: 'shop', check: 'node cart.test.js' }]
const write = (content: string): [string, unknown] => ['write_file', { path: 'cart.js', content }]
const READ: Reply = { call: ['read_file', { path: 'cart.js' }] }
/** One reply a request: the first when nothing was done yet, the last from then on. */
const steps = (a: Asked, ...replies: Reply[]): Reply => replies[Math.min(a.results.length, replies.length - 1)]
const fix = (a: Asked): Reply => steps(a, READ, { call: write(FIXED) }, { say: 'Count is used now.' })
const idOf = (s: string) => /\(id ([\w-]+)\)/.exec(s)?.[1] ?? ''

/** Nino hands the job over, looks at what comes back, and tells you. */
const lead = (a: Asked): Reply => {
  if (/total is wrong/.test(a.last)) return a.results.length ? { say: 'I am on it.' } : { call: HAND }
  if (/which you handed over/.test(a.last)) return a.results.length ? { say: 'The cart adds up again.' } : { call: ['review_work', { id: idOf(a.last) }] }
  return { say: 'Noted.' }
}

describe('a whole job', { timeout: 30_000 }, () => {
  it('goes back to Ali until the tests pass, and to you only after Nino has looked', async () => {
    let tries = 0
    answer = (a) => {
      if (!a.job) return lead(a)
      if (/it failed/.test(a.last)) return fix(a)
      // His first try does nothing useful, and he thinks he is done.
      if (!a.results.length) tries++
      return steps(a, READ, { call: write(`// cart\n${CART}`) }, { say: 'Done, it works.' })
    }
    await start()
    await nino.sendMessage('the total is wrong')
    expect(text(nino.state())).toContain('I am on it.')
    await until('her word on it', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
    expect(tries).toBe(1)
    expect(fs.readFileSync(path.join(shop, 'cart.js'), 'utf8')).toBe(FIXED)
    // What failed went back to him, in the command's own words.
    expect(asked.find((a) => a.job && /it failed/.test(a.last))!.last).toContain('total is 2, not 6')
    // She got his report, what changed and how the check went, and saw the diff.
    const look = asked.filter((a) => /which you handed over/.test(a.last))
    expect(look[0].last).toMatch(/Ali is done with "Fix the cart total"/)
    expect(look[0].last).toContain('- cart.js +1 -1')
    expect(look[0].last).toContain('The app ran `node cart.test.js`: it passed.')
    expect(look[1].results[0]).toContain('+exports.total = (items) => items.reduce((sum, x) => sum + x.price * x.count, 0)')
    // You see her words only; the job's card isn't shown in the main chat, and nothing says it failed on the way.
    const work = nino.state().session!.messages.filter((m) => m.role === 'user' && m.work)
    expect(work).toHaveLength(1)
    expect(work[0]).toMatchObject({ work: { quiet: true, ok: true, files: 1 } })
    // The checks are part of what the job did.
    expect(nino.readWork(job().id)!.messages.flatMap((m) => (m.role === 'user' && m.check ? [m.check.ok] : []))).toEqual([false, true])
  })

  it('goes back to Ali when Nino finds something wrong', async () => {
    answer = (a) => {
      if (!a.job) {
        if (/which you handed over/.test(a.last) && /half of it/.test(a.last)) return a.results.length ? { say: 'I asked for the rest.' } : { call: ['message_work', { id: idOf(a.last), message: 'MORE: also say it in the notes' }] }
        return lead(a)
      }
      if (/MORE/.test(a.last)) return a.results.length ? { say: 'All of it now.' } : { call: ['write_file', { path: 'NOTES.md', content: 'x' }] }
      return steps(a, READ, { call: write(FIXED) }, { say: 'I did half of it.' })
    }
    await start()
    await nino.sendMessage('the total is wrong')
    await until('the end', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
    expect(fs.existsSync(path.join(shop, 'NOTES.md'))).toBe(true)
    expect(asked.findLast((a) => /which you handed over/.test(a.last))!.last).toContain('- NOTES.md')
  })

  it('stops when the same failure keeps coming back, and says so', async () => {
    answer = (a) => (a.job ? { say: 'I think it is done.' } : /which you handed over/.test(a.last) ? { say: 'It is not fixed yet: the total is still wrong.' } : lead(a))
    await start()
    await nino.sendMessage('the total is wrong')
    await until('her word on it', () => text(nino.state()).includes('It is not fixed yet'))
    await idle()
    expect(asked.filter((a) => a.job)).toHaveLength(3)
    const look = asked.find((a) => /which you handed over/.test(a.last))!
    expect(look.last).toContain('Ali could not finish')
    expect(look.last).toContain('it still fails after 3 tries')
  })

  it('lets you talk meanwhile, and gives you the report itself when she cannot look', async () => {
    let go = () => {}
    const held = new Promise<void>((r) => (go = r))
    answer = (a) => (a.job ? steps(a, READ, { call: write(FIXED) }, { say: 'Count is used now.', wait: held }) : /which you handed over/.test(a.last) ? { fail: 401 } : lead(a))
    await start()
    await nino.sendMessage('the total is wrong')
    await nino.sendMessage('how are you?')
    expect(text(nino.state())).toContain('Noted.')
    go()
    await until('the report', () => nino.state().session!.messages.some((m) => m.role === 'user' && m.work && !m.work.quiet))
    await idle()
    expect(nino.state().session!.messages.findLast((m) => m.role === 'user' && m.work)).toMatchObject({ work: { ok: true, report: 'Count is used now.' } })
  })

  it('goes on after the step limit without being told', async () => {
    answer = (a) => {
      if (!a.job) return lead(a)
      if (/number of steps/.test(a.last)) return a.results.length ? { say: 'Now it is done.' } : { call: write(FIXED) }
      return { call: ['read_file', { path: 'cart.js', offset: a.results.length + 1 }] }
    }
    await start({ agent: { maxStepsPerTurn: 3, requestRetries: 0 } })
    await nino.sendMessage('the total is wrong')
    await until('her word on it', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
  })
})

describe('a job the app was closed on', { timeout: 30_000 }, () => {
  it('goes on where it stopped when the app is back', async () => {
    let closed = false
    const held = new Promise<void>(() => {})
    answer = (a) => {
      if (!a.job) return lead(a)
      if (/app was closed while you worked/.test(a.last)) return fix(a)
      return closed ? { say: 'Lost.' } : a.results.length ? { say: 'Never said.', wait: held } : { call: ['read_file', { path: 'cart.js' }] }
    }
    await start()
    await nino.sendMessage('the total is wrong')
    await until('him at work', () => asked.some((a) => a.job && a.results.length > 0))
    await nino.dispose()
    closed = true
    await start()
    // Nothing to read about it: it isn't over.
    expect(text(await nino.openMain())).not.toContain('closed before I was done')
    await nino.pickUp()
    await until('her word on it', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
    expect(fs.readFileSync(path.join(shop, 'cart.js'), 'utf8')).toBe(FIXED)
    // Once told, it isn't picked up again.
    const n = asked.length
    await nino.pickUp()
    await idle()
    expect(asked).toHaveLength(n)
  })

  it('is looked over then, when only that was missing', async () => {
    const held = new Promise<void>(() => {})
    let closed = false
    answer = (a) => {
      if (a.job) return fix(a)
      if (/app was closed before you had dealt/.test(a.last)) return { say: 'The cart adds up again.' }
      if (/which you handed over/.test(a.last) && !closed) return { say: 'Never said.', wait: held }
      return lead(a)
    }
    await start()
    await nino.sendMessage('the total is wrong')
    await until('her look', () => asked.some((a) => /which you handed over/.test(a.last)))
    await nino.dispose()
    closed = true
    await start()
    await nino.openMain()
    await nino.pickUp()
    await until('her word on it', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
  })
})

it('works the same on a plan, where another program runs both chats', { timeout: 30_000 }, async () => {
  // The program under its own name on the PATH; Windows starts it through a command file.
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'agy-pair.mjs')
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin)
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'agy.cmd'), `@"${process.execPath}" "${script}" %*\r\n`)
  else fs.symlinkSync(script, path.join(bin, 'agy'))
  const log = path.join(dir, 'agy.log')
  const { PATH } = process.env
  process.env.PATH = `${bin}${path.delimiter}${PATH}`
  process.env.AGY_LOG = log
  try {
    fs.mkdirSync(path.join(dir, 'data'))
    fs.writeFileSync(path.join(dir, 'data', 'plan-antigravity.json'), JSON.stringify({ connected: true, models: [{ id: 'gemini-3-pro', name: 'Gemini 3 Pro' }], canSignOut: false }))
    await start({ models: { default: { providerId: 'antigravity', modelId: 'gemini-3-pro' } } })
    await nino.sendMessage('the total is wrong')
    await until('her word on it', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
    expect(fs.readFileSync(path.join(shop, 'cart.js'), 'utf8')).toContain('x.price * x.count')
    const sent = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { pid: number; chat: string; tools: string[]; text: string })
    const [first, job, again, look] = sent
    expect(sent).toHaveLength(4)
    expect(first.tools).toEqual(expect.arrayContaining(['start_work', 'message_work', 'review_work']))
    expect(first.text).toContain('Murad, nicknamed Parzival')
    expect(first.text).toContain('You plan, Ali works, you check.')
    // He has a program and tools of his own, in the project's folder, and knows who he is.
    expect(job.pid).not.toBe(first.pid)
    expect(job.tools).toContain('set_check')
    expect(job.tools).not.toContain('start_work')
    expect(job.text).toContain('You are Ali.')
    expect(again.text).toContain('total is 2, not 6')
    expect(look.text).toContain('it passed')
    // His program ends with the job.
    await until('his program to end', () => {
      try {
        process.kill(job.pid, 0)
        return false
      } catch {
        return true
      }
    })
  } finally {
    process.env.PATH = PATH
    delete process.env.AGY_LOG
  }
})

describe('the two', () => {
  it('swap when Ali is the one who answers', async () => {
    answer = (a) => (a.job ? fix(a) : lead(a))
    await start({ appearance: { character: 'ali' } })
    await nino.sendMessage('the total is wrong')
    await until('his word on it', () => text(nino.state()).includes('The cart adds up again.'))
    await idle()
    const [ali] = asked.filter((a) => !a.job)
    const [her] = asked.filter((a) => a.job)
    expect(ali.system).toContain('You are Ali, a coding agent')
    expect(ali.system).toContain('You plan, Nino works, you check.')
    expect(her.system).toContain('You are Nino, a coding agent')
    expect(her.system).toContain('Ali talks with the user, planned this job and handed it to you.')
    expect(asked.find((a) => /which you handed over/.test(a.last))!.last).toContain('Nino is done with')
  })

  it('know who made Nino, and their story', () => {
    for (const face of ['nino', 'ali'] as const)
      for (const lean of [false, true]) {
        const said = aboutThePair(face, lean)
        expect(said).toContain('Murad, nicknamed Parzival')
        expect(said).toContain('Kurban Said')
        expect(said).toContain(PAIR[face].name)
        expect(said.length).toBeLessThan(lean ? 900 : 1900)
      }
  })
})

describe('a check', () => {
  it('knows the same failure by its words, not its times', () => {
    expect(failureMark('2 failed in 1.31s at 0x7ffd')).toBe(failureMark('2 failed in 2.07s at 0x1111'))
    expect(failureMark('3 failed')).not.toBe(failureMark('2 failed'))
    const work: WorkMeta = { chat: 'c' }
    expect([1, 2, 3].map(() => afterFailure(work, 'x failed'))).toEqual(['again', 'again', 'stuck'])
    const other: WorkMeta = { chat: 'c' }
    expect(Array.from({ length: MAX_TRIES }, (_, i) => afterFailure(other, `${i} failed`)).at(-1)).toBe('stuck')
  })

  it('points at tests that were changed', () => {
    for (const f of ['src/a.test.ts', 'tests/a.py', 'test_a.py', 'pkg/a_test.go', 'src/__tests__/a.js', 'spec/a_spec.rb']) expect(isTestFile(f), f).toBe(true)
    for (const f of ['src/latest.ts', 'contest.py', 'src/attest/a.ts']) expect(isTestFile(f), f).toBe(false)
  })

  it('shows what a job changed, whole or a file at a time', () => {
    const s = newSession(shop, { providerId: 'p', modelId: 'm' })
    s.checkpoints = [{ at: 0, files: { [path.join(shop, 'cart.js')]: 'old\n', [path.join(shop, 'cart.test.js')]: null } }]
    expect(jobChanges(s).map((c) => c.file)).toEqual(['cart.js', 'cart.test.js'])
    expect(reviewText(s)).toContain('cart.test.js +3 -0 (a test)')
    expect(reviewText(s, 'cart.js')).not.toContain('all good')
    expect(reviewText(s, 'nope.js')).toContain('It did not change')
  })
})

it('takes a failure that only differs in how long it took for the same one', () => {
  const out = (ms: string) => `not ok 2 - two of something\n  duration_ms: ${ms}\n# fail 2`
  expect(failureMark(out('0.706328'))).toBe(failureMark(out('0.83')))
  expect(failureMark(out('1'))).not.toBe(failureMark(out('1').replace('# fail 2', '# fail 1')))
})
