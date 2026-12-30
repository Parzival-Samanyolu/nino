import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { AUTOMATION_TOOLS } from '../automations/tools.js'
import { MEDIA_TOOLS } from '../tools/media.js'
import type { Tool, ToolResult } from '../tools/types.js'
import type { AcpToolServer } from './chat.js'

// Nino's tools for a program that runs a chat (acp/chat.ts): memory, earlier chats, questions to
// you, connected email and notes, and the servers set up in Settings. They are offered as a tool
// server (Model Context Protocol) on this computer only. Every chat has its own address key, and
// every call goes through the chat's permissions, as if Nino's own agent had made it.

export const OWN_SERVER = 'nino'

/** What a program can't do by itself, or does without what the app knows. */
export const LENT_TOOLS: ReadonlySet<string> = new Set(['remember', 'forget', 'session_search', 'ask_user', 'mail_search', 'mail_read', 'mail_draft', 'notes_search', 'notes_read', 'read_settings', 'patch_settings', 'read_themes', 'make_theme', 'save_theme', 'skill', 'learn_skill', 'save_skill', ...MEDIA_TOOLS, 'overview', 'read_chat', 'start_work', 'message_work', 'review_work', 'stop_work', 'set_check', 'preview', ...AUTOMATION_TOOLS])

export interface LentTools {
  list(): Tool[]
  call(callId: string, name: string, input: unknown, signal: AbortSignal): Promise<ToolResult>
}

type Json = Record<string, unknown>
const MAX_BODY = 4 * 1024 * 1024
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

/** For a program that only starts servers itself: passes its lines on to ours. Runs as a Node program. */
const RELAY = `const http=require('node:http'),u=new URL(process.env.NINO_TOOLS_URL);require('node:readline').createInterface({input:process.stdin}).on('line',(l)=>{if(!l.trim())return;const q=http.request(u,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream',authorization:'Bearer '+process.env.NINO_TOOLS_KEY}},(r)=>{let t='';r.setEncoding('utf8');r.on('data',(d)=>(t+=d));r.on('end',()=>{if(t.trim())process.stdout.write(t.trim()+'\\n')})});q.on('error',(e)=>{let id;try{id=JSON.parse(l).id}catch{}if(id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32000,message:e.message}})+'\\n')});q.end(l)}).on('close',()=>process.exit(0))`

export class ToolLender {
  private server: http.Server | null = null
  private url = ''
  private readonly chats = new Map<string, LentTools>()
  private calls = 0

  constructor(private readonly version: string) {}

  /** The server entry for one chat. `node` runs the relay where the program can't connect by address. */
  async open(tools: LentTools, can: { http: boolean }, node = process.execPath): Promise<{ entry: AcpToolServer; close: () => void }> {
    await this.listen()
    const key = randomBytes(32).toString('hex')
    this.chats.set(key, tools)
    const entry: AcpToolServer = can.http
      ? { type: 'http', name: OWN_SERVER, url: this.url, headers: [{ name: 'Authorization', value: `Bearer ${key}` }] }
      : { name: OWN_SERVER, command: node, args: ['-e', RELAY], env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }, { name: 'NINO_TOOLS_URL', value: this.url }, { name: 'NINO_TOOLS_KEY', value: key }] }
    return { entry, close: () => void this.chats.delete(key) }
  }

  dispose(): void {
    this.chats.clear()
    this.server?.closeAllConnections()
    this.server?.close()
    this.server = null
  }

  private starting: Promise<void> | null = null
  private listen(): Promise<void> {
    return (this.starting ??= new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => void this.serve(req, res).catch(() => res.destroy()))
      server.on('error', (e) => ((this.starting = null), reject(e)))
      server.listen(0, '127.0.0.1', () => {
        this.server = server
        // It must not keep a closing app open.
        server.unref()
        this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tools`
        resolve()
      })
    }))
  }

  private chatFor(req: http.IncomingMessage): LentTools | undefined {
    const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer /, ''))
    for (const [key, chat] of this.chats) if (given.length === key.length && timingSafeEqual(given, Buffer.from(key))) return chat
    return undefined
  }

  private async serve(req: http.IncomingMessage, res: http.ServerResponse) {
    const end = (status: number, body?: unknown) => res.writeHead(status, body === undefined ? {} : { 'content-type': 'application/json' }).end(body === undefined ? undefined : JSON.stringify(body))
    // Web pages send an origin; programs don't.
    if (req.headers.origin) return end(403)
    const chat = this.chatFor(req)
    if (!chat) return end(401)
    if (req.method !== 'POST') return end(405)
    let text = ''
    req.setEncoding('utf8')
    for await (const part of req) if ((text += part).length > MAX_BODY) return end(413)
    let m: Json | Json[]
    try {
      m = JSON.parse(text)
    } catch {
      return end(400)
    }
    const gone = new AbortController()
    res.on('close', () => gone.abort())
    const answers = (await Promise.all((Array.isArray(m) ? m : [m]).map((x) => this.answer(chat, x, gone.signal)))).filter((x) => x !== null)
    if (!answers.length) return end(202)
    end(200, Array.isArray(m) ? answers : answers[0])
  }

  private async answer(chat: LentTools, m: Json, signal: AbortSignal): Promise<Json | null> {
    if (m?.id === undefined || m.id === null || typeof m.method !== 'string') return null
    const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result })
    const params = (m.params ?? {}) as Json
    switch (m.method) {
      case 'initialize':
        return ok({ protocolVersion: VERSIONS.includes(String(params.protocolVersion)) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: OWN_SERVER, version: this.version } })
      case 'ping':
        return ok({})
      case 'tools/list':
        return ok({ tools: chat.list().map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters, annotations: { readOnlyHint: t.readOnly } })) })
      case 'tools/call': {
        const name = String(params.name ?? '')
        // Only what the chat lends: a shell of Nino's, say, is not for the program.
        const r = chat.list().some((t) => t.name === name) ? await chat.call(`lent-${++this.calls}`, name, params.arguments, signal) : { content: `Unknown or unavailable tool "${name}".`, isError: true, images: undefined }
        return ok({ content: [{ type: 'text', text: r.content }, ...(r.images ?? []).map((i) => ({ type: 'image', data: i.data, mimeType: i.mediaType }))], ...(r.isError && { isError: true }) })
      }
      default:
        return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `${m.method} is not offered.` } }
    }
  }
}
