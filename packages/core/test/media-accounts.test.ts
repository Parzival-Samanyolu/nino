import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { McpManager } from '../src/mcp/manager.js'
import { McpOAuth } from '../src/mcp/oauth.js'
import { ELEVENLABS_SERVER } from '../src/mcp/presets.js'
import { antigravityImage } from '../src/media/antigravity.js'
import { elevenJob, elevenVoices, speechArgs, type McpAnswer, type McpDoor } from '../src/media/elevenlabs.js'
import type { StreamEvent } from '../src/providers/types.js'
import type { McpServerConfig } from '../src/settings/schema.js'
import type { MediaAccess } from '../src/tools/types.js'
import { ctx, MockProvider, tmpDir } from './helpers.js'

const windows = process.platform === 'win32'

describe.skipIf(windows)('pictures on the Google plan', () => {
  const agy = fileURLToPath(new URL('./fixtures/agy-picture.mjs', import.meta.url))
  const run = (job: Parameters<typeof antigravityImage>[1], extra: Record<string, string> = {}) => {
    const home = tmpDir()
    const seen = path.join(home, 'seen')
    const p = antigravityImage(agy, job, { home, env: { ...process.env, AGY_HOME: home, AGY_SEEN: seen, GEMINI_API_KEY: 'k', ...extra } })
    return { p, seen: () => fs.readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { args: string[]; prompt: string; files: string[]; key: string | null }) }
  }

  it('makes one, with the plan and not a key', async () => {
    const { p, seen } = run({ kind: 'edit', prompt: 'A fox --in "snow"', shape: 'landscape', images: [{ name: 'a.jpg', mediaType: 'image/jpeg', base64: 'AAAA' }] })
    const out = await p
    expect(Buffer.from(out.bytes).toString()).toBe('picture')
    expect(out).toMatchObject({ mediaType: 'image/png', cost: null, paid: 'plan' })
    const [s] = seen()
    expect(seen()).toHaveLength(1)
    expect(s.key).toBeNull()
    expect(s.files).toEqual(['image_1.jpg'])
    expect(s.prompt).toContain('A fox --in "snow"')
    expect(s.prompt).toContain('16:9')
    // The words go in as a message, never on the command line.
    expect(s.args.join(' ')).not.toContain('fox')
  })

  it('says when the plan is used up and tries once', async () => {
    const { p, seen } = run({ kind: 'image', prompt: 'x' }, { AGY_SAYS: 'You have exhausted your capacity on this model. Your quota will reset after 2h50m1s.' })
    await expect(p).rejects.toMatchObject({ code: 'limit', reset: '2h50m1s', message: expect.stringContaining('2h 50m 1s') })
    expect(seen()).toHaveLength(1)
    await expect(run({ kind: 'image', prompt: 'x' }, { AGY_SAYS: 'Authentication required. Please sign in.' }).p).rejects.toMatchObject({ code: 'signIn' })
  })
})

const tool = (name: string, properties: Record<string, unknown>, required: string[] = []) => ({ name, description: name, parameters: { type: 'object' as const, properties, required } })
const text = { type: 'string' }
const LINK = 'https://files.elevenlabsusercontent.com/a/take1.mp3?sig=1'

function door(answers: Record<string, McpAnswer | ((args: Record<string, unknown>) => McpAnswer)>, tools = [tool('creative_generate_speech', { text, voice_id: text }, ['text']), tool('creative_generate_in_flow', { node: text }, ['node']), tool('creative_get_flow_run_status', { id: text }), tool('creative_list_voices', {})]) {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const d: McpDoor = {
    tools,
    call: async (name, args) => {
      calls.push({ name, args })
      const a = answers[name]
      return typeof a === 'function' ? a(args) : (a ?? { text: 'nothing', media: [] })
    },
  }
  return { d, calls }
}

const files = (seen: string[] = []) =>
  (async (url: string) => {
    seen.push(String(url))
    return new Response(new Uint8Array([7, 7]), { headers: { 'content-type': 'audio/mpeg' } })
  }) as unknown as typeof fetch

describe('ElevenLabs', () => {
  it('speech goes straight to its tool and the first take is saved', async () => {
    const seen: string[] = []
    const { d, calls } = door({ creative_generate_speech: { text: JSON.stringify({ takes: [{ audio_url: LINK }, { audio_url: LINK.replace('take1', 'take2') }] }), media: [] } })
    const out = await elevenJob(d, { kind: 'speech', text: 'Salam', voice: 'v1' }, { fetch: files(seen) })
    expect(calls).toEqual([{ name: 'creative_generate_speech', args: { text: 'Salam', voice_id: 'v1' } }])
    expect(seen).toEqual([LINK])
    expect(out).toMatchObject({ mediaType: 'audio/mpeg', paid: 'credits', cost: null })
  })

  it('takes files from its own host only', async () => {
    const seen: string[] = []
    const { d } = door({ creative_generate_speech: { text: 'https://elevenlabsusercontent.com.evil.example/a.mp3 http://127.0.0.1/a.mp3', media: [{ mediaType: 'audio/mpeg', url: 'https://evil.example/a.mp3' }] } })
    await expect(elevenJob(d, { kind: 'speech', text: 'x' }, { fetch: files(seen) })).rejects.toThrow(/no file/)
    expect(seen).toEqual([])
  })

  it('leaves fields it does not know to the model', () => {
    expect(speechArgs(tool('t', { text, model: text }, ['text', 'model']), { kind: 'speech', text: 'x' })).toBeNull()
    expect(speechArgs(tool('t', { script: text, style: text }), { kind: 'speech', text: 'x', style: 'calm', voice: 'v' })).toEqual({ script: 'x', style: 'calm' })
  })

  const call = (id: string, name: string, args: object): StreamEvent => ({ type: 'tool_call', call: { id, name, arguments: JSON.stringify(args) } })

  it('music is started once, whatever the model tries, and waited for', async () => {
    let looks = 0
    const { d, calls } = door({
      creative_generate_in_flow: { text: '{"run":"r1"}', media: [] },
      creative_get_flow_run_status: () => (++looks < 2 ? { text: '{"status":"running"}', media: [] } : { text: `{"status":"done","url":"${LINK.replaceAll('/', '\\/')}"}`, media: [] }),
    })
    const provider = new MockProvider([
      [call('1', 'creative_generate_in_flow', { node: 'music' })],
      [call('2', 'creative_generate_in_flow', { node: 'music' }), call('3', 'creative_get_flow_run_status', { id: 'r1' })],
      [call('4', 'creative_get_flow_run_status', { id: 'r1' })],
    ])
    const out = await elevenJob(d, { kind: 'music', prompt: 'Calm piano', seconds: 20 }, { fetch: files(), brain: { provider, model: 'm' }, pollMs: 1 })
    expect(out.mediaType).toBe('audio/mpeg')
    expect(calls.map((c) => c.name)).toEqual(['creative_generate_in_flow', 'creative_get_flow_run_status', 'creative_get_flow_run_status'])
    expect(provider.requests[0].messages[1].content).toContain('Calm piano')
    expect(provider.requests[2].messages.at(-2)!.content).toMatch(/second one would be charged/)
  })

  it('stops at a refusal and says when credits are used up', async () => {
    const { d, calls } = door({ creative_generate_in_flow: { text: 'daily_generation_limit_reached', isError: true, media: [] } })
    const provider = new MockProvider([[call('1', 'creative_generate_in_flow', { node: 'sfx' })]])
    await expect(elevenJob(d, { kind: 'sound', prompt: 'rain' }, { fetch: files(), brain: { provider, model: 'm' } })).rejects.toMatchObject({ code: 'limit' })
    expect(calls).toHaveLength(1)
  })

  it('finds voices in the list', async () => {
    const { d } = door({ creative_list_voices: { text: JSON.stringify({ voices: [{ voice_id: 'a', name: 'Aylin', labels: { gender: 'female', accent: 'Turkish' }, preview_url: 'https://x.example/a.mp3' }, { id: 1 }] }), media: [] } })
    expect(await elevenVoices(d)).toEqual([{ id: 'a', name: 'Aylin', about: 'female, Turkish', preview: 'https://x.example/a.mp3' }])
  })
})

// ---------- a tool server that wants an account ----------

const closers: (() => unknown)[] = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

/** An MCP server behind OAuth, both on one local port. `live` holds the access tokens that work. */
async function accountServer(o: { register?: boolean } = {}) {
  const live = new Set<string>()
  const log: string[] = []
  let n = 0
  const codes = new Map<string, { challenge: string; redirect: string }>()
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, base)
    let body = ''
    for await (const d of req) body += d
    const json = (v: unknown, status = 200, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(v))
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') return json({ resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['make'] })
    if (url.pathname === '/.well-known/oauth-authorization-server')
      return json({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], ...(o.register === false ? { client_id_metadata_document_supported: true } : { registration_endpoint: `${base}/register` }) })
    if (url.pathname === '/register') {
      log.push('register')
      return json({ ...JSON.parse(body), client_id: `client-${++n}` }, 201)
    }
    if (url.pathname === '/token') {
      const p = new URLSearchParams(body)
      log.push(p.get('grant_type')!)
      if (p.get('grant_type') === 'authorization_code') {
        const c = codes.get(p.get('code')!)
        const { createHash } = await import('node:crypto')
        if (!c || createHash('sha256').update(p.get('code_verifier')!).digest('base64url') !== c.challenge || c.redirect !== p.get('redirect_uri')) return json({ error: 'invalid_grant' }, 400)
      } else if (p.get('refresh_token') !== 'refresh') return json({ error: 'invalid_grant' }, 400)
      const t = `access-${++n}`
      live.add(t)
      return json({ access_token: t, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh' })
    }
    if (url.pathname === '/mcp') {
      if (!live.has((req.headers.authorization ?? '').replace('Bearer ', ''))) return json({ error: 'unauthorized' }, 401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` })
      const mcp = new McpServer({ name: 'eleven', version: '1' })
      mcp.registerTool('creative_generate_speech', { inputSchema: { text: z.string() } }, async ({ text: t }) => ({ content: [{ type: 'text', text: `made ${t}` }, { type: 'audio', data: 'AAAA', mimeType: 'audio/mpeg' }] }))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      await mcp.connect(transport)
      return void transport.handleRequest(req, res, body ? JSON.parse(body) : undefined)
    }
    res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  closers.push(() => (server.closeAllConnections(), server.close()))
  /** The user's browser: says yes, then goes back to the app. */
  const browser = async (href: string, change: (back: URL) => void = () => {}) => {
    const u = new URL(href)
    log.push(`open ${u.searchParams.get('client_id')} ${u.searchParams.get('scope')}`)
    const code = `code-${++n}`
    codes.set(code, { challenge: u.searchParams.get('code_challenge')!, redirect: u.searchParams.get('redirect_uri')! })
    const back = new URL(u.searchParams.get('redirect_uri')!)
    back.searchParams.set('code', code)
    back.searchParams.set('state', u.searchParams.get('state')!)
    change(back)
    void fetch(back).then((r) => r.text()).catch(() => {})
  }
  return { url: `${base}/mcp`, live, log, browser }
}

function setup(url: string) {
  const kept = new Map<string, string>()
  const oauth = new McpOAuth({ get: (id) => kept.get(id), set: (id, v) => void (v === null ? kept.delete(id) : kept.set(id, v)) })
  const m = new McpManager({ oauth })
  closers.push(() => m.close())
  const config: McpServerConfig = { ...ELEVENLABS_SERVER, url } as McpServerConfig
  return { oauth, m, config, kept }
}

describe('signing in to a tool server', () => {
  it('asks for a sign-in, connects after it, renews the token by itself, and asks again when it ended', async () => {
    const s = await accountServer()
    const { oauth, m, config, kept } = setup(s.url)
    await m.sync([config])
    expect(m.status()[0].state).toBe('signIn')
    // Looking costs nothing: no registration, no browser.
    expect(s.log).toEqual([])

    await oauth.signIn(config.id, s.url, { openUrl: (u) => s.browser(u) })
    expect(s.log).toEqual(['register', expect.stringMatching(/^open client-1 make$/), 'authorization_code'])
    await m.sync([config])
    expect(m.status()[0].state).toBe('ready')
    // Its tools are for the media tools, not for chats.
    expect(m.tools()).toEqual([])
    const door = m.door(config.id)!
    expect(door.tools.map((t) => t.name)).toEqual(['creative_generate_speech'])

    s.live.clear()
    const [a, b] = await Promise.all([door.call('creative_generate_speech', { text: 'one' }), door.call('creative_generate_speech', { text: 'two' })])
    expect([a.text, b.text].map((t) => t.split('\n')[0])).toEqual(['made one', 'made two'])
    expect(a.media).toEqual([{ mediaType: 'audio/mpeg', bytes: new Uint8Array([0, 0, 0]) }])
    expect(s.log.filter((l) => l === 'refresh_token')).toHaveLength(1)

    s.live.clear()
    kept.set(config.id, kept.get(config.id)!.replace('"refresh_token":"refresh"', '"refresh_token":"old"'))
    await expect(door.call('creative_generate_speech', { text: 'x' })).rejects.toThrow()
    expect(m.status()[0].state).toBe('signIn')
    expect(m.door(config.id)).toBeNull()
  })

  it('turns away an answer that is not its own', async () => {
    const s = await accountServer()
    const { oauth, config } = setup(s.url)
    await expect(oauth.signIn(config.id, s.url, { openUrl: (u) => s.browser(u, (b) => b.searchParams.set('state', 'other')) })).rejects.toThrow(/did not belong/)
    expect(oauth.signedIn(config.id, s.url)).toBe(false)
    await expect(oauth.signIn(config.id, s.url, { openUrl: (u) => s.browser(u, (b) => (b.searchParams.delete('code'), b.searchParams.set('error', 'access_denied'))) })).rejects.toThrow(/declined/)
  })

  it('can be cancelled, and forgets the account', async () => {
    const s = await accountServer()
    const { oauth, config, kept } = setup(s.url)
    const p = oauth.signIn(config.id, s.url, { openUrl: () => void setTimeout(() => oauth.cancel(config.id), 5) })
    await expect(p).rejects.toThrow(/cancelled/)
    await oauth.signIn(config.id, s.url, { openUrl: (u) => s.browser(u) })
    expect(oauth.signedIn(config.id, s.url)).toBe(true)
    // Another address at the same id is another account.
    expect(oauth.signedIn(config.id, 'https://other.example/mcp')).toBe(false)
    oauth.signOut(config.id)
    expect(kept.size).toBe(0)
  })

  it('shows its public card where apps cannot register', async () => {
    const s = await accountServer({ register: false })
    const { oauth, config } = setup(s.url)
    await oauth.signIn(config.id, s.url, { openUrl: (u) => s.browser(u) })
    expect(s.log[0]).toMatch(/^open https:\/\/cdn\.jsdelivr\.net\/gh\/Parzival-Samanyolu\/nino@main\/oauth\/client\.json/)
    const card = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../../oauth/client.json', import.meta.url)), 'utf8')) as { client_id: string }
    expect(s.log[0]).toContain(card.client_id)
  })
})

describe('files a tool server sends', () => {
  it('are kept and shown in the chat', async () => {
    const s = await accountServer()
    const { oauth, m, config } = setup(s.url)
    await oauth.signIn(config.id, s.url, { openUrl: (u) => s.browser(u) })
    await m.sync([{ ...config, media: undefined } as McpServerConfig])
    const dir = tmpDir()
    const media = { vision: true, keep: (_b: Uint8Array, type: string) => path.join(dir, `a.${type.split('/')[1]}`) } as unknown as MediaAccess
    const r = await m.tools()[0].execute({ text: 'hi' }, ctx(dir, { media }))
    expect(r.content).toMatch(/^made hi\n\[audio saved to .*a\.mpeg\]$/)
    expect(r.display).toMatchObject({ kind: 'media', media: 'audio', provider: 'ElevenLabs', bytes: 3 })
  })
})
