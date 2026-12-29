import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  antigravityFolder,
  antigravityImage,
  elevenJob,
  elevenVoices,
  ELEVENLABS_SERVER,
  fetchOpenRouterMedia,
  MediaError,
  newestPicture,
  type ElevenVoice,
  type McpManager,
  type McpOAuth,
  type MediaAccount,
  type MediaCallOptions,
  type MediaModel,
  type MediaSources,
  type Provider,
  type Usage,
} from '@harness/core'
import type { MediaElevenLabs } from '../shared/ipc'
import { tm } from './i18n'
import { log } from './logger'

const DAY_MS = 86_400_000
const MAX_PREVIEW = 5 * 1024 * 1024

interface Deps {
  dir: string
  /** The Antigravity program while its Google account is signed in, else null. */
  antigravity: () => string | null
  /** It was connected here before, so pictures don't move to something paid when it's signed out. */
  knowsAntigravity: () => boolean
  mcp: McpManager
  oauth: McpOAuth
  /** Whether the ElevenLabs server is in the settings; `add` puts it there and connects. */
  hasElevenLabs: () => boolean
  addElevenLabs: () => Promise<void>
  /** The chat model that fills in what ElevenLabs' tools ask for. */
  brain: () => { provider: Provider; model: string; used: (u: Usage) => void } | null
  usesOpenRouter: () => boolean
  changed: () => void
  fetch?: typeof fetch
}

/** What makes media besides the providers' keys: the Gemini account, the ElevenLabs account, and OpenRouter's list of models as it is today. */
export class MediaAccounts {
  private list: MediaModel[] | undefined
  private listAt = 0
  private listing = false
  private line: Promise<unknown> = Promise.resolve()
  private voices: ElevenVoice[] | null = null
  private signing = false
  private problem = ''

  constructor(private readonly d: Deps) {
    try {
      const saved = JSON.parse(fs.readFileSync(this.listFile, 'utf8')) as { at: number; models: MediaModel[] }
      if (Array.isArray(saved.models) && saved.models.every((m) => typeof m?.id === 'string' && Array.isArray(m.kinds))) [this.list, this.listAt] = [saved.models, saved.at]
    } catch {
      /* fetched when it's first needed */
    }
  }

  private get listFile() {
    return path.join(this.d.dir, 'openrouter-models.json')
  }

  /** Read before each job and each look at the choices. */
  readonly sources = (): MediaSources => {
    void this.refresh()
    return {
      accounts: { antigravity: { name: 'Gemini', ready: !!this.d.antigravity(), known: this.d.knowsAntigravity() }, elevenlabs: { name: 'ElevenLabs', ready: !!this.d.mcp.door(ELEVENLABS_SERVER.id), known: this.d.hasElevenLabs() } },
      openrouter: this.list,
    }
  }

  /** OpenRouter's models and prices, once a day and only for someone who uses it. The lists are public; no key goes along. */
  private async refresh() {
    if (this.listing || !this.d.usesOpenRouter() || Date.now() - this.listAt < DAY_MS) return
    this.listing = true
    try {
      const got = await fetchOpenRouterMedia(this.d.fetch, undefined, AbortSignal.timeout(20_000))
      // Offline: look again in a while.
      this.listAt = got ? Date.now() : Date.now() - DAY_MS + 10 * 60_000
      if (!got) return
      this.list = got
      fs.mkdirSync(this.d.dir, { recursive: true })
      fs.writeFileSync(this.listFile, JSON.stringify({ at: this.listAt, models: got }))
      this.d.changed()
    } finally {
      this.listing = false
    }
  }

  readonly run: NonNullable<MediaCallOptions['accounts']> = {
    // One at a time, so pictures that wait don't start once the plan's allowance is used up.
    antigravity: (job, o) => {
      const mine = this.line.then(() => {
        o.signal?.throwIfAborted()
        const program = this.d.antigravity()
        if (!program) throw new MediaError('Your Gemini account is signed out.', 401, 'signIn')
        return antigravityImage(program, job, { signal: o.signal })
      })
      this.line = mine.catch(() => {})
      return mine
    },
    elevenlabs: async (job, o) => {
      const door = this.d.mcp.door(ELEVENLABS_SERVER.id)
      if (!door) throw new MediaError('Your ElevenLabs account is signed out.', 401, 'signIn')
      if (job.kind === 'speech' && job.voice) {
        // A voice said by its name in a chat.
        const wanted = job.voice
        const v = (await this.elevenVoices()).find((x) => x.id === wanted || x.name.toLowerCase() === wanted.toLowerCase())
        if (v) job = { ...job, voice: v.id }
      }
      return elevenJob(door, job, { signal: o.signal, progress: o.progress, fetch: this.d.fetch, brain: this.d.brain() ?? undefined })
    },
  }

  async elevenVoices(): Promise<ElevenVoice[]> {
    if (this.voices) return this.voices
    const door = this.d.mcp.door(ELEVENLABS_SERVER.id)
    const got = door ? await elevenVoices(door, AbortSignal.timeout(30_000)).catch(() => []) : []
    if (got.length) this.voices = got
    return got
  }

  /** A voice's own sample, kept once fetched. Listening to it costs nothing. */
  async voicePreview(id: string): Promise<string | null> {
    const v = (await this.elevenVoices()).find((x) => x.id === id)
    if (!v?.preview) return null
    const dir = path.join(this.d.dir, 'voices')
    const file = path.join(dir, `${createHash('sha256').update(v.preview).digest('hex').slice(0, 24)}.mp3`)
    if (fs.existsSync(file)) return file
    const r = await (this.d.fetch ?? fetch)(v.preview, { signal: AbortSignal.timeout(20_000) })
    const bytes = new Uint8Array(await r.arrayBuffer())
    if (!r.ok || !/^(audio\/|application\/octet-stream|binary\/)/.test(r.headers.get('content-type') ?? '') || bytes.length > MAX_PREVIEW) return null
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, bytes)
    return file
  }

  // ---------- the ElevenLabs sign-in ----------

  elevenLabs(): MediaElevenLabs {
    if (this.signing) return { state: 'signingIn' }
    const s = this.d.mcp.status().find((x) => x.id === ELEVENLABS_SERVER.id)
    if (this.problem) return { state: 'off', error: this.problem }
    if (!s || s.state === 'off' || s.state === 'signIn') return { state: 'off' }
    return s.state === 'error' ? { state: 'error', ...(s.error && { error: s.error }) } : { state: s.state }
  }

  async connect(openUrl: (url: string) => void | Promise<void>): Promise<void> {
    if (this.signing || ELEVENLABS_SERVER.transport !== 'http') return
    this.signing = true
    this.problem = ''
    this.voices = null
    this.d.changed()
    try {
      await this.d.oauth.signIn(ELEVENLABS_SERVER.id, ELEVENLABS_SERVER.url, { openUrl })
      await this.d.addElevenLabs()
    } catch (e) {
      const why = (e as Error).message
      if (!/cancelled/i.test(why)) {
        log.warn('mcp', `ElevenLabs sign-in: ${why}`)
        this.problem = tm('main.error.signInFailed')
      }
    } finally {
      this.signing = false
      this.d.changed()
    }
  }

  cancel(): void {
    this.d.oauth.cancel(ELEVENLABS_SERVER.id)
  }

  async disconnect(): Promise<void> {
    this.d.oauth.signOut(ELEVENLABS_SERVER.id)
    this.voices = null
    this.problem = ''
    if (this.d.hasElevenLabs()) await this.d.addElevenLabs()
    this.d.changed()
  }

  // ---------- pictures the Gemini program makes in its own chats ----------

  private readonly taken = new Set<string>()

  /** The newest picture a conversation made since `since`, the first time it's asked for. */
  picture(conversation: string, since: number): string | null {
    const folder = antigravityFolder(conversation)
    const file = folder && newestPicture(folder, since)
    if (!file) return null
    const key = `${file}:${fs.statSync(file).mtimeMs}`
    if (this.taken.has(key)) return null
    this.taken.add(key)
    return file
  }
}
