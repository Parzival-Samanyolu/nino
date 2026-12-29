import { MEDIA_MODELS, type MediaModel, type MediaPrice } from './models.js'
import type { MediaKind } from './types.js'

// OpenRouter's own lists of the models that make pictures, speech and video, read as they are now.
// They are public: no key goes along.

type Json = Record<string, unknown>
const list = (v: unknown): Json[] => (Array.isArray((v as Json)?.data) ? ((v as Json).data as unknown[]).filter((x): x is Json => !!x && typeof x === 'object') : [])
const num = (v: unknown): number => (typeof v === 'string' || typeof v === 'number' ? Number(v) || 0 : 0)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** Tokens one picture of about a megapixel takes: Google counts them its own way. */
const PICTURE_TOKENS = 4175
const GOOGLE_PICTURE_TOKENS = 1120
/** Speech models priced by token: tokens of sound a second. */
const SOUND_TOKENS = 25

/** "Google: Nano Banana 2.1" → "Nano Banana 2.1". The maker shows as a logo. */
const nameOf = (m: Json) => String(m.name ?? m.id).replace(/^[^:]{1,40}:\s+/, '')

export function parsePictures(raw: unknown): MediaModel[] {
  return list(raw).flatMap((m) => {
    const a = (m.architecture ?? {}) as Json
    if (!strings(a.output_modalities).includes('image')) return []
    const p = (m.pricing ?? {}) as Json
    const id = String(m.id)
    const usd = num(p.image_output) > 0 ? num(p.image_output) * (id.startsWith('google/') ? GOOGLE_PICTURE_TOKENS : PICTURE_TOKENS) : 0
    const kinds: MediaKind[] = strings(a.input_modalities).includes('image') ? ['image', 'edit'] : ['image']
    return [{ id, name: nameOf(m), kinds, ...(usd > 0 && usd < 5 && { price: { per: 'image', usd } satisfies MediaPrice }) }]
  })
}

export function parseVoices(raw: unknown): MediaModel[] {
  return list(raw).flatMap((m) => {
    if (!strings(((m.architecture ?? {}) as Json).output_modalities).includes('speech') && !strings(m.supported_voices).length) return []
    const p = (m.pricing ?? {}) as Json
    const [prompt, completion] = [num(p.prompt), num(p.completion)]
    const price: MediaPrice | undefined = completion > 0 ? { per: 'minute', usd: completion * SOUND_TOKENS * 60 } : prompt > 0 ? { per: 'chars', usd: prompt * 1000 } : undefined
    const voices = strings(m.supported_voices)
    return [{ id: String(m.id), name: nameOf(m), kinds: ['speech' as const], ...(price && { price }), ...(voices.length && { voices }) }]
  })
}

export function parseVideos(raw: unknown): MediaModel[] {
  return list(raw).map((m) => {
    // The cheapest price for a second: what the smallest size without extras costs.
    const second = Object.entries((m.pricing_skus ?? {}) as Json).filter(([k]) => /second/i.test(k)).map(([, v]) => num(v)).filter((v) => v > 0)
    const seconds = Array.isArray(m.supported_durations) ? m.supported_durations.map(num).filter((n) => n > 0) : []
    return { id: String(m.id), name: nameOf(m), kinds: ['video' as const], ...(second.length && { price: { per: 'second', usd: Math.min(...second), ...(new Set(second).size > 1 && { from: true }) } satisfies MediaPrice }), ...(seconds.length && { seconds }) }
  })
}

/** Ours first, in our order, then the rest by name. */
function inOrder(models: MediaModel[]): MediaModel[] {
  const rank = (m: MediaModel) => {
    const at = MEDIA_MODELS.openrouter.findIndex((x) => x.id === m.id)
    return at < 0 ? 1000 : at
  }
  return [...models].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

/** All three lists. One that can't be read leaves ours for that kind. */
export async function fetchOpenRouterMedia(f: typeof fetch = fetch, base = 'https://openrouter.ai/api/v1', signal?: AbortSignal): Promise<MediaModel[] | null> {
  const get = async (path: string, parse: (raw: unknown) => MediaModel[], kind: MediaKind) => {
    try {
      const r = await f(`${base}${path}`, { signal })
      const got = r.ok ? parse(await r.json()) : []
      if (got.length) return { got, live: true }
    } catch {
      /* ours stand in */
    }
    return { got: MEDIA_MODELS.openrouter.filter((m) => m.kinds.includes(kind)), live: false }
  }
  const all = await Promise.all([get('/models?output_modalities=image', parsePictures, 'image'), get('/models?output_modalities=speech', parseVoices, 'speech'), get('/videos/models', parseVideos, 'video')])
  return all.some((x) => x.live) ? inOrder(all.flatMap((x) => x.got)) : null
}
