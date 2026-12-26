import fs from 'node:fs'
import path from 'node:path'
import {
  extFor,
  freePath,
  IMAGE_TYPES,
  MEDIA_ACCOUNTS,
  MEDIA_EXT,
  MEDIA_KINDS,
  mediaClass,
  MediaError,
  mediaFileName,
  mediaModels,
  mediaTargets,
  mediaVoice,
  pictureSize,
  runMedia,
  type AccountCooldowns,
  type MediaInput,
  type MediaJob,
  type MediaModel,
  type MediaOutput,
  type MediaTarget,
  type Settings,
  type UsageRecord,
} from '@harness/core'
import type { MediaCreateRequest, MediaItem, MediaJobView, MediaOptions, MediaSourceView, MediaVoice } from '../shared/ipc'
import { AppError } from './i18n'
import type { MediaAccounts } from './media-accounts'

const MAX_ITEMS = 1000

interface Job {
  view: MediaJobView
  stop: AbortController
}

/** What was made on the Media page or in a chat, and what is being made. The page's files are in `<data>/media`, with the list. */
export class MediaStudio {
  private items: MediaItem[]
  private readonly running = new Map<string, Job>()
  private failed: MediaJobView[] = []
  /** Pictures picked from outside the gallery this run; the page may show them. */
  private readonly picked = new Set<string>()
  private readonly files: Set<string>
  private count = 0

  constructor(
    private readonly dir: string,
    private readonly deps: {
      settings: () => Settings
      key: (keyId: string) => string | undefined
      cooldowns?: AccountCooldowns
      accounts: MediaAccounts
      record: (r: UsageRecord) => void
      changed: (jobs: MediaJobView[], items?: MediaItem[]) => void
      fetch?: typeof fetch
      pollMs?: number
    },
  ) {
    this.items = this.load()
    this.files = new Set(this.items.map((i) => i.file))
  }

  private get indexFile() {
    return path.join(this.dir, 'index.json')
  }

  private load(): MediaItem[] {
    try {
      const raw = JSON.parse(fs.readFileSync(this.indexFile, 'utf8')) as MediaItem[]
      return Array.isArray(raw) ? raw.filter((i) => i && typeof i.file === 'string' && fs.existsSync(i.file)) : []
    } catch {
      return []
    }
  }

  private save() {
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(this.indexFile, JSON.stringify(this.items, null, 1))
    this.deps.changed(this.jobs(), this.items)
  }

  private targets(kind: MediaItem['kind']): MediaTarget[] {
    return mediaTargets(this.deps.settings(), kind, this.deps.key, this.deps.cooldowns, this.deps.accounts.sources())
  }

  /** What is connected, with its models. Keys stay here. */
  options(): MediaOptions {
    const settings = this.deps.settings()
    const live = this.deps.accounts.sources().openrouter
    const sources = new Map<string, MediaSourceView>()
    const use: MediaOptions['use'] = {}
    let voice: MediaOptions['voice'] = null
    for (const kind of MEDIA_KINDS) {
      const targets = this.targets(kind)
      if (targets[0]) use[kind] = { providerId: targets[0].providerId, model: targets[0].model }
      if (kind === 'speech' && targets[0]) voice = mediaVoice(settings, targets[0]) ?? null
      for (const t of targets) {
        const pays = t.provider === 'antigravity' ? 'plan' : t.provider === 'elevenlabs' ? 'credits' : 'each'
        const s = sources.get(t.providerId) ?? { id: t.providerId, name: t.providerName, provider: t.provider, pays, models: [], ...(t.signedOut && { signedOut: true }) }
        const more = [...mediaModels(t.provider, kind, live), ...(t.info ? [t.info] : [{ id: t.model, name: t.model, kinds: [kind] } satisfies MediaModel])]
        for (const m of more) if (!s.models.some((x) => x.id === m.id)) s.models.push(m)
        sources.set(t.providerId, s)
      }
    }
    // Accounts first, then keys in the order of the settings.
    const order = [...MEDIA_ACCOUNTS.filter((x) => x === 'antigravity'), ...settings.providers.map((p) => p.id), 'elevenlabs']
    return {
      sources: [...sources.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
      use,
      voice,
      elevenLabs: this.deps.accounts.elevenLabs(),
      defaults: { quality: settings.media.quality, videoSeconds: settings.media.videoSeconds },
    }
  }

  async voices(sourceId: string): Promise<MediaVoice[]> {
    if (sourceId === 'elevenlabs') return (await this.deps.accounts.elevenVoices()).map((v) => ({ id: v.id, name: v.name, ...(v.about && { about: v.about }), ...(v.preview && { sample: true }) }))
    const t = this.targets('speech').find((x) => x.providerId === sourceId)
    return (t?.info?.voices ?? []).map((v) => ({ id: v, name: v.charAt(0).toUpperCase() + v.slice(1) }))
  }

  list(): MediaItem[] {
    return this.items
  }

  jobs(): MediaJobView[] {
    return [...[...this.running.values()].map((j) => j.view), ...this.failed].sort((a, b) => b.startedAt - a.startedAt)
  }

  /** Whether the page may load this file: one made here or in a chat, or picked this run. */
  owns(file: string): boolean {
    const abs = path.resolve(file)
    const rel = path.relative(this.dir, abs)
    return (!rel.startsWith('..') && !path.isAbsolute(rel)) || this.picked.has(abs) || this.files.has(abs)
  }

  /** Remembers pictures the user picked, so the page can show them. */
  allowPicked(files: string[]): { path: string; name: string }[] {
    return files
      .filter((f) => IMAGE_TYPES[path.extname(f).toLowerCase()] && IMAGE_TYPES[path.extname(f).toLowerCase()] !== 'image/gif')
      .map((f) => {
        const abs = path.resolve(f)
        this.picked.add(abs)
        return { path: abs, name: path.basename(abs) }
      })
  }

  private readImage(file: string): MediaInput {
    const abs = path.resolve(file)
    const mediaType = IMAGE_TYPES[path.extname(abs).toLowerCase()]
    if (!mediaType || !this.owns(abs)) throw new AppError('main.error.mediaInput', { name: path.basename(abs) })
    const data = fs.readFileSync(abs)
    if (data.length > 20 * 1024 * 1024) throw new AppError('main.error.mediaInput', { name: path.basename(abs) })
    return { name: path.basename(abs), mediaType, base64: data.toString('base64') }
  }

  /** Starts what was asked for. Each result, and each failure, comes by itself. */
  create(req: MediaCreateRequest): void {
    const settings = this.deps.settings()
    const from = req.from ? this.items.find((i) => i.id === req.from) : undefined
    const images = [...(from ? [from.file] : []), ...(Array.isArray(req.images) ? req.images : [])].slice(0, 4).map((f) => this.readImage(String(f)))
    // A picture that goes along makes it a change.
    const kind = req?.kind === 'image' && images.length ? 'edit' : req?.kind
    if (!MEDIA_KINDS.includes(kind)) throw new AppError('main.error.mediaKind')
    const text = String(req.prompt ?? '').trim().slice(0, 4000)
    if (!text) throw new AppError('main.error.mediaPrompt')
    if (kind === 'edit' && !images.length) throw new AppError('main.error.mediaNeedsImage')
    const target = this.targets(kind)[0]
    if (!target) throw new AppError('main.error.mediaNoProvider')

    const shape = req.shape === 'landscape' || req.shape === 'portrait' || req.shape === 'square' ? req.shape : undefined
    const quality = req.quality === 'low' || req.quality === 'medium' || req.quality === 'high' ? req.quality : settings.media.quality
    const seconds = Number(req.seconds) > 0 ? Math.min(300, Math.round(Number(req.seconds))) : undefined
    const voice = kind === 'speech' ? mediaVoice(settings, target) : undefined
    const job: MediaJob =
      kind === 'image'
        ? { kind, prompt: text, shape: shape ?? 'square', quality, transparent: !!req.transparent }
        : kind === 'edit'
          ? { kind, prompt: text, images, shape, quality }
          : kind === 'speech'
            ? { kind, text, voice: voice?.id, style: String(req.style ?? '').trim().slice(0, 600) || undefined }
            : kind === 'video'
              ? { kind, prompt: text, image: images[0], seconds: seconds ?? settings.media.videoSeconds, shape: shape === 'portrait' ? 'portrait' : 'landscape' }
              : { kind, prompt: text, seconds }
    const project = settings.projects.some((p) => p.id === req.project) ? req.project : from?.project
    const count = kind === 'image' ? Math.max(1, Math.min(4, Math.round(Number(req.count)) || 1)) : 1
    for (let n = 0; n < count; n++) {
      const view: MediaJobView = {
        id: `job-${Date.now().toString(36)}-${++this.count}`,
        kind,
        prompt: text,
        state: 'running',
        provider: target.provider,
        providerName: target.providerName,
        modelName: target.info?.name ?? target.model,
        ...(shape && { shape }),
        ...(from && kind === 'edit' && { root: from.root ?? from.id }),
        ...(project && { project }),
        startedAt: Date.now(),
      }
      void this.work(view, target, job, { from: kind === 'edit' ? from : undefined, voice: voice?.name ?? (kind === 'speech' ? target.info?.voices?.[0] : undefined) })
    }
    this.deps.changed(this.jobs())
  }

  private async work(view: MediaJobView, target: MediaTarget, job: MediaJob, more: { from?: MediaItem; voice?: string }): Promise<void> {
    const stop = new AbortController()
    this.running.set(view.id, { view, stop })
    try {
      const out = await runMedia(target, job, {
        signal: stop.signal,
        fetch: this.deps.fetch,
        pollMs: this.deps.pollMs,
        accounts: this.deps.accounts.run,
        progress: (text) => {
          view.text = text
          this.deps.changed(this.jobs())
        },
      })
      this.deps.record({ ts: Date.now(), sessionId: 'media', providerId: target.providerId, modelId: out.model, promptTokens: 0, completionTokens: 0, cachedTokens: 0, cost: out.cost })
      const file = this.keep(out.bytes, out.mediaType, view.prompt)
      this.running.delete(view.id)
      this.add({ kind: view.kind, prompt: view.prompt, file, out, provider: target.providerName, modelName: out.model === target.model ? target.info?.name : undefined, project: view.project, voice: more.voice, ...(more.from && { from: more.from.id, root: more.from.root ?? more.from.id }) })
    } catch (e) {
      this.running.delete(view.id)
      if (!stop.signal.aborted) {
        const { code, reset } = e instanceof MediaError ? e : { code: undefined, reset: undefined }
        const failed: MediaJobView = { ...view, state: 'failed', error: (e as Error).message, ...(code && { code }), ...(reset && { reset }) }
        // Several that failed for the same reason say it once.
        this.failed = [failed, ...this.failed.filter((f) => !(code && f.code === code && f.provider === view.provider))].slice(0, 10)
      }
      this.deps.changed(this.jobs())
    }
  }

  /** Puts bytes into the media folder under a name from the words. */
  keep(bytes: Uint8Array, mediaType: string, words: string, sub = ''): string {
    const dir = path.join(this.dir, sub)
    fs.mkdirSync(dir, { recursive: true })
    const file = freePath(path.join(dir, mediaFileName(words, extFor(mediaType))))
    fs.writeFileSync(file, bytes)
    return file
  }

  /** Adds something that was made, here or in a chat. */
  add(x: { kind: MediaItem['kind']; prompt: string; file: string; out: Omit<MediaOutput, 'bytes'> & { bytes: { length: number } }; provider: string } & Partial<Pick<MediaItem, 'modelName' | 'project' | 'chat' | 'voice' | 'from' | 'root'>>): MediaItem {
    const { out } = x
    const size = out.mediaType.startsWith('image/') ? pictureSize(new Uint8Array(fs.readFileSync(x.file))) : undefined
    const item: MediaItem = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      kind: x.kind,
      prompt: x.prompt.slice(0, 4000),
      file: path.resolve(x.file),
      mediaType: out.mediaType,
      bytes: out.bytes.length,
      provider: x.provider,
      model: out.model,
      ...(x.modelName && { modelName: x.modelName }),
      cost: out.cost,
      ...(out.paid && { paid: out.paid }),
      ...(out.seconds && { seconds: out.seconds }),
      ...size,
      ...(out.note && { note: out.note.slice(0, 1000) }),
      ...(x.voice && { voice: x.voice }),
      ...(x.from && { from: x.from, root: x.root }),
      ...(x.chat && { chat: x.chat }),
      ...(x.project && { project: x.project }),
      createdAt: Date.now(),
    }
    this.items = [item, ...this.items].slice(0, MAX_ITEMS)
    this.files.add(item.file)
    this.save()
    return item
  }

  /** Stops one that runs, or puts a failed one away. */
  cancel(id: string): void {
    const job = this.running.get(id)
    if (job) job.stop.abort(new Error('Cancelled'))
    else {
      this.failed = this.failed.filter((f) => f.id !== id)
      this.deps.changed(this.jobs())
    }
  }

  front(id: string): void {
    this.items = this.items.map((i) => (i.id === id ? { ...i, front: Date.now() } : i))
    this.save()
  }

  /** Deletes an item. A file a chat saved in a project's folder stays there. */
  remove(id: string): void {
    const item = this.items.find((i) => i.id === id)
    if (!item) return
    this.items = this.items.filter((i) => i.id !== id)
    const rel = path.relative(this.dir, item.file)
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) fs.rmSync(item.file, { force: true })
    this.save()
  }

  /** Copies an item into a folder (the project's media folder); returns the new path. */
  copyTo(id: string, folder: string): string {
    const item = this.get(id)
    if (!item || !fs.existsSync(item.file)) throw new AppError('main.error.mediaGone')
    fs.mkdirSync(folder, { recursive: true })
    const target = freePath(path.join(folder, path.basename(item.file)))
    fs.copyFileSync(item.file, target)
    return target
  }

  /** Copies an item to a path the user picked. */
  copyFile(id: string, target: string): void {
    const item = this.get(id)
    if (!item || !fs.existsSync(item.file)) throw new AppError('main.error.mediaGone')
    fs.copyFileSync(item.file, target)
  }

  get(id: string): MediaItem | undefined {
    return this.items.find((i) => i.id === id)
  }

  dispose() {
    for (const { stop } of this.running.values()) stop.abort(new Error('Closing'))
  }
}

/** Files the media protocol serves: known media types only. */
export function isMediaFile(file: string): boolean {
  const ext = path.extname(file).toLowerCase()
  return Object.values(MEDIA_EXT).includes(ext) && !!mediaClass(Object.entries(MEDIA_EXT).find(([, e]) => e === ext)?.[0] ?? '')
}
