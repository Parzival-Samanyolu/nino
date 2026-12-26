import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import path from 'node:path'
import { killTree } from '../tools/jobs.js'

// The Agent Client Protocol, version 1, from the client's side: JSON-RPC 2.0, one message per line,
// over the stdin and stdout of a program that runs its own agent (https://agentclientprotocol.com).

export const ACP_VERSION = 1
export const AUTH_REQUIRED = -32000

export class AcpError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
    this.name = 'AcpError'
  }
}

type Json = Record<string, unknown>
interface Handlers {
  /** A notification from the program, such as `session/update`. */
  notify: (method: string, params: Json) => void
  /** A request from the program. The result is sent back; a throw becomes an error reply. */
  request: (method: string, params: Json) => Promise<unknown>
  /** The program ended by itself. `detail` is the end of what it wrote to stderr. */
  exit: (code: number | null, detail: string) => void
}

/** Longest line kept while waiting for its end; a program that never ends one isn't speaking ACP. */
const MAX_LINE = 64 * 1024 * 1024

export class AcpClient {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer?: NodeJS.Timeout }>()
  private next = 0
  private buffer = ''
  private stderr = ''
  private closed = false

  constructor(file: string, args: string[], cwd: string, private readonly on: Handlers, env: NodeJS.ProcessEnv = process.env) {
    const clean = { ...env }
    // Electron's own variables would change how a Node program starts.
    delete clean.ELECTRON_RUN_AS_NODE
    delete clean.ELECTRON_RENDERER_URL
    // A Windows command file needs its shell, which splits an unquoted path at its spaces.
    const shell = /\.(cmd|bat)$/i.test(path.basename(file))
    this.child = spawn(shell ? `"${file}"` : file, args, { cwd, env: clean, stdio: 'pipe', windowsHide: true, shell })
    this.child.stdout.setEncoding('utf8')
    this.child.stdout.on('data', (d: string) => this.read(d))
    this.child.stderr.setEncoding('utf8')
    this.child.stderr.on('data', (d: string) => (this.stderr = (this.stderr + d).slice(-2000)))
    // Writing to a program that just ended: its exit is reported below.
    this.child.stdin.on('error', () => {})
    this.child.on('error', (e) => this.end(null, e.message))
    this.child.on('close', (code) => this.end(code, this.stderr.trim()))
  }

  get pid(): number | undefined {
    return this.child.pid
  }

  request<T = Json>(method: string, params: Json, timeoutMs?: number): Promise<T> {
    if (this.closed) return Promise.reject(new AcpError(0, 'The program is not running.'))
    const id = ++this.next
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            this.waiting.delete(id)
            reject(new AcpError(0, `No answer to ${method} within ${Math.round(timeoutMs / 1000)} seconds.`))
          }, timeoutMs)
        : undefined
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.write({ id, method, params })
    })
  }

  notify(method: string, params: Json): void {
    if (!this.closed) this.write({ method, params })
  }

  /** Ends the program; no `exit` is reported for it. */
  dispose(): void {
    if (this.closed) return
    this.settle(new AcpError(0, 'Closed.'))
    this.child.stdin.end()
    // On Windows the child can be the shell of a command file: end what it started too.
    if (process.platform === 'win32') killTree(this.child.pid)
    else this.child.kill()
  }

  private write(message: Json) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }

  private read(data: string) {
    this.buffer += data
    if (this.buffer.length > MAX_LINE) return this.dispose()
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      let m: Json
      try {
        m = JSON.parse(line) as Json
      } catch {
        continue // Stray output, not a message.
      }
      if (m && typeof m === 'object') this.receive(m)
    }
  }

  private receive(m: Json) {
    if (typeof m.method === 'string') {
      const params = (m.params ?? {}) as Json
      if (m.id === undefined || m.id === null) return this.on.notify(m.method, params)
      this.on.request(m.method, params).then(
        (result) => !this.closed && this.write({ id: m.id, result: result ?? {} }),
        (e: Error) => !this.closed && this.write({ id: m.id, error: { code: e instanceof AcpError ? e.code : -32603, message: e.message } }),
      )
      return
    }
    const w = this.waiting.get(m.id as number)
    if (!w) return
    this.waiting.delete(m.id as number)
    clearTimeout(w.timer)
    const error = m.error as { code?: number; message?: string } | undefined
    if (error) w.reject(new AcpError(error.code ?? 0, error.message ?? 'The program answered with an error.'))
    else w.resolve(m.result ?? {})
  }

  private settle(e: Error) {
    this.closed = true
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer)
      w.reject(e)
    }
    this.waiting.clear()
  }

  private end(code: number | null, detail: string) {
    if (this.closed) return
    this.settle(new AcpError(0, detail || 'The program ended.'))
    this.on.exit(code, detail)
  }
}
