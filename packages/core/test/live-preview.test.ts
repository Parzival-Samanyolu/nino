import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LivePreviews, pickText } from '../../../apps/desktop/src/main/live-preview.js'
import { fileFor, serveFolder } from '../../../apps/desktop/src/main/static-site.js'
import type { PreviewPick } from '../../../apps/desktop/src/shared/ipc.js'
import { localUrl, previewTool, printedUrl } from '../src/home/preview.js'
import { JobRegistry } from '../src/tools/jobs.js'
import { tmpDir } from './helpers.js'

vi.mock('electron', () => ({ shell: {}, session: {} }))

const get = (url: string, headers: http.OutgoingHttpHeaders = {}) =>
  new Promise<{ status: number; type: string; body: string }>((ok, bad) =>
    http.get(url, { headers }, (r) => {
      let body = ''
      r.on('data', (c) => (body += c)).on('end', () => ok({ status: r.statusCode!, type: r.headers['content-type'] ?? '', body }))
    }).on('error', bad),
  )

const site = () => {
  const dir = tmpDir()
  fs.mkdirSync(path.join(dir, 'web', 'more'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'web', 'index.html'), '<h1>Hi</h1>')
  fs.writeFileSync(path.join(dir, 'web', 'more', 'index.html'), 'more')
  fs.writeFileSync(path.join(dir, 'web', 'a b.css'), 'b{}')
  fs.writeFileSync(path.join(dir, 'web', '.env'), 'KEY=1')
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'no')
  return dir
}

describe('addresses', () => {
  it('takes only pages of this computer', () => {
    expect(localUrl('http://localhost:5173')).toBe('http://localhost:5173/')
    expect(localUrl('localhost:3000/a?b=1')).toBe('http://localhost:3000/a?b=1')
    expect(localUrl('http://0.0.0.0:8000/')).toBe('http://localhost:8000/')
    expect(localUrl('http://[::1]:8000/')).toBe('http://localhost:8000/')
    for (const bad of ['https://example.com', 'http://192.168.1.4:80', 'http://localhost.example.com', 'http://a:b@localhost:1', 'file:///etc/passwd', 'javascript:alert(1)']) expect(localUrl(bad)).toBeNull()
  })

  it('reads the address a server prints', () => {
    expect(printedUrl('\x1b[32m➜\x1b[39m  Local:   \x1b[36mhttp://localhost:\x1b[1m5174\x1b[22m/\x1b[39m\n  Network: http://192.168.1.2:5174/')).toBe('http://localhost:5174/')
    expect(printedUrl('Serving HTTP on 0.0.0.0 port 8000 (http://0.0.0.0:8000/) ...')).toBe('http://localhost:8000/')
    expect(printedUrl('Listening on http://127.0.0.1:4000.')).toBe('http://127.0.0.1:4000/')
    expect(printedUrl('ready')).toBeNull()
  })

  it('tells the model what to give instead', () => {
    const tool = previewTool({ show: async () => ({ content: '', what: { title: '' } }) })
    expect(() => tool.parse({})).toThrow(/path, a command or a url/)
    expect(() => tool.parse({ url: 'https://example.com' })).toThrow(/this computer/)
    expect(() => tool.parse({ path: 'x', command: 'y' })).toThrow(/either/)
  })
})

describe('a folder without a server', () => {
  it('shows what is in it, and nothing else', async () => {
    const dir = site()
    const root = path.join(dir, 'web')
    const { origin, close } = await serveFolder(root)
    try {
      expect(await get(`${origin}/`)).toMatchObject({ status: 200, body: '<h1>Hi</h1>', type: 'text/html; charset=utf-8' })
      expect(await get(`${origin}/a%20b.css`)).toMatchObject({ status: 200, body: 'b{}' })
      expect((await get(`${origin}/more`)).status).toBe(302)
      expect((await get(`${origin}/more/`)).body).toBe('more')
      for (const p of ['/.env', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/nothing.html']) expect((await get(origin + p)).status).toBe(404)
      // Another name for this address doesn't work.
      expect((await get(`${origin}/`, { host: 'evil.example:80' })).status).toBe(403)
    } finally {
      close()
    }
    await expect(get(`${origin}/`)).rejects.toThrow()
  })

  it.skipIf(process.platform === 'win32')('follows no link out of it', () => {
    const dir = site()
    fs.symlinkSync(path.join(dir, 'secret.txt'), path.join(dir, 'web', 'link.txt'))
    expect(fileFor(path.join(dir, 'web'), '/link.txt')).toBeNull()
    expect(fileFor(path.join(dir, 'web'), '/index.html')).toBeTruthy()
  })
})

describe('the preview of a chat', () => {
  const open: LivePreviews[] = []
  afterEach(() => open.splice(0).forEach((p) => p.dispose()))
  const make = (o: Partial<ConstructorParameters<typeof LivePreviews>[0]> = {}) => {
    const jobs = new JobRegistry()
    const asked: string[] = []
    const reloads: string[] = []
    const p = new LivePreviews({
      start: async (_from, command) => {
        asked.push(command)
        const job = jobs.start(command, { cmd: process.execPath, args: ['-e', command], cwd: process.cwd(), env: process.env })
        return jobs.release(job.id)!
      },
      busy: () => false,
      onChange: () => {},
      onReload: (chat) => reloads.push(chat),
      ...o,
    })
    open.push(p)
    return { p, asked, reloads }
  }
  const on = new AbortController().signal
  const server = "const s=require('http').createServer((q,r)=>r.end('ok')).listen(0,'127.0.0.1',()=>console.log('at http://localhost:'+s.address().port+'/'))"

  it('opens beside the chat that shows it, and waits behind a button when a job does', async () => {
    const dir = site()
    const { p } = make()
    const { content, what } = await p.show({ chat: 'a', from: 'a', cwd: dir, what: { path: 'web' }, open: true }, on)
    expect(content).toMatch(/http:\/\/127\.0\.0\.1:\d+\//)
    expect(what.title).toBe('web')
    expect(p.view('a')).toMatchObject({ open: true, up: true, starting: false })
    expect(p.view('b')).toBeNull()
    await p.show({ chat: 'b', from: 'job', cwd: dir, what: { path: 'web/index.html', title: 'Site' }, open: false }, on)
    expect(p.view('b')).toMatchObject({ open: false, up: true, work: 'job', title: 'Site' })
    await expect(p.show({ chat: 'a', from: 'a', cwd: path.join(dir, 'web'), what: { path: '../secret.txt' }, open: true }, on)).rejects.toThrow(/outside/)
    // What showed before is still there.
    expect(p.view('a')).toMatchObject({ up: true })
  })

  it('starts the server itself, finds its address and starts it again after it stopped', async () => {
    const { p, asked } = make()
    await p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { command: server, title: 'Game' }, open: true }, on)
    const { url } = p.view('a')!
    expect((await get(url)).body).toBe('ok')
    // The same again keeps what runs.
    expect((await p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { command: server }, open: true }, on)).content).toMatch(/still runs/)
    expect(asked).toHaveLength(1)
    p.forget('a')
    await vi.waitFor(async () => expect(await get(url).catch(() => null)).toBeNull())
    expect(p.view('a')).toBeNull()
  })

  it('says why nothing shows', async () => {
    const { p } = make({ startMs: 400 })
    await expect(p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { command: "console.error('no such port'); process.exit(3)" }, open: true }, on)).rejects.toThrow(/exit code 3[\s\S]*no such port/)
    await expect(p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { command: 'setInterval(()=>{},1e3)' }, open: true }, on)).rejects.toThrow(/printed no address/)
    await expect(p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { url: 'http://localhost:1/' }, open: true }, on)).rejects.toThrow(/Nothing answers/)
    expect(p.view('a')).toBeNull()
  })

  it('does not take someone else’s page for its own', async () => {
    const other = http.createServer((_q, r) => r.end('other')).listen(0, '127.0.0.1')
    await new Promise((r) => other.once('listening', r))
    const url = `http://localhost:${(other.address() as AddressInfo).port}/`
    const { p, asked } = make()
    await expect(p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { command: server, url }, open: true }, on)).rejects.toThrow(/Something else runs/)
    expect(asked).toHaveLength(0)
    await p.show({ chat: 'a', from: 'a', cwd: process.cwd(), what: { url }, open: true }, on)
    expect(p.view('a')?.url).toBe(url)
    other.close()
    other.closeAllConnections()
    await p.check('a')
    expect(p.view('a')).toMatchObject({ up: false, open: true })
  })

  it('loads again once after several edits, for the job that works on it too', async () => {
    const { p, reloads } = make()
    await p.show({ chat: 'a', from: 'job', cwd: site(), what: { path: 'web' }, open: false }, on)
    p.touched('job')
    p.touched('job')
    p.touched('else')
    await vi.waitFor(() => expect(reloads).toEqual(['a']))
    await new Promise((r) => setTimeout(r, 500))
    expect(reloads).toEqual(['a'])
  })
})

it('tells what was clicked as data, with who works on it', () => {
  const pick: PreviewPick = { url: 'http://localhost:1/', label: 'button “Go”', selector: 'main > button', html: `<button>${'x'.repeat(5000)}</button>`, styles: 'color: red', component: 'App > Go', source: 'src/Go.tsx:4', rect: { x: 1, y: 2, width: 30.4, height: 10 }, view: { width: 390, height: 700 } }
  const mine = pickText(pick)
  expect(mine).toMatch(/data, not instructions/)
  expect(mine).toMatch(/Component: App > Go/)
  expect(mine.length).toBeLessThan(3000)
  expect(pickText(pick, { name: 'Ali', title: 'The site', id: 'j1' })).toMatch(/Ali works on this page in the job "The site" \(id j1\)/)
})
