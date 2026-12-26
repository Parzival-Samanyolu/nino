import crypto from 'node:crypto'
import http from 'node:http'
import { auth, extractWWWAuthenticateParams, UnauthorizedError, type OAuthClientProvider, type OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js'
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'

// Signing in to a tool server with the account the user has there (the MCP authorization spec:
// OAuth with PKCE, in the user's own browser). The SDK does the protocol; this keeps what it
// needs between runs, in the same store as API keys, and listens for the browser to come back.

/** This app's public card for servers that identify apps by address instead of registering them. */
export const CLIENT_CARD = 'https://cdn.jsdelivr.net/gh/Parzival-Samanyolu/nino@main/oauth/client.json'
/** The card names these addresses, so they are tried first. */
export const CALLBACK_PORTS = [42813, 42814, 42815]
const CALLBACK_PATH = '/callback'
const TIMEOUT_MS = 5 * 60_000

export interface McpAuthStore {
  get(serverId: string): string | undefined
  set(serverId: string, value: string | null): void
}

interface Saved {
  /** The server this belongs to; another address at the same id starts over. */
  url: string
  client?: OAuthClientInformationMixed
  /** Where the client said the browser comes back to. */
  redirect?: string
  tokens?: OAuthTokens
  discovery?: OAuthDiscoveryState
}

export interface McpSignInOptions {
  openUrl(url: string): void | Promise<void>
  signal?: AbortSignal
  timeoutMs?: number
}

export class McpOAuth {
  private readonly running = new Map<string, AbortController>()
  private readonly refreshing = new Map<string, Promise<{ status: number; headers: Headers; body: string }>>()

  constructor(
    private readonly store: McpAuthStore,
    private readonly f: FetchLike = (url, init) => fetch(url, init),
  ) {}

  private read(id: string, url: string): Saved {
    try {
      const s = JSON.parse(this.store.get(id) ?? '') as Saved
      if (s?.url === url) return s
    } catch {
      /* nothing kept */
    }
    return { url }
  }

  private write(id: string, url: string, change: Partial<Saved>): void {
    this.store.set(id, JSON.stringify({ ...this.read(id, url), ...change }))
  }

  signedIn(id: string, url: string): boolean {
    return !!this.read(id, url).tokens
  }

  signOut(id: string): void {
    this.running.get(id)?.abort(new Error('Signed out.'))
    this.store.set(id, null)
  }

  cancel(id: string): void {
    this.running.get(id)?.abort(new Error('Sign-in cancelled.'))
  }

  /** Two calls that find the access token too old at the same time renew it once: a renewal can end the old one. */
  readonly fetch: FetchLike = async (url, init) => {
    const body = init?.body instanceof URLSearchParams ? init.body : undefined
    if (body?.get('grant_type') !== 'refresh_token') return this.f(url, init)
    const key = `${url} ${body.get('refresh_token')}`
    let run = this.refreshing.get(key)
    if (!run) {
      run = this.f(url, init).then(async (r) => ({ status: r.status, headers: r.headers, body: await r.text() }))
      this.refreshing.set(key, run)
      const later = () => setTimeout(() => this.refreshing.delete(key), 10_000).unref()
      run.then(later, later)
    }
    const r = await run
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json' } })
  }

  /** For a connection: sends the token and renews it. It never opens a browser; a sign-in that ended is an UnauthorizedError. */
  provider(id: string, url: string): OAuthClientProvider {
    return this.make(id, url, this.read(id, url).redirect ?? redirectFor(CALLBACK_PORTS[0]), () => {
      throw new UnauthorizedError('The sign-in ended.')
    })
  }

  private make(id: string, url: string, redirect: string, open: (u: URL) => void | Promise<void>, state?: string): OAuthClientProvider {
    const read = () => this.read(id, url)
    const write = (c: Partial<Saved>) => this.write(id, url, c)
    let verifier = ''
    return {
      redirectUrl: redirect,
      // Registering is what works without a public card, so the card is for servers that take nothing else.
      get clientMetadataUrl() {
        return read().discovery?.authorizationServerMetadata?.registration_endpoint ? undefined : CLIENT_CARD
      },
      clientMetadata: {
        client_name: 'Nino',
        client_uri: 'https://github.com/Parzival-Samanyolu/nino',
        redirect_uris: [redirect],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      ...(state && { state: () => state }),
      clientInformation: () => {
        const s = read()
        return s.redirect === redirect ? s.client : undefined
      },
      saveClientInformation: (client) => write({ client, redirect }),
      tokens: () => read().tokens,
      saveTokens: (tokens) => write({ tokens }),
      redirectToAuthorization: open,
      saveCodeVerifier: (v) => void (verifier = v),
      codeVerifier: () => verifier,
      saveDiscoveryState: (discovery) => write({ discovery }),
      discoveryState: () => read().discovery,
      invalidateCredentials: (scope) => {
        if (scope === 'all') this.store.set(id, JSON.stringify({ url }))
        else if (scope === 'client') write({ client: undefined })
        else if (scope === 'tokens') write({ tokens: undefined })
        else if (scope === 'discovery') write({ discovery: undefined })
      },
    }
  }

  /** Opens the server's sign-in in the user's browser and waits for them to come back. */
  async signIn(id: string, url: string, o: McpSignInOptions): Promise<void> {
    this.cancel(id)
    const ac = new AbortController()
    this.running.set(id, ac)
    const stop = () => ac.abort(o.signal?.reason ?? new Error('Sign-in cancelled.'))
    o.signal?.addEventListener('abort', stop, { once: true })
    const timer = setTimeout(() => ac.abort(new Error('The sign-in took too long. Try again.')), o.timeoutMs ?? TIMEOUT_MS)
    let server: http.Server | undefined
    try {
      server = await listen()
      const { port } = server.address() as { port: number }
      const state = crypto.randomBytes(32).toString('base64url')
      this.write(id, url, { tokens: undefined, discovery: undefined })
      // What the server says when it refuses names where to sign in and what to ask for.
      const refusal = await this.f(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'ping' }),
        signal: ac.signal,
      })
      await refusal.body?.cancel().catch(() => {})
      const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(refusal)
      const back = callback(server, ac.signal)
      back.catch(() => {})
      const provider = this.make(id, url, redirectFor(port), async (u) => {
        if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1')) throw new Error('The server gave an address that is not secure.')
        await o.openUrl(u.href)
      }, state)
      const opts = { serverUrl: url, resourceMetadataUrl, ...(scope && { scope }), fetchFn: this.fetch }
      if ((await untilAborted(auth(provider, opts), ac.signal)) === 'AUTHORIZED') return
      const { params, respond } = await back
      try {
        if (params.get('state') !== state) throw new Error('The answer did not belong to this sign-in. Try again.')
        const code = params.get('code')
        if (!code) throw new Error(params.get('error') === 'access_denied' ? 'The sign-in was declined.' : `The sign-in did not finish${params.get('error') ? ` (${params.get('error')!.slice(0, 100)})` : ''}.`)
        await untilAborted(auth(provider, { ...opts, authorizationCode: code }), ac.signal)
        respond(true)
      } catch (e) {
        respond(false)
        throw e
      }
    } finally {
      clearTimeout(timer)
      o.signal?.removeEventListener('abort', stop)
      if (this.running.get(id) === ac) this.running.delete(id)
      server?.close()
    }
  }
}

const redirectFor = (port: number) => `http://127.0.0.1:${port}${CALLBACK_PATH}`

function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error)
    const stop = () => reject(signal.reason as Error)
    signal.addEventListener('abort', stop, { once: true })
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

async function listen(): Promise<http.Server> {
  for (const port of [...CALLBACK_PORTS, 0]) {
    const server = http.createServer()
    const ok = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false))
      server.listen(port, '127.0.0.1', () => resolve(true))
    })
    if (ok) return server
  }
  throw new Error('No free port for the sign-in to come back to.')
}

const page = (ok: boolean) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Nino</title>
<body style="font:16px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#222">
<h1 style="font-size:1.25rem">${ok ? 'Signed in' : 'Sign-in didn’t finish'}</h1>
<p>${ok ? 'You can close this tab.' : 'Go back to the app and try again.'}</p></body></html>`

function callback(server: http.Server, signal: AbortSignal): Promise<{ params: URLSearchParams; respond: (ok: boolean) => void }> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason as Error)
    if (signal.aborted) return stop()
    signal.addEventListener('abort', stop, { once: true })
    let done = false
    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== CALLBACK_PATH || done) return void res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
      done = true
      signal.removeEventListener('abort', stop)
      resolve({ params: url.searchParams, respond: (ok) => void res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end(page(ok)) })
    })
  })
}
