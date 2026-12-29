// AI media: pictures, picture edits, speech, video, music and sound effects, through accounts and
// providers the user already set up. No Node imports, so the renderer can use the lists, provider
// checks and price estimates too.

import type { ProviderConfig } from '../settings/schema.js'
import { mediaModel, type MediaModel } from './models.js'

export * from './models.js'

export const MEDIA_KINDS = ['image', 'edit', 'speech', 'video', 'music', 'sound'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

/** The agent's tool for each kind. */
export const MEDIA_TOOL_KIND: Record<string, MediaKind> = { generate_image: 'image', edit_image: 'edit', generate_speech: 'speech', generate_video: 'video', generate_music: 'music', generate_sound: 'sound' }

/** Where media comes from: providers with an API key, and two accounts (Google's plan through Antigravity, ElevenLabs). */
export type MediaProviderKind = 'openai' | 'google' | 'openrouter' | 'antigravity' | 'elevenlabs'
export type MediaAccount = 'antigravity' | 'elevenlabs'
export const MEDIA_ACCOUNTS: readonly MediaAccount[] = ['antigravity', 'elevenlabs']
export const isMediaAccount = (id: string): id is MediaAccount => id === 'antigravity' || id === 'elevenlabs'

/** Which media API a provider speaks, from its address; null when it makes no media. */
export function mediaProviderKind(p: Pick<ProviderConfig, 'baseUrl' | 'api'>): MediaProviderKind | null {
  if (p.api !== 'openai') return null
  let host = ''
  try {
    host = new URL(p.baseUrl).hostname
  } catch {
    return null
  }
  if (host === 'api.openai.com') return 'openai'
  if (host === 'generativelanguage.googleapis.com') return 'google'
  if (host === 'openrouter.ai') return 'openrouter'
  return null
}

/** Which source is used when none is chosen: accounts you already pay for first, then keys. */
export const MEDIA_ORDER: Record<MediaKind, readonly MediaProviderKind[]> = {
  image: ['antigravity', 'google', 'openai', 'openrouter'],
  edit: ['antigravity', 'google', 'openai', 'openrouter'],
  speech: ['elevenlabs', 'google', 'openrouter', 'openai'],
  video: ['google', 'openrouter'],
  music: ['elevenlabs'],
  sound: ['elevenlabs'],
}

export const canMake = (provider: MediaProviderKind, kind: MediaKind): boolean => MEDIA_ORDER[kind].includes(provider)

export type MediaShape = 'square' | 'landscape' | 'portrait'
export type MediaQuality = 'low' | 'medium' | 'high'

/** What to make. Images are passed as base64 with their type. */
export type MediaJob =
  | { kind: 'image'; prompt: string; shape?: MediaShape; quality?: MediaQuality; transparent?: boolean }
  | { kind: 'edit'; prompt: string; images: MediaInput[]; mask?: MediaInput; shape?: MediaShape; quality?: MediaQuality }
  | { kind: 'speech'; text: string; voice?: string; style?: string }
  | { kind: 'video'; prompt: string; image?: MediaInput; seconds?: number; shape?: Exclude<MediaShape, 'square'> }
  | { kind: 'music'; prompt: string; seconds?: number }
  | { kind: 'sound'; prompt: string; seconds?: number }

export interface MediaInput {
  name: string
  mediaType: string
  base64: string
}

/** A source and model, with the key to call it (accounts have none). */
export interface MediaTarget {
  provider: MediaProviderKind
  providerId: string
  providerName: string
  baseUrl: string
  headers?: Record<string, string>
  apiKey: string
  model: string
  /** What is known of the model: its price, voices and lengths. */
  info?: MediaModel
  /** The chosen source can't be used now (signed out, off, no key). It's still what a job goes to, so nothing moves to a paid one by itself. */
  signedOut?: boolean
}

export interface MediaOutput {
  bytes: Uint8Array
  mediaType: string
  /** The model that answered (a fallback when the chosen one was retired). */
  model: string
  /** USD; the provider's figure when it reports one, else an estimate from list prices. Null = unknown. */
  cost: number | null
  /** Seconds of audio or video, when known. */
  seconds?: number
  /** Text the model sent with the picture, if any. */
  note?: string
  /** Paid by a plan's allowance or an account's credits instead of by the piece. */
  paid?: 'plan' | 'credits'
}

export const MEDIA_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
}

export function extFor(mediaType: string): string {
  return MEDIA_EXT[mediaType.split(';')[0].trim().toLowerCase()] ?? '.bin'
}

/** Which player shows a file of this type. */
export function mediaClass(mediaType: string): 'image' | 'audio' | 'video' | null {
  const m = /^(image|audio|video)\//.exec(mediaType)
  return (m?.[1] as 'image' | 'audio' | 'video' | undefined) ?? null
}

/** The length a video model makes, nearest to the wanted one. Google's Omni chooses its own. */
export function videoSeconds(target: Pick<MediaTarget, 'info'>, wanted = 8): number {
  const allowed = target.info?.seconds ?? [4, 6, 8]
  return allowed.reduce((best, s) => (Math.abs(s - wanted) < Math.abs(best - wanted) ? s : best), allowed[0])
}

/** About how many characters are read aloud in a minute. */
const CHARS_A_MINUTE = 900

/** What a job costs at list price in USD, for the meter when the provider reports nothing. Null = unknown, or not paid by the piece. */
export function estimateCost(target: Pick<MediaTarget, 'provider' | 'model' | 'info'>, job: Pick<MediaJob, 'kind'> & { quality?: MediaQuality; text?: string }, out: { seconds?: number } = {}): number | null {
  const p = (target.info ?? mediaModel(target.provider, target.model))?.price
  if (!p) return null
  const usd = typeof p.usd === 'number' ? p.usd : p.usd[job.quality ?? 'medium']
  if (p.per === 'image') return usd
  if (p.per === 'second') return usd * (out.seconds ?? 8)
  if (p.per === 'chars') return (usd * (job.text?.length ?? 0)) / 1000
  return usd * (out.seconds ? out.seconds / 60 : (job.text?.length ?? 0) / CHARS_A_MINUTE)
}
