// The media APIs: OpenAI (Images, Audio), Google AI Studio (Gemini pictures, speech and Omni
// video) and OpenRouter (Images, Audio, Videos). Accounts are run by the app (`accounts`). Each
// call returns the file's bytes; saving is the caller's job.

import { openaiSpeech } from '../voice/openai-tts.js'
import { estimateCost, mediaModel, mediaModels, videoSeconds, type MediaAccount, type MediaInput, type MediaJob, type MediaKind, type MediaOutput, type MediaPrice, type MediaShape, type MediaTarget } from './types.js'

export interface MediaCallOptions {
  signal?: AbortSignal
  fetch?: typeof fetch
  /** Progress text for long jobs (video). */
  progress?(text: string): void
  /** How often a video job is checked; 10 s by default. */
  pollMs?: number
  /** How long a video job may take; 20 minutes by default. */
  timeoutMs?: number
  /** Runs a job on a signed-in account. */
  accounts?: Partial<Record<MediaAccount, (job: MediaJob, opts: MediaCallOptions, target: MediaTarget) => Promise<MediaOutput>>>
}

/** A failed media request, with the provider's message. */
export class MediaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** What the app can offer: another source once a plan's allowance is used up, or a new sign-in. */
    readonly code?: 'limit' | 'signIn',
    /** How long until the allowance is back, e.g. "2h50m1s". */
    readonly reset?: string,
  ) {
    super(message)
    this.name = 'MediaError'
  }
}

async function errorText(res: Response): Promise<string> {
  const raw = await res.text().catch(() => '')
  try {
    const j = JSON.parse(raw) as { error?: { message?: string } | string; message?: string }
    const m = typeof j.error === 'string' ? j.error : (j.error?.message ?? j.message)
    if (m) return m
  } catch {
    /* not JSON */
  }
  return raw.slice(0, 300) || res.statusText || `HTTP ${res.status}`
}

async function failed(res: Response, who: string): Promise<MediaError> {
  const text = await errorText(res)
  if (res.status === 401 || res.status === 403) return new MediaError(`${who} refused the API key: ${text}`, res.status)
  if (res.status === 429) return new MediaError(`${who} is rate limiting or out of quota: ${text}`, res.status)
  return new MediaError(`${who}: ${text}`, res.status)
}

/** A model that doesn't exist (any more): the next default is tried. */
function missingModel(e: unknown): boolean {
  if (!(e instanceof MediaError)) return false
  return e.status === 404 || (e.status === 400 && /model/i.test(e.message) && /(not found|not exist|does not exist|invalid model|unknown|unsupported|not supported|retired)/i.test(e.message))
}

/** The chosen model, then (when it is one of ours) the defaults after it. */
export function modelCandidates(target: Pick<MediaTarget, 'provider' | 'model'>, kind: MediaKind): string[] {
  const list = target.provider === 'openrouter' ? [] : mediaModels(target.provider, kind).map((m) => m.id)
  const at = list.indexOf(target.model)
  if (at < 0) return [target.model]
  // What was said to cost one price never runs on a model that costs more, or whose price isn't known.
  const price = (id: string) => mediaModel(target.provider, id)?.price
  const top = price(target.model)
  const most = (p: MediaPrice) => (typeof p.usd === 'number' ? p.usd : Math.max(...Object.values(p.usd)))
  const fits = (id: string) => {
    const p = price(id)
    return !top || (!!p && p.per === top.per && most(p) <= most(top))
  }
  return [target.model, ...list.slice(at + 1).filter(fits)]
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'))
const blob = (i: MediaInput) => new Blob([unb64(i.base64)], { type: i.mediaType })

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('Interrupted'))
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(t)
      reject(signal?.reason ?? new Error('Interrupted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function download(f: typeof fetch, url: string, headers: Record<string, string>, signal: AbortSignal | undefined, what: string): Promise<{ bytes: Uint8Array; mediaType: string }> {
  if (!/^https:\/\//.test(url)) throw new MediaError(`The provider returned the ${what} in an unknown format.`)
  const res = await f(url, { headers, signal })
  if (!res.ok) throw new MediaError(`Couldn't download the ${what} (${res.status}).`, res.status)
  return { bytes: new Uint8Array(await res.arrayBuffer()), mediaType: res.headers.get('content-type')?.split(';')[0].trim() || '' }
}

/** Runs the job with the target's provider. Throws a readable MediaError. */
export async function runMedia(target: MediaTarget, job: MediaJob, opts: MediaCallOptions = {}): Promise<MediaOutput> {
  if (target.provider === 'antigravity' || target.provider === 'elevenlabs') {
    const run = opts.accounts?.[target.provider]
    if (target.signedOut || !run) throw new MediaError(`Your ${target.providerName} account is signed out.`, 401, 'signIn')
    return run(job, opts, target)
  }
  if (target.signedOut) throw new MediaError(`${target.providerName} is off or has no key. Turn it on in Settings › Models, or pick another model on the Media page.`, 401, 'signIn')
  let last: unknown = new MediaError('No model answered.')
  for (const model of modelCandidates(target, job.kind)) {
    try {
      const t = { ...target, model, info: model === target.model ? target.info : mediaModel(target.provider, model) }
      if (target.provider === 'openai') return await openai(t, job, opts)
      if (target.provider === 'google') return await google(t, job, opts)
      return await openrouter(t, job, opts)
    } catch (e) {
      last = e
      if (!missingModel(e)) throw e
    }
  }
  throw last
}

// ---------- OpenAI ----------

const OPENAI_SIZE: Record<MediaShape, string> = { square: '1024x1024', landscape: '1536x1024', portrait: '1024x1536' }

async function openai(t: MediaTarget, job: MediaJob, o: MediaCallOptions): Promise<MediaOutput> {
  const f = o.fetch ?? fetch
  const base = t.baseUrl.replace(/\/+$/, '')
  const auth = { ...t.headers, authorization: `Bearer ${t.apiKey}` }
  const who = t.providerName

  if (job.kind === 'speech') {
    const bytes = await openaiSpeech(
      { provider: { baseUrl: t.baseUrl, headers: t.headers ?? {} }, apiKey: t.apiKey, model: t.model, voice: job.voice, text: job.text, instructions: job.style },
      { signal: o.signal, fetch: f },
    ).catch((e: Error) => {
      const status = Number(/\((\d{3})\)/.exec(e.message)?.[1]) || undefined
      throw new MediaError(`${who}: ${e.message}`, status)
    })
    return { bytes, mediaType: 'audio/mpeg', model: t.model, cost: estimateCost(t, job) }
  }

  if (job.kind !== 'image' && job.kind !== 'edit') throw new MediaError(`${who} makes pictures and speech only.`)
  {
    const size = OPENAI_SIZE[job.shape ?? 'square']
    const quality = job.quality ?? 'medium'
    let res: Response
    if (job.kind === 'image') {
      res = await f(`${base}/images/generations`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        signal: o.signal,
        body: JSON.stringify({ model: t.model, prompt: job.prompt, n: 1, size, quality, output_format: 'png', ...(job.transparent && { background: 'transparent' }) }),
      })
    } else {
      const form = new FormData()
      form.set('model', t.model)
      form.set('prompt', job.prompt)
      form.set('size', size)
      form.set('quality', quality)
      const field = job.images.length > 1 ? 'image[]' : 'image'
      for (const img of job.images) form.append(field, blob(img), img.name)
      if (job.mask) form.set('mask', blob(job.mask), job.mask.name)
      res = await f(`${base}/images/edits`, { method: 'POST', headers: auth, signal: o.signal, body: form })
    }
    if (!res.ok) throw await failed(res, who)
    const body = (await res.json()) as { data?: { b64_json?: string; url?: string }[] }
    const item = body.data?.[0]
    if (item?.b64_json) return { bytes: unb64(item.b64_json), mediaType: 'image/png', model: t.model, cost: estimateCost(t, job) }
    if (item?.url) {
      const d = await download(f, item.url, {}, o.signal, 'image')
      return { bytes: d.bytes, mediaType: d.mediaType || 'image/png', model: t.model, cost: estimateCost(t, job) }
    }
    throw new MediaError(`${who} returned no image.`)
  }
}

// ---------- Google AI Studio ----------

const ASPECT: Record<MediaShape, string> = { square: '1:1', landscape: '16:9', portrait: '9:16' }

/** The native Gemini API root, from the OpenAI-compatible address the provider is set up with. */
export function googleRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/openai$/, '')
}

interface GeminiPart {
  text?: string
  thought?: boolean
  inlineData?: { mimeType?: string; data?: string }
  inline_data?: { mime_type?: string; data?: string }
}

function geminiParts(body: unknown): { parts: GeminiPart[]; reason?: string } {
  const b = body as { candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } }
  const c = b.candidates?.[0]
  return { parts: c?.content?.parts ?? [], reason: b.promptFeedback?.blockReason ?? c?.finishReason }
}

function inline(p: GeminiPart): { mediaType: string; data: string } | null {
  const d = p.inlineData ?? (p.inline_data && { mimeType: p.inline_data.mime_type, data: p.inline_data.data })
  return d?.data ? { mediaType: d.mimeType ?? '', data: d.data } : null
}

/** 16-bit little-endian PCM (what Gemini speech returns) → a WAV file. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24_000, channels = 1): Uint8Array {
  const out = new Uint8Array(44 + pcm.length)
  const v = new DataView(out.buffer)
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, channels, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * channels * 2, true)
  v.setUint16(32, channels * 2, true)
  v.setUint16(34, 16, true)
  ascii(36, 'data')
  v.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}

async function google(t: MediaTarget, job: MediaJob, o: MediaCallOptions): Promise<MediaOutput> {
  const f = o.fetch ?? fetch
  const root = googleRoot(t.baseUrl)
  const headers = { ...t.headers, 'x-goog-api-key': t.apiKey }
  const json = { ...headers, 'content-type': 'application/json' }
  const who = t.providerName
  const post = async (url: string, body: unknown) => {
    const res = await f(url, { method: 'POST', headers: json, signal: o.signal, body: JSON.stringify(body) })
    if (!res.ok) throw await failed(res, who)
    return (await res.json()) as unknown
  }
  const model = `${root}/models/${encodeURIComponent(t.model)}`

  if (job.kind === 'image' || job.kind === 'edit') {
    const images = job.kind === 'edit' ? job.images : []
    const parts = [...images.map((i) => ({ inline_data: { mime_type: i.mediaType, data: i.base64 } })), { text: job.prompt }]
    const generationConfig: Record<string, unknown> = { responseModalities: ['TEXT', 'IMAGE'] }
    // The first Gemini picture model takes its settings by another name, and no size.
    const old = /^gemini-2\.5/.test(t.model)
    const image = { ...(job.shape && { aspectRatio: ASPECT[job.shape] }), ...(!old && job.quality === 'high' && !/lite/.test(t.model) && { imageSize: '2K' }) }
    if (Object.keys(image).length) Object.assign(generationConfig, old ? { imageConfig: image } : { responseFormat: { image } })
    const body = await post(`${model}:generateContent`, { contents: [{ role: 'user', parts }], generationConfig })
    const { parts: out, reason } = geminiParts(body)
    const shown = out.filter((p) => !p.thought)
    const img = shown.map(inline).find((x) => x && /^image\//.test(x.mediaType))
    const note = shown.map((p) => p.text ?? '').join('').trim() || undefined
    if (!img) throw new MediaError(`${t.model} answered without an image${note ? `: ${note.slice(0, 300)}` : reason ? ` (${reason})` : ''}.`)
    return { bytes: unb64(img.data), mediaType: img.mediaType, model: t.model, cost: estimateCost(t, job), note }
  }

  if (job.kind === 'speech') {
    const style = job.style?.trim()
    const voice = job.voice?.trim() || t.info?.voices?.[0] || 'Kore'
    // From 3.8 on, how to say it goes beside the words; before, it was read from them.
    const old = /^gemini-2\.5/.test(t.model)
    const part = old ? { text: style ? `${style}:\n${job.text}` : job.text } : { text: job.text, ...(style && { speech_metadata: { style } }) }
    const body = await post(`${model}:generateContent`, {
      contents: [{ role: 'user', parts: [part] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: old ? { prebuiltVoiceConfig: { voiceName: voice } } : { voice } } },
    })
    const { parts, reason } = geminiParts(body)
    const audio = parts.map(inline).find((x) => x && /^audio\//.test(x.mediaType))
    if (!audio) throw new MediaError(`${t.model} returned no audio${reason ? ` (${reason})` : ''}.`)
    return sound(t, job, unb64(audio.data), audio.mediaType)
  }
  if (job.kind !== 'video') throw new MediaError(`${who} makes pictures, speech and video only.`)

  // Omni answers when the video is there. It is a file link that needs the key, or comes along when small.
  o.progress?.(`Making the video with ${t.model}…`)
  const input = job.image ? [{ type: 'image', data: job.image.base64, mime_type: job.image.mediaType }, { type: 'text', text: job.prompt }] : job.prompt
  const made = (await post(`${root}/interactions`, {
    model: t.model,
    input,
    response_format: { type: 'video', aspect_ratio: ASPECT[job.shape ?? 'landscape'], resolution: '720p', delivery: 'uri' },
    ...(job.image && { generation_config: { video_config: { task: 'image_to_video' } } }),
  })) as { status?: string; error?: { message?: string }; steps?: { type?: string; content?: { type?: string; text?: string; data?: string; uri?: string; mime_type?: string }[] }[] }
  const content = (made.steps ?? []).filter((x) => x.type === 'model_output').flatMap((x) => x.content ?? [])
  const video = content.find((c) => c.type === 'video')
  if (!video) {
    const why = made.error?.message ?? content.map((c) => c.text ?? '').join(' ').trim()
    throw new MediaError(`${who} returned no video${why ? `: ${why.slice(0, 300)}` : ' (the prompt may have been filtered)'}.`)
  }
  if (video.data) return withSeconds(t, job, unb64(video.data), video.mime_type)
  const id = /\/files\/([\w-]+)/.exec(video.uri ?? '')?.[1]
  if (!id) throw new MediaError(`${who} returned the video in an unknown format.`)
  const deadline = Date.now() + (o.timeoutMs ?? 20 * 60_000)
  for (;;) {
    const r = await f(`${root}/files/${id}`, { headers, signal: o.signal })
    if (!r.ok) throw await failed(r, who)
    const { state } = (await r.json()) as { state?: string }
    if (state === 'FAILED') throw new MediaError(`${who} couldn't make the video.`)
    if (!state || state === 'ACTIVE') break
    if (Date.now() > deadline) throw new MediaError('The video took too long.')
    await sleep(o.pollMs ?? 5000, o.signal)
  }
  const d = await download(f, `${root}/files/${id}:download?alt=media`, headers, o.signal, 'video')
  return withSeconds(t, job, d.bytes, d.mediaType)
}

/** Speech as a playable file: raw samples get a WAV header. Its length and price follow from it. */
function sound(t: MediaTarget, job: Extract<MediaJob, { kind: 'speech' }>, raw: Uint8Array, type: string): MediaOutput {
  const mp3 = /mpeg|mp3/i.test(type)
  const wav = /wav/i.test(type) || Buffer.from(raw.subarray(0, 4)).toString('latin1') === 'RIFF'
  if (mp3) return { bytes: raw, mediaType: 'audio/mpeg', model: t.model, cost: estimateCost(t, job) }
  const rate = Number(/rate=(\d+)/.exec(type)?.[1]) || 24_000
  const bytes = wav ? raw : pcmToWav(raw, rate)
  const perSecond = bytes.length > 32 ? new DataView(bytes.buffer, bytes.byteOffset).getUint32(28, true) : 0
  const seconds = perSecond ? Math.round(((bytes.length - 44) / perSecond) * 10) / 10 : undefined
  return { bytes, mediaType: 'audio/wav', model: t.model, cost: estimateCost(t, job, { seconds }), ...(seconds && { seconds }) }
}

/** An MP4's own length in seconds, from its header; undefined when it can't be read. */
export function mp4Seconds(bytes: Uint8Array): number | undefined {
  const at = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).indexOf('mvhd', 0, 'latin1')
  if (at < 0 || at + 32 > bytes.length) return undefined
  const v = new DataView(bytes.buffer, bytes.byteOffset + at + 4)
  const [scale, length] = v.getUint8(0) === 1 ? [v.getUint32(20), Number(v.getBigUint64(24))] : [v.getUint32(12), v.getUint32(16)]
  const s = scale ? length / scale : 0
  return s > 0 && s < 3600 ? Math.round(s * 10) / 10 : undefined
}

function withSeconds(t: MediaTarget, job: MediaJob, bytes: Uint8Array, type?: string, asked?: number, reported?: number): MediaOutput {
  const seconds = mp4Seconds(bytes) ?? asked
  return { bytes, mediaType: type && /^video\//.test(type) ? type : 'video/mp4', model: t.model, cost: reported ?? (seconds ? estimateCost(t, job, { seconds }) : null), ...(seconds && { seconds }) }
}

// ---------- OpenRouter ----------

/** Speech models that return raw samples only. */
const RAW_SPEECH = /^(google|heygen)\//

async function openrouter(t: MediaTarget, job: MediaJob, o: MediaCallOptions): Promise<MediaOutput> {
  const f = o.fetch ?? fetch
  const base = t.baseUrl.replace(/\/+$/, '')
  const who = t.providerName
  const auth = { ...t.headers, authorization: `Bearer ${t.apiKey}` }
  const post = (path: string, body: unknown) => f(`${base}${path}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, signal: o.signal, body: JSON.stringify(body) })
  const link = (i: MediaInput) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.base64}` } })

  if (job.kind === 'image' || job.kind === 'edit') {
    const gpt = /^openai\//.test(t.model)
    const res = await post('/images', {
      model: t.model,
      prompt: job.prompt,
      ...(job.shape && { aspect_ratio: ASPECT[job.shape] }),
      // Others price or refuse these their own way.
      ...(gpt && job.quality && { quality: job.quality }),
      ...(gpt && job.kind === 'image' && job.transparent && { background: 'transparent', output_format: 'png' }),
      ...(job.kind === 'edit' && { input_references: job.images.map(link) }),
    })
    if (!res.ok) throw await failed(res, who)
    const body = (await res.json()) as { data?: { b64_json?: string; media_type?: string }[]; usage?: { cost?: number } }
    const img = body.data?.find((d) => d.b64_json)
    if (!img) throw new MediaError(`${t.model} answered without an image. Try again, or change the prompt.`)
    const bytes = unb64(img.b64_json!)
    return { bytes, mediaType: img.media_type || pictureType(bytes), model: t.model, cost: typeof body.usage?.cost === 'number' ? body.usage.cost : estimateCost(t, job) }
  }

  if (job.kind === 'speech') {
    const voice = job.voice?.trim() || t.info?.voices?.[0]
    const say = (format: 'mp3' | 'pcm') => post('/audio/speech', { model: t.model, input: job.text, ...(voice && { voice }), ...(job.style?.trim() && { instructions: job.style.trim() }), response_format: format })
    const first = RAW_SPEECH.test(t.model) ? 'pcm' : 'mp3'
    let res = await say(first)
    // A model that only makes the other kind refuses before it makes anything.
    if (res.status === 400 && /response_format|mp3|pcm/i.test(await res.clone().text())) res = await say(first === 'mp3' ? 'pcm' : 'mp3')
    if (!res.ok) throw await failed(res, who)
    return sound(t, job, new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') ?? '')
  }
  if (job.kind !== 'video') throw new MediaError(`${who} makes pictures, speech and video only.`)

  // Video: a job, checked until it's done, then its file.
  const seconds = videoSeconds(t, job.seconds)
  const res = await post('/videos', { model: t.model, prompt: job.prompt, duration: seconds, aspect_ratio: ASPECT[job.shape ?? 'landscape'], ...(job.image && { frame_images: [{ ...link(job.image), frame_type: 'first_frame' }] }) })
  if (!res.ok) throw await failed(res, who)
  let video = (await res.json()) as { id?: string; status?: string; error?: { message?: string } | string; usage?: { cost?: number } }
  const { id } = video
  if (!id) throw new MediaError(`${who} didn't start the video.`)
  const started = Date.now()
  while (video.status !== 'completed') {
    if (video.status && !/^(pending|in_progress|queued)$/.test(video.status)) throw new MediaError(`${who} couldn't make the video: ${(typeof video.error === 'string' ? video.error : video.error?.message) ?? video.status}`)
    if (Date.now() - started > (o.timeoutMs ?? 20 * 60_000)) throw new MediaError(`The video took too long (job ${id}).`)
    o.progress?.(`Making the video with ${t.model}… ${Math.round((Date.now() - started) / 1000)} s`)
    await sleep(o.pollMs ?? 10_000, o.signal)
    const r = await f(`${base}/videos/${encodeURIComponent(id)}`, { headers: auth, signal: o.signal })
    if (!r.ok) throw await failed(r, who)
    video = (await r.json()) as typeof video
  }
  const d = await download(f, `${base}/videos/${encodeURIComponent(id)}/content?index=0`, auth, o.signal, 'video')
  return withSeconds(t, job, d.bytes, d.mediaType, seconds, video.usage?.cost)
}

/** A picture's type from its first bytes. */
function pictureType(b: Uint8Array): string {
  const s = Buffer.from(b.subarray(0, 12)).toString('latin1')
  return s.startsWith('\xff\xd8') ? 'image/jpeg' : s.startsWith('RIFF') ? 'image/webp' : 'image/png'
}

export { b64 as toBase64 }
