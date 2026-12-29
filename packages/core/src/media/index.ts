// Picks the provider and model for a media job from settings and keys, and names output files.

import fs from 'node:fs'
import path from 'node:path'
import { activeAccountKey, type AccountCooldowns } from '../providers/accounts.js'
import type { Settings } from '../settings/schema.js'
import { canMake, MEDIA_ACCOUNTS, MEDIA_ORDER, mediaModel, mediaModels, mediaProviderKind, type MediaAccount, type MediaKind, type MediaModel, type MediaTarget } from './types.js'

export * from './types.js'
export { runMedia, MediaError, modelCandidates, mp4Seconds, pcmToWav, googleRoot, type MediaCallOptions } from './clients.js'
export { fetchOpenRouterMedia, parsePictures, parseVideos, parseVoices } from './openrouter.js'
export { pictureSize } from './size.js'
export { antigravityImage, antigravityFolder, newestPicture } from './antigravity.js'
export { elevenJob, elevenVoices, type McpAnswer, type McpDoor, type ElevenVoice } from './elevenlabs.js'

type KeyGet = (keyId: string) => string | undefined

/** What isn't in the settings: which accounts are signed in, and OpenRouter's list as it is now. */
export interface MediaSources {
  /** `known`: connected here before, so it is what the user makes media with, also while it's signed out. */
  accounts?: Partial<Record<MediaAccount, { name: string; ready: boolean; known?: boolean }>>
  openrouter?: readonly MediaModel[]
}

type MediaSettings = Pick<Settings, 'providers' | 'media'>

/** The choice for a kind. Edits follow the choice for pictures unless they have their own. */
export function chosenMedia(settings: MediaSettings, kind: MediaKind) {
  return settings.media[kind] ?? (kind === 'edit' ? settings.media.image : null)
}

/** Models of earlier versions that their makers have turned off. A saved choice of one counts as none. */
const GONE = /^(google\/)?(imagen|veo-|sora-|gpt-image-1|gemini-2\.5-(flash|pro)-preview-tts|gemini-2\.5-flash-image-preview)/

/**
 * Every source that can make `kind` now, the chosen one first. What was chosen, or an account used
 * here before, keeps its place while it can't be used: a job then stops there instead of moving to
 * something that costs money.
 */
export function mediaTargets(settings: MediaSettings, kind: MediaKind, getKey: KeyGet, cooldowns?: AccountCooldowns, sources: MediaSources = {}): MediaTarget[] {
  const chosen = chosenMedia(settings, kind)
  const out: MediaTarget[] = []
  const add = (t: Omit<MediaTarget, 'model' | 'info'>) => {
    const models = mediaModels(t.provider, kind, sources.openrouter)
    const own = chosen?.providerId === t.providerId && !GONE.test(chosen.modelId) ? chosen.modelId.trim() : ''
    // A picture model that can't edit, or one its maker turned off, gives way to the default.
    const known = own ? mediaModel(t.provider, own, sources.openrouter) : undefined
    const model = own && (!known || models.includes(known)) ? own : models[0]?.id
    if (model) out.push({ ...t, model, info: mediaModel(t.provider, model, sources.openrouter) })
  }
  for (const id of MEDIA_ACCOUNTS) {
    const a = sources.accounts?.[id]
    if (!canMake(id, kind) || (!a?.ready && !a?.known && chosen?.providerId !== id)) continue
    add({ provider: id, providerId: id, providerName: a?.name ?? (id === 'antigravity' ? 'Gemini' : 'ElevenLabs'), baseUrl: '', apiKey: '', ...(!a?.ready && { signedOut: true }) })
  }
  for (const p of settings.providers) {
    const provider = mediaProviderKind(p)
    if (p.auth !== 'key' || !provider || !canMake(provider, kind)) continue
    const apiKey = (p.enabled && activeAccountKey(p, getKey, cooldowns)) || ''
    if (apiKey || chosen?.providerId === p.id) add({ provider, providerId: p.id, providerName: p.name, baseUrl: p.baseUrl, headers: p.headers, apiKey, ...(!apiKey && { signedOut: true }) })
  }
  const rank = (t: MediaTarget) => (t.providerId === chosen?.providerId ? -1 : MEDIA_ORDER[kind].indexOf(t.provider))
  return out.sort((a, b) => rank(a) - rank(b))
}

/** What a job of this kind goes to, or null when nothing set up makes it. */
export function pickMediaTarget(settings: MediaSettings, kind: MediaKind, getKey: KeyGet, cooldowns?: AccountCooldowns, sources?: MediaSources): MediaTarget | null {
  return mediaTargets(settings, kind, getKey, cooldowns, sources)[0] ?? null
}

/** The voice picked for a source, or undefined for its own first one. A voice from another source is never passed on. */
export function mediaVoice(settings: Pick<Settings, 'media'>, target: MediaTarget): { id: string; name: string } | undefined {
  const { voices, voice } = settings.media
  const fits = (id: string | undefined) => !!id && (!target.info?.voices || target.info.voices.includes(id))
  const own = voices[target.providerId]
  if (own && fits(own.id)) return own
  return voice && target.info?.voices?.includes(voice) ? { id: voice, name: voice } : undefined
}

/** A short file name from the prompt: `sunset-over-baku-mh3k2a.png`. */
export function mediaFileName(text: string, ext: string, now = Date.now()): string {
  const words = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 6)
  const stem = words.join('-').slice(0, 48).replace(/-+$/, '') || 'media'
  return `${stem}-${now.toString(36)}${ext}`
}

/** `file` with a number added before the extension until no such file exists. */
export function freePath(file: string): string {
  if (!fs.existsSync(file)) return file
  const ext = path.extname(file)
  const stem = file.slice(0, file.length - ext.length)
  for (let i = 2; ; i++) {
    const next = `${stem}-${i}${ext}`
    if (!fs.existsSync(next)) return next
  }
}
