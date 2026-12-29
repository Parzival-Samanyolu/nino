// The models that make media, with what they cost, as their makers list them (read December 2026).
// OpenRouter's list is fetched while the app runs (openrouter.ts); what is here for it is used until then.
// No Node imports, so the renderer can use it too.

import type { MediaKind, MediaProviderKind, MediaQuality } from './types.js'

export interface MediaPrice {
  /** `chars`: a thousand characters. */
  per: 'image' | 'second' | 'minute' | 'chars'
  /** USD. A model that takes a quality has a price for each. */
  usd: number | Record<MediaQuality, number>
  /** `usd` is the lowest of several prices, so it can cost more. */
  from?: boolean
}

export interface MediaModel {
  id: string
  name: string
  kinds: MediaKind[]
  price?: MediaPrice
  /** Voice names, for speech. The first is used when none is chosen. */
  voices?: readonly string[]
  /** Lengths a video model takes. */
  seconds?: readonly number[]
  /** The day its maker turns it off (YYYY-MM-DD); it isn't offered from then on. */
  until?: string
}

export const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'] as const
export const GOOGLE_VOICES = ['Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat'] as const

const PICTURES: MediaKind[] = ['image', 'edit']
const GPT_IMAGE: MediaPrice = { per: 'image', usd: { low: 0.025, medium: 0.044, high: 0.053 } }

/** What each source offers, the default of each kind first. */
export const MEDIA_MODELS: Record<MediaProviderKind, MediaModel[]> = {
  antigravity: [{ id: 'nano-banana', name: 'Nano Banana', kinds: PICTURES }],
  google: [
    { id: 'gemini-nano-banana-2.1', name: 'Nano Banana 2.1', kinds: PICTURES, price: { per: 'image', usd: { low: 0.034, medium: 0.034, high: 0.05 } } },
    { id: 'gemini-3-pro-image', name: 'Nano Banana Pro', kinds: PICTURES, price: { per: 'image', usd: 0.134 } },
    { id: 'gemini-3.1-flash-lite-image', name: 'Nano Banana 2 Lite', kinds: PICTURES, price: { per: 'image', usd: 0.034 } },
    { id: 'gemini-2.5-flash-image', name: 'Nano Banana', kinds: PICTURES, price: { per: 'image', usd: 0.039 }, until: '2027-03-15' },
    { id: 'gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS', kinds: ['speech'], price: { per: 'minute', usd: 0.027 }, voices: GOOGLE_VOICES },
    { id: 'gemini-3.8-flash-lite-tts', name: 'Gemini 3.8 Flash Lite TTS', kinds: ['speech'], voices: GOOGLE_VOICES },
    { id: 'gemini-omni-1.2-flash', name: 'Gemini Omni 1.2 Flash', kinds: ['video'], price: { per: 'second', usd: 0.07 } },
    { id: 'gemini-omni-1.1-flash', name: 'Gemini Omni 1.1 Flash', kinds: ['video'], price: { per: 'second', usd: 0.07 } },
  ],
  openai: [
    { id: 'gpt-image-2.6-sunburst', name: 'GPT Image 2.6 Sunburst', kinds: PICTURES, price: GPT_IMAGE },
    { id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', kinds: PICTURES, price: GPT_IMAGE },
    { id: 'gpt-4o-mini-tts', name: 'GPT-4o mini TTS', kinds: ['speech'], price: { per: 'minute', usd: 0.015 }, voices: OPENAI_VOICES, until: '2027-01-06' },
    { id: 'tts-1', name: 'TTS 1', kinds: ['speech'], price: { per: 'chars', usd: 0.015 }, voices: OPENAI_VOICES, until: '2027-01-06' },
    { id: 'tts-1-hd', name: 'TTS 1 HD', kinds: ['speech'], price: { per: 'chars', usd: 0.03 }, voices: OPENAI_VOICES, until: '2027-01-06' },
  ],
  openrouter: [
    { id: 'google/gemini-nano-banana-2.1', name: 'Nano Banana 2.1', kinds: PICTURES, price: { per: 'image', usd: 0.034 } },
    { id: 'black-forest-labs/flux.2-pro', name: 'FLUX.2 Pro', kinds: PICTURES, price: { per: 'image', usd: 0.03 } },
    { id: 'openai/gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', kinds: PICTURES, price: GPT_IMAGE },
    { id: 'recraft/recraft-v4.1', name: 'Recraft V4.1', kinds: ['image'], price: { per: 'image', usd: 0.035 } },
    { id: 'bytedance-seed/seedream-5-5', name: 'Seedream 5.5', kinds: PICTURES, price: { per: 'image', usd: 0.02 } },
    { id: 'elevenlabs/eleven-v4', name: 'Eleven v4', kinds: ['speech'], price: { per: 'chars', usd: 0.08 }, voices: ['george', 'sarah', 'alice', 'adam', 'bella', 'bill'] },
    { id: 'google/gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS', kinds: ['speech'], price: { per: 'minute', usd: 0.0135 }, voices: GOOGLE_VOICES },
    { id: 'google/gemini-omni-1.2-flash', name: 'Gemini Omni 1.2 Flash', kinds: ['video'] },
    { id: 'bytedance/seedance-2.6-flash', name: 'Seedance 2.6 Flash', kinds: ['video'] },
  ],
  elevenlabs: [{ id: 'elevenlabs', name: 'ElevenLabs', kinds: ['speech', 'music', 'sound'] }],
}

/** Models of a source for one kind that still run, the default first. `live`: OpenRouter's list, once fetched. */
export function mediaModels(provider: MediaProviderKind, kind: MediaKind, live?: readonly MediaModel[], now = Date.now()): MediaModel[] {
  const list = (provider === 'openrouter' && live?.length ? live : MEDIA_MODELS[provider]).filter((m) => m.kinds.includes(kind))
  return list.filter((m) => !m.until || now < Date.parse(m.until))
}

/** The model by id, in the live list or ours. */
export function mediaModel(provider: MediaProviderKind, id: string, live?: readonly MediaModel[]): MediaModel | undefined {
  return (provider === 'openrouter' ? live?.find((m) => m.id === id) : undefined) ?? MEDIA_MODELS[provider].find((m) => m.id === id)
}
