import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { killTree } from '../tools/jobs.js'
import { MediaError } from './clients.js'
import type { MediaInput, MediaJob, MediaOutput, MediaShape } from './types.js'

// Pictures on the user's Google plan: one ordinary run of Google's own Antigravity program, signed
// in by the user, for each picture. Its terms allow running it unchanged from another program and
// forbid using its sign-in elsewhere, so nothing here touches that. The plan's allowance for
// pictures is small, so a run is never repeated by itself.

const TIMEOUT_MS = 6 * 60_000
const ASPECT: Record<MediaShape, string> = { square: '1:1', landscape: '16:9', portrait: '9:16' }
const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type Json = Record<string, unknown>

/** Where the program keeps what a conversation made. */
export const antigravityFolder = (conversation: string, home = os.homedir()): string | null => (UUID.test(conversation) ? path.join(home, '.gemini', 'antigravity-cli', 'brain', conversation) : null)

/** The newest picture a conversation made since `since`, or null. */
export function newestPicture(folder: string, since: number): string | null {
  let names: string[]
  try {
    names = fs.readdirSync(folder)
  } catch {
    return null
  }
  const made = names.flatMap((n) => {
    const file = path.join(folder, n)
    const s = TYPES[path.extname(n).toLowerCase()] ? fs.lstatSync(file, { throwIfNoEntry: false }) : undefined
    return s?.isFile() && s.size > 0 && s.mtimeMs >= since - 1000 ? [{ file, at: s.mtimeMs }] : []
  })
  return made.sort((a, b) => b.at - a.at)[0]?.file ?? null
}

function promptFor(job: Extract<MediaJob, { kind: 'image' | 'edit' }>, files: string[]): string {
  return [
    'Make exactly one image: call your image generation tool once, through the image-generator subagent if you do not have the tool yourself. If the call fails for any reason, do not retry or schedule a retry; stop and report the exact error. Do not draw with code or use any other service. Do not copy, convert, inspect or open the finished image, and do not run commands.',
    ...(files.length ? [`Pass these images to the tool, in this order: ${JSON.stringify(files)}. ${files.length === 1 ? 'It is the image to change.' : 'The first is the image to change, the others are references.'}`] : []),
    ...(job.shape ? [`Requested aspect ratio: ${ASPECT[job.shape]}.`] : []),
    `Pass the image request below to the tool word for word.\nImage request:\n${job.prompt}`,
  ].join('\n')
}

/** Says what the program's last report means. It repeats no part of the report: that can quote the prompt. */
export function antigravityFailure(events: Json[]): MediaError {
  const text = JSON.stringify(events.filter((e) => e.event === 'result').map((e) => e.result)).toLowerCase()
  if (/quota exceeded|quota will reset|resource_exhausted|exhausted your capacity/.test(text)) {
    const reset = /reset after ((?:\d+[hms])+)/.exec(text)?.[1]
    return new MediaError(`Your Gemini plan's pictures are used up for now${reset ? `. They come back in ${reset.replace(/(\d+[hm])(?=\d)/g, '$1 ')}` : ''}.`, 429, 'limit', reset)
  }
  if (/no capacity available/.test(text)) return new MediaError('Google has no room for pictures right now. Try again later.', 503)
  if (/authentication required|please sign in/.test(text)) return new MediaError('Your Google account is signed out. Sign in again in Settings › Models.', 401, 'signIn')
  if (/refused|cannot help|can't help|safety|content policy/.test(text)) return new MediaError("Google's model refused this picture.")
  return new MediaError('Google sent back no picture. Change the words or try again later.')
}

/** Makes or changes one picture. `file` is the program itself. */
export async function antigravityImage(file: string, job: MediaJob, o: { signal?: AbortSignal; home?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<MediaOutput> {
  if (job.kind !== 'image' && job.kind !== 'edit') throw new MediaError('Your Gemini plan makes pictures only.')
  o.signal?.throwIfAborted()
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nino-picture-')))
  const since = Date.now()
  try {
    // The program may read only the folder it runs in without asking.
    const images: MediaInput[] = job.kind === 'edit' ? job.images : []
    const files = images.map((img, i) => {
      const ext = Object.entries(TYPES).find(([, t]) => t === img.mediaType)?.[0] ?? '.png'
      const p = path.join(dir, `image_${i + 1}${ext}`)
      fs.writeFileSync(p, Buffer.from(img.base64, 'base64'))
      return p
    })
    const args = ['--sandbox', '--mode', 'accept-edits', '--disable-slash-commands', '--input-format', 'stream-json', '--output-format', 'stream-json']
    const env = { ...(o.env ?? process.env) }
    // With a key in its surroundings the program would bill that instead of the plan.
    for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL']) delete env[k]
    const events = await run(file, args, `${JSON.stringify({ event: 'user', message: { content: promptFor(job, files) } })}\n`, dir, env, o)
    const conversation = String(events.find((e) => e.event === 'init')?.conversation_id ?? '')
    const folder = antigravityFolder(conversation, o.home)
    // A picture that was made is kept even if the run then failed: it used the allowance.
    const made = folder && newestPicture(folder, since)
    if (made) return { bytes: new Uint8Array(fs.readFileSync(made)), mediaType: TYPES[path.extname(made).toLowerCase()], model: 'nano-banana', cost: null, paid: 'plan' }
    o.signal?.throwIfAborted()
    throw antigravityFailure(events)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Runs the program with `input`, to its end. What it printed is returned also when it was stopped for taking too long. */
function run(file: string, args: string[], input: string, cwd: string, env: NodeJS.ProcessEnv, o: { signal?: AbortSignal; timeoutMs?: number }): Promise<Json[]> {
  return new Promise((resolve, reject) => {
    const shell = /\.(cmd|bat)$/i.test(path.basename(file))
    const child = spawn(shell ? `"${file}"` : file, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell })
    let out = ''
    const end = () => (process.platform === 'win32' ? killTree(child.pid) : child.kill())
    const timer = setTimeout(end, o.timeoutMs ?? TIMEOUT_MS)
    o.signal?.addEventListener('abort', end, { once: true })
    const done = () => {
      clearTimeout(timer)
      o.signal?.removeEventListener('abort', end)
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (d: string) => (out += d))
    child.stdin.on('error', () => {})
    child.on('error', () => (done(), reject(new MediaError('Antigravity could not be started. Install it again from Settings › Models.', undefined, 'signIn'))))
    child.on('close', () => {
      done()
      resolve(
        out.split('\n').flatMap((l) => {
          try {
            const v = JSON.parse(l) as Json
            return v && typeof v === 'object' ? [v] : []
          } catch {
            return []
          }
        }),
      )
    })
    child.stdin.end(input)
  })
}
