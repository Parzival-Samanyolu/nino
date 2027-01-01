import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Agent, type AgentEvent } from '../src/loop/agent.js'
import { MediaError, estimateCost, extFor, mediaFileName, mediaModel, mediaModels, mp4Seconds, parsePictures, parseVideos, parseVoices, mediaProviderKind, mediaTargets, modelCandidates, pcmToWav, pickMediaTarget, runMedia, videoSeconds, type MediaOutput, type MediaTarget } from '../src/media/index.js'
import { Permissions, type PermissionAnswer } from '../src/permissions/permissions.js'
import { ProviderRegistry } from '../src/providers/registry.js'
import type { StreamEvent } from '../src/providers/types.js'
import { newSession } from '../src/sessions/store.js'
import { defaultSettings } from '../src/settings/schema.js'
import { builtinTools } from '../src/tools/index.js'
import { editImageTool, generateImageTool, generateMusicTool, generateSpeechTool, generateVideoTool, MEDIA_TOOLS } from '../src/tools/media.js'
import type { MediaAccess } from '../src/tools/types.js'
import { UsageTracker } from '../src/usage/tracker.js'
import { ctx, MockProvider, tmpDir } from './helpers.js'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const MP4 = Buffer.from('fake-mp4-bytes')

interface Seen {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
}

/** A fetch that answers from a list of handlers and records each request. */
function fakeFetch(handler: (url: string, init: RequestInit, n: number) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const f = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
    let body: unknown = init.body
    if (typeof body === 'string') body = JSON.parse(body)
    else if (body instanceof FormData) body = Object.fromEntries([...body.keys()].map((k) => [k, body instanceof FormData ? body.getAll(k).map((v) => (typeof v === 'string' ? v : `<file ${(v as File).name} ${(v as File).type}>`)) : []]))
    seen.push({ url, method: init.method ?? 'GET', headers, body })
    return handler(url, init, seen.length - 1)
  }) as typeof fetch
  return { f, seen }
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })

const target = (provider: MediaTarget['provider'], model: string): MediaTarget => ({
  provider,
  providerId: provider,
  providerName: provider === 'google' ? 'Google AI Studio' : provider === 'openai' ? 'OpenAI' : 'OpenRouter',
  baseUrl: provider === 'openai' ? 'https://api.openai.com/v1' : provider === 'google' ? 'https://generativelanguage.googleapis.com/v1beta/openai' : 'https://openrouter.ai/api/v1',
  apiKey: 'sk-test',
  model,
  info: mediaModel(provider, model),
})

describe('media providers and models', () => {
  it('knows which providers make media, from their address', () => {
    expect(mediaProviderKind({ baseUrl: 'https://api.openai.com/v1', api: 'openai' })).toBe('openai')
    expect(mediaProviderKind({ baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', api: 'openai' })).toBe('google')
    expect(mediaProviderKind({ baseUrl: 'https://openrouter.ai/api/v1', api: 'openai' })).toBe('openrouter')
    expect(mediaProviderKind({ baseUrl: 'https://api.anthropic.com/v1', api: 'anthropic' })).toBeNull()
    expect(mediaProviderKind({ baseUrl: 'https://api.openai.com/v1', api: 'openai-responses' })).toBeNull()
  })

  it('takes accounts first, then keys, and keeps to what was chosen', () => {
    const s = defaultSettings()
    const keys: Record<string, string> = { openrouter: 'or', google: 'g' }
    const get = (id: string) => keys[id]
    expect(pickMediaTarget(s, 'image', get)).toMatchObject({ provider: 'google', model: 'gemini-nano-banana-2.1', apiKey: 'g' })
    expect(pickMediaTarget(s, 'video', get)).toMatchObject({ provider: 'google', model: 'gemini-omni-1.2-flash' })
    expect(pickMediaTarget(s, 'music', get)).toBeNull()
    const signedIn = { accounts: { antigravity: { name: 'Gemini', ready: true }, elevenlabs: { name: 'ElevenLabs', ready: true } } }
    expect(mediaTargets(s, 'image', get, undefined, signedIn).map((t) => t.provider)).toEqual(['antigravity', 'google', 'openrouter'])
    expect(pickMediaTarget(s, 'music', get, undefined, signedIn)).toMatchObject({ provider: 'elevenlabs', apiKey: '' })
    s.media.image = { providerId: 'openrouter', modelId: 'black-forest-labs/flux.2-pro' }
    expect(pickMediaTarget(s, 'image', get, undefined, signedIn)).toMatchObject({ provider: 'openrouter', model: 'black-forest-labs/flux.2-pro' })
    expect(pickMediaTarget(s, 'edit', get, undefined, signedIn)).toMatchObject({ provider: 'openrouter', model: 'black-forest-labs/flux.2-pro' })
    // A picture model that can't change pictures gives way for edits only.
    s.media.image = { providerId: 'openrouter', modelId: 'recraft/recraft-v4.1' }
    expect(pickMediaTarget(s, 'edit', get)).toMatchObject({ provider: 'openrouter', model: 'google/gemini-nano-banana-2.1' })
    // Chosen, but its key is gone: a job stops there.
    expect(pickMediaTarget(s, 'image', () => undefined)).toMatchObject({ provider: 'openrouter', signedOut: true })
    s.media.image = null
    expect(pickMediaTarget(s, 'image', () => undefined)).toBeNull()
  })

  it('never moves from a signed-out account to a paid key by itself', () => {
    const s = defaultSettings()
    s.media.image = { providerId: 'antigravity', modelId: 'nano-banana' }
    expect(pickMediaTarget(s, 'image', () => 'k', undefined, { accounts: { antigravity: { name: 'Gemini', ready: false } } })).toMatchObject({ provider: 'antigravity', signedOut: true })
  })

  it('stays with what was chosen or used before when it is off, instead of moving to something paid', () => {
    const s = defaultSettings()
    // Never chosen, but connected here before.
    const known = { accounts: { antigravity: { name: 'Gemini', ready: false, known: true }, elevenlabs: { name: 'ElevenLabs', ready: false } } }
    expect(pickMediaTarget(s, 'image', () => 'k', undefined, known)).toMatchObject({ provider: 'antigravity', signedOut: true })
    expect(pickMediaTarget(s, 'speech', () => 'k', undefined, known)).toMatchObject({ provider: 'google' })
    // A chosen provider without a key, or turned off.
    s.media.speech = { providerId: 'google', modelId: 'gemini-3.8-flash-tts' }
    expect(pickMediaTarget(s, 'speech', (id) => (id === 'openrouter' ? 'k' : undefined))).toMatchObject({ provider: 'google', signedOut: true })
    s.providers = s.providers.map((p) => (p.id === 'google' ? { ...p, enabled: false } : p))
    expect(pickMediaTarget(s, 'speech', () => 'k')).toMatchObject({ provider: 'google', signedOut: true, apiKey: '' })
  })

  it('takes a saved model that its maker turned off as no choice', () => {
    const s = defaultSettings()
    s.media.image = { providerId: 'google', modelId: 'imagen-4.0-generate-001' }
    s.media.video = { providerId: 'openai', modelId: 'sora-2' }
    expect(pickMediaTarget(s, 'image', () => 'k')).toMatchObject({ provider: 'google', model: 'gemini-nano-banana-2.1' })
    expect(pickMediaTarget(s, 'video', () => 'k')).toMatchObject({ provider: 'google', model: 'gemini-omni-1.2-flash' })
  })

  it('stops offering a model on the day it ends', () => {
    const ids = (day: string) => mediaModels('openai', 'speech', undefined, Date.parse(day)).map((m) => m.id)
    expect(ids('2027-01-05')).toEqual(['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd'])
    expect(ids('2027-01-06')).toEqual([])
  })

  it('falls back through retired default models only', () => {
    expect(modelCandidates({ provider: 'google', model: 'gemini-omni-1.2-flash' }, 'video')).toEqual(['gemini-omni-1.2-flash', 'gemini-omni-1.1-flash'])
    // Never one that costs more than what was said.
    expect(modelCandidates({ provider: 'google', model: 'gemini-nano-banana-2.1' }, 'image')).toEqual(['gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image', 'gemini-2.5-flash-image'])
    expect(modelCandidates({ provider: 'openai', model: 'my-model' }, 'image')).toEqual(['my-model'])
    expect(modelCandidates({ provider: 'openrouter', model: 'google/gemini-nano-banana-2.1' }, 'image')).toEqual(['google/gemini-nano-banana-2.1'])
  })

  it('rounds video lengths and estimates prices', () => {
    const info = { id: 'v', name: 'V', kinds: ['video' as const], seconds: [5, 10] }
    expect(videoSeconds({ info }, 9)).toBe(10)
    expect(videoSeconds({}, 7)).toBe(6)
    const cost = (provider: MediaTarget['provider'], model: string, job: Parameters<typeof estimateCost>[1], out = {}) => estimateCost({ provider, model }, job, out)
    expect(cost('google', 'gemini-omni-1.2-flash', { kind: 'video' }, { seconds: 8 })).toBeCloseTo(0.56)
    expect(cost('openai', 'gpt-image-2.6-flare', { kind: 'image', quality: 'low' })).toBeCloseTo(0.025)
    expect(cost('openai', 'tts-1', { kind: 'speech', text: 'x'.repeat(500) })).toBeCloseTo(0.0075)
    expect(cost('google', 'gemini-3.8-flash-tts', { kind: 'speech', text: 'x'.repeat(900) })).toBeCloseTo(0.027)
    expect(cost('openai', 'unknown', { kind: 'image' })).toBeNull()
    expect(cost('antigravity', 'nano-banana', { kind: 'image' })).toBeNull()
  })

  it("reads an MP4's own length", () => {
    const box = Buffer.alloc(40)
    box.write('mvhd', 4, 'latin1')
    box.writeUInt32BE(1000, 20)
    box.writeUInt32BE(8200, 24)
    expect(mp4Seconds(box)).toBe(8.2)
    expect(mp4Seconds(MP4)).toBeUndefined()
  })

  it('names files from the prompt', () => {
    expect(mediaFileName('A sunset over Bakı, oil painting!', '.png', 0)).toBe('a-sunset-over-baki-oil-painting-0.png')
    expect(mediaFileName('???', '.mp3', 36)).toBe('media-10.mp3')
    expect(extFor('audio/mpeg')).toBe('.mp3')
    expect(extFor('image/png; q=1')).toBe('.png')
  })

  it('wraps PCM in a WAV header', () => {
    const wav = pcmToWav(new Uint8Array(480), 24_000)
    expect(wav.length).toBe(524)
    expect(Buffer.from(wav.subarray(0, 4)).toString()).toBe('RIFF')
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(24_000)
  })
})

describe('media clients', () => {
  it('OpenAI: generates a picture', async () => {
    const { f, seen } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }] }))
    const out = await runMedia(target('openai', 'gpt-image-2.6-flare'), { kind: 'image', prompt: 'a cat', shape: 'landscape', quality: 'low', transparent: true }, { fetch: f })
    expect(seen[0]).toMatchObject({ url: 'https://api.openai.com/v1/images/generations', headers: { authorization: 'Bearer sk-test' } })
    expect(seen[0].body).toMatchObject({ model: 'gpt-image-2.6-flare', prompt: 'a cat', size: '1536x1024', quality: 'low', background: 'transparent' })
    expect(Buffer.from(out.bytes).equals(PNG)).toBe(true)
    expect(out).toMatchObject({ mediaType: 'image/png', model: 'gpt-image-2.6-flare' })
    expect(out.cost).toBeCloseTo(0.025)
  })

  it('OpenAI: edits pictures as a form upload', async () => {
    const { f, seen } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }] }))
    const img = { name: 'a.png', mediaType: 'image/png', base64: PNG.toString('base64') }
    await runMedia(target('openai', 'gpt-image-2.6-flare'), { kind: 'edit', prompt: 'make it blue', images: [img, { ...img, name: 'b.png' }] }, { fetch: f })
    expect(seen[0].url).toBe('https://api.openai.com/v1/images/edits')
    expect(seen[0].body).toMatchObject({ model: ['gpt-image-2.6-flare'], prompt: ['make it blue'], 'image[]': ['<file a.png image/png>', '<file b.png image/png>'] })
  })

  it('OpenAI: speech through /audio/speech', async () => {
    const { f, seen } = fakeFetch(() => new Response(new Uint8Array([1, 2, 3])))
    const out = await runMedia(target('openai', 'gpt-4o-mini-tts'), { kind: 'speech', text: 'Salam', voice: 'nova', style: 'cheerful' }, { fetch: f })
    expect(seen[0].url).toBe('https://api.openai.com/v1/audio/speech')
    expect(seen[0].body).toMatchObject({ model: 'gpt-4o-mini-tts', voice: 'nova', input: 'Salam', instructions: 'cheerful' })
    expect(out).toMatchObject({ mediaType: 'audio/mpeg' })
  })

  it('OpenAI makes no video', async () => {
    await expect(runMedia(target('openai', 'x'), { kind: 'video', prompt: 'x' }, { fetch: fakeFetch(() => json({})).f })).rejects.toThrow(/pictures and speech only/)
  })

  it('reports refused keys plainly and tries the next model when one is retired', async () => {
    const refused = fakeFetch(() => json({ error: { message: 'Incorrect API key' } }, 401))
    await expect(runMedia(target('openai', 'gpt-image-2.6-flare'), { kind: 'image', prompt: 'x' }, { fetch: refused.f })).rejects.toThrow(/refused the API key: Incorrect API key/)
    const retired = fakeFetch((_u, _i, n) => (n === 0 ? json({ error: { message: 'model not found' } }, 404) : json({ data: [{ b64_json: PNG.toString('base64') }] })))
    const out = await runMedia(target('openai', 'gpt-image-2.6-sunburst'), { kind: 'image', prompt: 'x' }, { fetch: retired.f })
    expect(out.model).toBe('gpt-image-2.6-flare')
  })

  it('Google: Gemini makes a picture in the wanted shape and size', async () => {
    const parts = [{ thought: true, inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { text: 'Here you go' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }]
    const { f, seen } = fakeFetch(() => json({ candidates: [{ content: { parts } }] }))
    const out = await runMedia(target('google', 'gemini-nano-banana-2.1'), { kind: 'image', prompt: 'a cat', shape: 'portrait', quality: 'high' }, { fetch: f })
    expect(seen[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-2.1:generateContent')
    expect(seen[0].headers['x-goog-api-key']).toBe('sk-test')
    expect(seen[0].body).toMatchObject({ generationConfig: { responseModalities: ['TEXT', 'IMAGE'], responseFormat: { image: { aspectRatio: '9:16', imageSize: '2K' } } } })
    expect(out).toMatchObject({ mediaType: 'image/png', note: 'Here you go' })
    // Not the draft the model thought with.
    expect(Buffer.from(out.bytes).equals(PNG)).toBe(true)
    expect(out.cost).toBeCloseTo(0.05)
  })

  it('Google: Gemini edits a picture', async () => {
    const { f, seen } = fakeFetch(() => json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }] }))
    const img = { name: 'a.png', mediaType: 'image/png', base64: 'AAAA' }
    await runMedia(target('google', 'gemini-2.5-flash-image'), { kind: 'edit', prompt: 'add a hat', images: [img], shape: 'square' }, { fetch: f })
    expect(seen[0].body).toMatchObject({ contents: [{ parts: [{ inline_data: { mime_type: 'image/png', data: 'AAAA' } }, { text: 'add a hat' }] }], generationConfig: { imageConfig: { aspectRatio: '1:1' } } })
  })

  it('Google: speech with a voice and a way to say it', async () => {
    const wav = pcmToWav(new Uint8Array(48_000), 24_000) // one second
    const { f, seen } = fakeFetch(() => json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: Buffer.from(wav).toString('base64') } }] } }] }))
    const out = await runMedia(target('google', 'gemini-3.8-flash-tts'), { kind: 'speech', text: 'Merhaba', voice: 'Puck', style: 'Say warmly' }, { fetch: f })
    expect(seen[0].body).toMatchObject({
      contents: [{ parts: [{ text: 'Merhaba', speech_metadata: { style: 'Say warmly' } }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: 'Puck' } } },
    })
    expect(out).toMatchObject({ mediaType: 'audio/wav', seconds: 1 })
    expect(out.bytes.length).toBe(48_044)
    // Raw samples get a header.
    const raw = fakeFetch(() => json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.alloc(24_000).toString('base64') } }] } }] }))
    expect(await runMedia(target('google', 'gemini-3.8-flash-tts'), { kind: 'speech', text: 'x' }, { fetch: raw.f })).toMatchObject({ mediaType: 'audio/wav', seconds: 0.5 })
  })

  it('Google: an Omni video from a picture, fetched with the key once it is ready', async () => {
    const { f, seen } = fakeFetch((url, _i, n) => {
      if (url.includes(':download')) return new Response(MP4, { headers: { 'content-type': 'video/mp4' } })
      if (n === 0) return json({ status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'video', uri: 'https://generativelanguage.googleapis.com/v1beta/files/f1' }] }] })
      return json({ state: n === 1 ? 'PROCESSING' : 'ACTIVE' })
    })
    const img = { name: 'start.png', mediaType: 'image/png', base64: 'AAAA' }
    const out = await runMedia(target('google', 'gemini-omni-1.2-flash'), { kind: 'video', prompt: 'a bird', image: img, shape: 'portrait' }, { fetch: f, pollMs: 1 })
    const root = 'https://generativelanguage.googleapis.com/v1beta'
    expect(seen.map((x) => `${x.method} ${x.url}`)).toEqual([`POST ${root}/interactions`, `GET ${root}/files/f1`, `GET ${root}/files/f1`, `GET ${root}/files/f1:download?alt=media`])
    expect(seen[0].body).toEqual({
      model: 'gemini-omni-1.2-flash',
      input: [{ type: 'image', data: 'AAAA', mime_type: 'image/png' }, { type: 'text', text: 'a bird' }],
      generation_config: { video_config: { task: 'image_to_video' } },
      response_format: { type: 'video', aspect_ratio: '9:16', resolution: '720p', delivery: 'uri' },
    })
    expect(seen.at(-1)!.headers['x-goog-api-key']).toBe('sk-test')
    expect(out).toMatchObject({ mediaType: 'video/mp4' })
    const said = fakeFetch(() => json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I will not make this.' }] }] }))
    await expect(runMedia(target('google', 'gemini-omni-1.2-flash'), { kind: 'video', prompt: 'x' }, { fetch: said.f })).rejects.toThrow(/I will not make this/)
  })

  it('OpenRouter: a picture with its reported cost', async () => {
    const { f, seen } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64'), media_type: 'image/webp' }], usage: { cost: 0.0312 } }))
    const img = { name: 'a.png', mediaType: 'image/png', base64: 'AAAA' }
    const out = await runMedia(target('openrouter', 'google/gemini-nano-banana-2.1'), { kind: 'edit', prompt: 'a cat', images: [img], shape: 'landscape', quality: 'high' }, { fetch: f })
    expect(seen[0].url).toBe('https://openrouter.ai/api/v1/images')
    expect(seen[0].body).toEqual({ model: 'google/gemini-nano-banana-2.1', prompt: 'a cat', aspect_ratio: '16:9', input_references: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] })
    expect(out).toMatchObject({ cost: 0.0312, mediaType: 'image/webp' })
  })

  it('OpenRouter: speech, asking again when a model only makes the other kind of file', async () => {
    const { f, seen } = fakeFetch((_u, _i, n) => (n === 0 ? json({ error: { message: 'response_format mp3 is not supported by this model' } }, 400) : new Response(new Uint8Array(48_000), { headers: { 'content-type': 'audio/pcm;rate=24000' } })))
    const out = await runMedia(target('openrouter', 'some/voice'), { kind: 'speech', text: 'Salam', voice: 'nova', style: 'calm' }, { fetch: f })
    expect(seen.map((x) => (x.body as { response_format: string }).response_format)).toEqual(['mp3', 'pcm'])
    expect(seen[1].body).toEqual({ model: 'some/voice', input: 'Salam', voice: 'nova', instructions: 'calm', response_format: 'pcm' })
    expect(out).toMatchObject({ mediaType: 'audio/wav', seconds: 1 })
    const mp3 = fakeFetch(() => new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'audio/mpeg' } }))
    expect(await runMedia(target('openrouter', 'elevenlabs/eleven-v4'), { kind: 'speech', text: 'x'.repeat(1000) }, { fetch: mp3.f })).toMatchObject({ mediaType: 'audio/mpeg', cost: 0.08 })
    expect(mp3.seen[0].body).toMatchObject({ voice: 'george' })
  })

  it('OpenRouter: a video job is checked until done, and a failed one says why', async () => {
    const { f, seen } = fakeFetch((url, _i, n) => (url.includes('/content') ? new Response(MP4) : json({ id: 'v1', status: n === 0 ? 'pending' : n === 1 ? 'in_progress' : 'completed', usage: { cost: 0.4 } })))
    const out = await runMedia(target('openrouter', 'bytedance/seedance-2.6-flash'), { kind: 'video', prompt: 'waves', seconds: 7 }, { fetch: f, pollMs: 1 })
    expect(seen.map((x) => `${x.method} ${x.url}`)).toEqual(['POST https://openrouter.ai/api/v1/videos', 'GET https://openrouter.ai/api/v1/videos/v1', 'GET https://openrouter.ai/api/v1/videos/v1', 'GET https://openrouter.ai/api/v1/videos/v1/content?index=0'])
    expect(seen[0].body).toEqual({ model: 'bytedance/seedance-2.6-flash', prompt: 'waves', duration: 6, aspect_ratio: '16:9' })
    expect(out).toMatchObject({ cost: 0.4, seconds: 6, mediaType: 'video/mp4' })
    const bad = fakeFetch((_u, _i, n) => json(n === 0 ? { id: 'v', status: 'pending' } : { id: 'v', status: 'failed', error: 'moderation' }))
    await expect(runMedia(target('openrouter', 'x'), { kind: 'video', prompt: 'x' }, { fetch: bad.f, pollMs: 1 })).rejects.toThrow(/moderation/)
  })

  it('an account runs its own way, and says so when it is signed out', async () => {
    const t: MediaTarget = { ...target('antigravity', 'nano-banana'), providerName: 'Gemini', apiKey: '' }
    const out = { bytes: new Uint8Array(PNG), mediaType: 'image/png', model: 'nano-banana', cost: null, paid: 'plan' as const }
    expect(await runMedia(t, { kind: 'image', prompt: 'x' }, { accounts: { antigravity: async () => out } })).toBe(out)
    await expect(runMedia({ ...t, signedOut: true }, { kind: 'image', prompt: 'x' }, { accounts: { antigravity: async () => out } })).rejects.toMatchObject({ code: 'signIn' })
  })
})

function media(f: typeof fetch, over: Partial<MediaAccess> = {}) {
  const recorded: { model: string; cost: number | null }[] = []
  const access: MediaAccess = {
    target: () => target('openai', 'gpt-image-2.6-flare'),
    folder: 'media',
    vision: true,
    defaults: { voice: () => undefined, quality: 'medium', videoSeconds: 8 },
    record: (t, out) => recorded.push({ model: t.model, cost: out.cost }),
    fetch: f,
    pollMs: 1,
    ...over,
  }
  return { access, recorded }
}

describe('media tools', () => {
  it('generate_image saves a PNG in the media folder and shows it to the model', async () => {
    const dir = tmpDir()
    const { f } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }] }))
    const { access, recorded } = media(f)
    const checkpoints: [string, string | null][] = []
    const res = await generateImageTool.execute(generateImageTool.parse({ prompt: 'Red fox logo' }), ctx(dir, { media: access, checkpoint: (a, b) => checkpoints.push([a, b]) }))
    expect(res.isError).toBeFalsy()
    const files = fs.readdirSync(path.join(dir, 'media'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^red-fox-logo-\w+\.png$/)
    expect(res.content).toContain(`media/${files[0]}`)
    expect(res.display).toMatchObject({ kind: 'media', media: 'image', mediaType: 'image/png', model: 'gpt-image-2.6-flare' })
    expect(res.images?.[0]).toMatchObject({ mediaType: 'image/png', data: PNG.toString('base64') })
    expect(recorded).toEqual([{ model: 'gpt-image-2.6-flare', cost: expect.closeTo(0.044) }])
    // Undoing the turn leaves a made picture alone, unless it was asked for at a path.
    expect(checkpoints).toEqual([])
    await generateImageTool.execute(generateImageTool.parse({ prompt: 'Red fox logo', path: 'site/logo.png' }), ctx(dir, { media: access, checkpoint: (a, b) => checkpoints.push([a, b]) }))
    expect(checkpoints).toEqual([[path.join(dir, 'site', 'logo.png'), null]])
  })

  it('keeps the asked path, fixes its extension and never overwrites', async () => {
    const dir = tmpDir()
    fs.mkdirSync(path.join(dir, 'assets'))
    fs.writeFileSync(path.join(dir, 'assets', 'hero.png'), 'old')
    const { f } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }] }))
    const res = await generateImageTool.execute(generateImageTool.parse({ prompt: 'x', path: 'assets/hero.jpg' }), ctx(dir, { media: media(f, { vision: false }).access }))
    expect(res.content).toContain('assets/hero-2.png')
    expect(res.images).toBeUndefined()
    expect(fs.readFileSync(path.join(dir, 'assets', 'hero.png'), 'utf8')).toBe('old')
    const outside = await generateImageTool.execute(generateImageTool.parse({ prompt: 'x', path: '../elsewhere.png' }), ctx(dir, { media: media(f).access }))
    expect(outside).toMatchObject({ isError: true })
    expect(outside.content).toMatch(/outside/)
  })

  it('edit_image reads the pictures and refuses other files', async () => {
    const dir = tmpDir()
    fs.writeFileSync(path.join(dir, 'cat.png'), PNG)
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'hi')
    const { f, seen } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }] }))
    const res = await editImageTool.execute(editImageTool.parse({ images: ['cat.png'], prompt: 'add a hat' }), ctx(dir, { media: media(f).access }))
    expect(res.content).toMatch(/Saved image to media\/cat-add-a-hat-\w+\.png/)
    expect(seen[0].body).toMatchObject({ image: ['<file cat.png image/png>'] })
    const bad = await editImageTool.execute(editImageTool.parse({ images: ['notes.txt'], prompt: 'x' }), ctx(dir, { media: media(f).access }))
    expect(bad).toMatchObject({ isError: true })
    const missing = await editImageTool.execute(editImageTool.parse({ images: ['nope.png'], prompt: 'x' }), ctx(dir, { media: media(f).access }))
    expect(missing.content).toMatch(/not found/)
  })

  it('generate_speech uses the default voice and saves MP3', async () => {
    const dir = tmpDir()
    const { f, seen } = fakeFetch(() => new Response(new Uint8Array([9, 9])))
    const { access } = media(f, { target: () => target('openai', 'gpt-4o-mini-tts'), defaults: { voice: () => 'coral', quality: 'medium', videoSeconds: 8 } })
    const res = await generateSpeechTool.execute(generateSpeechTool.parse({ text: 'Welcome aboard', path: 'audio/welcome' }), ctx(dir, { media: access }))
    expect(res.content).toContain('Saved audio to audio/welcome.mp3')
    expect(seen[0].body).toMatchObject({ voice: 'coral' })
    expect(res.display).toMatchObject({ media: 'audio', mediaType: 'audio/mpeg' })
  })

  it('generate_video waits for the job and saves MP4', async () => {
    const dir = tmpDir()
    const { f } = fakeFetch((url, _i, n) => (url.includes('/content') ? new Response(MP4) : json(n === 0 ? { id: 'v', status: 'pending' } : { id: 'v', status: 'completed', usage: { cost: 0.8 } })))
    const res = await generateVideoTool.execute(generateVideoTool.parse({ prompt: 'Drone shot of mountains' }), ctx(dir, { media: media(f, { target: () => target('openrouter', 'bytedance/seedance-2.6-flash') }).access }))
    expect(res.content).toMatch(/Saved video to media\/drone-shot-of-mountains-\w+\.mp4 \(1 KB, 8 s; bytedance\/seedance-2\.6-flash via OpenRouter, about \$0\.80\)/)
  })

  it('music on an account is told to the Media page and says what paid for it', async () => {
    const dir = tmpDir()
    const made: string[] = []
    const access = media(fetch, {
      target: () => ({ ...target('elevenlabs', 'elevenlabs'), providerName: 'ElevenLabs' }),
      accounts: { elevenlabs: async () => ({ bytes: new Uint8Array([1]), mediaType: 'audio/mpeg', model: 'elevenlabs', cost: null, paid: 'credits' }) },
      made: (m) => made.push(`${m.kind} ${m.prompt} ${path.basename(m.file)}`),
    }).access
    const res = await generateMusicTool.execute(generateMusicTool.parse({ prompt: 'Calm piano', path: 'song' }), ctx(dir, { media: access }))
    expect(res.content).toContain("from the user's credits")
    expect(res.display).toMatchObject({ kind: 'media', media: 'audio', paid: 'credits' })
    expect(made).toEqual(['music Calm piano song.mp3'])
  })

  it('leaves another source to the user when the plan is used up', async () => {
    const access = media(fetch, {
      target: () => target('antigravity', 'nano-banana'),
      accounts: { antigravity: async () => Promise.reject(new MediaError('Used up for now.', 429, 'limit')) },
    }).access
    const res = await generateImageTool.execute(generateImageTool.parse({ prompt: 'x' }), ctx(tmpDir(), { media: access }))
    expect(res).toMatchObject({ isError: true })
    expect(res.content).toMatch(/Used up for now\. Do not try again/)
  })

  it('says what to set up when nothing makes that kind', async () => {
    const dir = tmpDir()
    const none = await generateVideoTool.execute(generateVideoTool.parse({ prompt: 'x' }), ctx(dir))
    expect(none.content).toMatch(/Nothing that makes media is set up/)
    const noVideo = await generateVideoTool.execute(generateVideoTool.parse({ prompt: 'x' }), ctx(dir, { media: media(fetch, { target: () => null }).access }))
    expect(noVideo.content).toMatch(/Nothing set up makes video/)
  })
})

describe('media permissions', () => {
  const cwd = '/proj'
  const base = { allow: [], deny: [], allowOutsideWorkspace: false }

  it('every kind asks in every mode, with its own reason', () => {
    expect(new Permissions({ ...base, mode: 'ask' }, cwd).check(generateImageTool, 'x')).toEqual({ decision: 'ask', reason: 'Creates a picture with a paid AI model.' })
    expect(new Permissions({ ...base, mode: 'acceptEdits' }, cwd).check(generateSpeechTool, 'x')).toMatchObject({ decision: 'ask' })
    expect(new Permissions({ ...base, mode: 'auto' }, cwd).check(generateImageTool, 'x')).toMatchObject({ decision: 'ask' })
    for (const tool of builtinTools().filter((t) => MEDIA_TOOLS.includes(t.name))) {
      const p = new Permissions({ ...base, mode: 'auto', allow: [tool.name] }, cwd)
      p.remember(tool, 'x')
      expect(p.check(tool, 'x')).toMatchObject({ decision: 'ask' })
      expect(p.suggestRule(tool, 'x')).toBe('')
    }
    expect(new Permissions({ ...base, mode: 'plan' }, cwd).check(generateImageTool, 'x')).toMatchObject({ decision: 'deny' })
  })

  it('video asks every time, even in Full auto and with allow rules, and offers no "always allow"', () => {
    const p = new Permissions({ ...base, mode: 'auto', allow: ['generate_video'] }, cwd)
    expect(p.check(generateVideoTool, 'x')).toMatchObject({ decision: 'ask', reason: 'Creates a video with a paid AI model.' })
    expect(p.suggestRule(generateVideoTool, 'x')).toBe('')
    p.remember(generateVideoTool, 'x')
    expect(p.sessionAllow).toEqual([])
    expect(p.check(generateVideoTool, 'x')).toMatchObject({ decision: 'ask' })
    expect(new Permissions({ ...base, mode: 'plan' }, cwd).check(generateVideoTool, 'x')).toMatchObject({ decision: 'deny' })
    // Deny rules still win.
    expect(new Permissions({ ...base, mode: 'auto', deny: ['generate_video'] }, cwd).check(generateVideoTool, 'x')).toMatchObject({ decision: 'deny' })
  })

  it('AFK mode refuses video instead of asking', () => {
    const p = new Permissions({ ...base, mode: 'auto' }, cwd)
    p.setAfk(true)
    expect(p.check(generateVideoTool, 'x')).toMatchObject({ decision: 'deny', reason: expect.stringContaining('nobody is watching') })
  })
})

describe('media in the agent', () => {
  const call = (id: string, name: string, args: object): StreamEvent => ({ type: 'tool_call', call: { id, name, arguments: JSON.stringify(args) } })

  async function setup(script: ConstructorParameters<typeof MockProvider>[0], keys: Record<string, string>, f?: typeof fetch, more: { answer?: PermissionAnswer; onAsk?: () => void; media?: ConstructorParameters<typeof Agent>[0]['media'] } = {}) {
    const dir = tmpDir()
    const provider = new MockProvider(script)
    const registry = new ProviderRegistry([], () => undefined)
    registry.register(provider)
    registry.seedCache('mock', await provider.listModels())
    const settings = defaultSettings()
    settings.permissions.mode = 'auto'
    const permissions = new Permissions(settings.permissions, dir)
    const asked: string[] = []
    const costs: unknown[] = []
    const events: AgentEvent[] = []
    const usage = new UsageTracker(null)
    const agent = new Agent({
      session: newSession(dir, { providerId: 'mock', modelId: 'm' }),
      registry,
      tools: builtinTools(),
      settings,
      usage,
      permissions,
      askPermission: async (req) => {
        asked.push(req.tool)
        costs.push(req.media)
        more.onAsk?.()
        return more.answer ?? { type: 'allow' }
      },
      onEvent: (e) => events.push(e),
      secret: (id) => keys[id],
      mediaFetch: f,
      mediaPollMs: 1,
      media: more.media,
    })
    return { dir, agent, provider, permissions, asked, costs, usage, settings, events }
  }

  const names = (p: MockProvider, i = 0) => (p.requests[i].tools ?? []).map((t) => t.name)

  it('offers only the media tools some provider with a key makes', async () => {
    const none = await setup([[{ type: 'text', delta: 'hi' }]], {})
    await none.agent.send('hi')
    expect(names(none.provider).filter((n) => /image|speech|video/.test(n))).toEqual([])

    const or = await setup([[{ type: 'text', delta: 'hi' }]], { openrouter: 'k' })
    await or.agent.send('hi')
    expect(names(or.provider).filter((n) => /image|speech|video|music|sound/.test(n))).toEqual(['generate_image', 'edit_image', 'generate_speech', 'generate_video'])

    const off = await setup([[{ type: 'text', delta: 'hi' }]], { openai: 'k' })
    off.settings.media.enabled = false
    await off.agent.send('hi')
    expect(names(off.provider).filter((n) => /image|speech|video/.test(n))).toEqual([])
  })

  it('asks before a picture and a video in Full auto, with the source and the price, and counts the cost', async () => {
    const { f } = fakeFetch((url, _i, n) => {
      if (url.endsWith('/images')) return json({ data: [{ b64_json: PNG.toString('base64') }], usage: { cost: 0.03 } })
      if (url.includes('/content')) return new Response(MP4)
      return json(n === 1 ? { id: 'v', status: 'pending' } : { id: 'v', status: 'completed' })
    })
    const { agent, provider, asked, costs, usage, dir, events } = await setup(
      [[call('1', 'generate_image', { prompt: 'logo', quality: 'low' })], [call('2', 'generate_video', { prompt: 'intro' })], [{ type: 'text', delta: 'Done.' }]],
      { openrouter: 'k' },
      f,
    )
    await agent.send('make a logo and an intro')
    expect(asked).toEqual(['generate_image', 'generate_video'])
    expect(fs.readdirSync(path.join(dir, 'media')).map((n) => path.extname(n)).sort()).toEqual(['.mp4', '.png'])
    const records = usage.all().filter((r) => r.providerId === 'openrouter')
    expect(records.map((r) => r.modelId)).toEqual(['google/gemini-nano-banana-2.1', 'google/gemini-omni-1.2-flash'])
    expect(records[0].cost).toBeCloseTo(0.03)
    // What it goes to and costs is said before it runs.
    expect(costs).toEqual([
      { source: 'OpenRouter', model: 'Nano Banana 2.1', pays: 'each', usd: 0.034 },
      { source: 'OpenRouter', model: 'Gemini Omni 1.2 Flash', pays: 'each', usd: null },
    ])
    // The picture went back to the model.
    const toolMsg = provider.requests[1].messages.find((m) => m.role === 'tool')
    expect(toolMsg).toMatchObject({ images: [{ mediaType: 'image/png' }] })
    expect(events.some((e) => e.type === 'tool_end' && e.result.display?.kind === 'media')).toBe(true)
  })

  it('a no spends nothing', async () => {
    const { f, seen: calls } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }] }))
    const s = await setup([[call('1', 'generate_image', { prompt: 'logo' })], [{ type: 'text', delta: 'Okay.' }]], { openrouter: 'k' }, f, { answer: { type: 'deny' } })
    await s.agent.send('make a logo')
    expect(s.asked).toEqual(['generate_image'])
    expect(calls).toHaveLength(0)
  })

  it('runs on what was allowed, also when another source comes first meanwhile', async () => {
    const { f, seen: calls } = fakeFetch(() => json({ data: [{ b64_json: PNG.toString('base64') }], usage: { cost: 0.03 } }))
    const keys: Record<string, string> = { google: 'g' }
    const s = await setup([[call('1', 'generate_image', { prompt: 'logo' })], [{ type: 'text', delta: 'Done.' }]], keys, f, {
      onAsk: () => {
        delete keys.google
        keys.openrouter = 'k'
      },
    })
    await s.agent.send('make a logo')
    expect(s.costs).toMatchObject([{ model: 'Nano Banana 2.1', usd: 0.034 }])
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['generativelanguage.googleapis.com'])
  })

  it("a picture on the user's own plan doesn't ask in Full auto, and a signed-out plan never moves to a paid key", async () => {
    const { f, seen: calls } = fakeFetch(() => json({}))
    const made = vi.fn(async (): Promise<MediaOutput> => ({ bytes: new Uint8Array(PNG), mediaType: 'image/png', model: 'nano-banana', cost: null, paid: 'plan' }))
    const media = (ready: boolean) => ({ sources: () => ({ accounts: { antigravity: { name: 'Gemini', ready, known: true } } }), accounts: { antigravity: made } })
    const on = await setup([[call('1', 'generate_image', { prompt: 'logo' })], [{ type: 'text', delta: 'Done.' }]], { openrouter: 'k' }, f, { media: media(true) })
    await on.agent.send('make a logo')
    expect(on.asked).toEqual([])
    expect(made).toHaveBeenCalledTimes(1)
    const out = await setup([[call('1', 'generate_image', { prompt: 'logo' })], [{ type: 'text', delta: 'Done.' }]], { openrouter: 'k' }, f, { media: media(false) })
    await out.agent.send('make a logo')
    expect(out.asked).toEqual([])
    expect(calls).toHaveLength(0)
    expect(out.provider.requests[1].messages.find((m) => m.role === 'tool')?.content).toContain('signed out')
  })

  it("the month's ElevenLabs credits are no purchase: Full auto doesn't ask for them, the other modes do", async () => {
    const { f } = fakeFetch(() => json({}))
    const made = vi.fn(async (): Promise<MediaOutput> => ({ bytes: new Uint8Array([1]), mediaType: 'audio/mpeg', model: 'elevenlabs', cost: null, paid: 'credits' }))
    const media = { sources: () => ({ accounts: { elevenlabs: { name: 'ElevenLabs', ready: true } } }), accounts: { elevenlabs: made } }
    const script = (): Parameters<typeof setup>[0] => [[call('1', 'generate_sound', { prompt: 'rain' })], [{ type: 'text', delta: 'Done.' }]]
    const auto = await setup(script(), {}, f, { media })
    await auto.agent.send('make rain')
    expect(auto.asked).toEqual([])
    expect(made).toHaveBeenCalledTimes(1)
    const ask = await setup(script(), {}, f, { media })
    ask.permissions.setMode('acceptEdits')
    await ask.agent.send('make rain')
    expect(ask.asked).toHaveLength(1)
  })
})

describe("OpenRouter's list", () => {
  it('reads pictures, voices and videos with their prices', () => {
    expect(
      parsePictures({
        data: [
          { id: 'google/nb', name: 'Google: Nano Banana', architecture: { input_modalities: ['text', 'image'], output_modalities: ['image', 'text'] }, pricing: { prompt: '0.0000005', image_output: '0.00003' } },
          { id: 'recraft/v4', name: 'Recraft: V4', architecture: { input_modalities: ['text'], output_modalities: ['image'] }, pricing: {} },
          { id: 'x/chat', name: 'Chat', architecture: { output_modalities: ['text'] } },
        ],
      }),
    ).toEqual([
      { id: 'google/nb', name: 'Nano Banana', kinds: ['image', 'edit'], price: { per: 'image', usd: expect.closeTo(0.0336) } },
      { id: 'recraft/v4', name: 'V4', kinds: ['image'] },
    ])
    expect(parseVoices({ data: [{ id: 'e/v4', name: 'ElevenLabs: Eleven v4', architecture: { output_modalities: ['speech'] }, pricing: { prompt: '0.00008', completion: '0' }, supported_voices: ['george', 'sarah'] }] })).toEqual([
      { id: 'e/v4', name: 'Eleven v4', kinds: ['speech'], price: { per: 'chars', usd: expect.closeTo(0.08) }, voices: ['george', 'sarah'] },
    ])
    expect(parseVideos({ data: [{ id: 'b/s', name: 'ByteDance: Seedance', pricing_skus: { duration_seconds_720p: '0.03', duration_seconds_1080p: '0.07', image: '1' }, supported_durations: [5, 10] }] })).toEqual([
      { id: 'b/s', name: 'Seedance', kinds: ['video'], price: { per: 'second', usd: 0.03, from: true }, seconds: [5, 10] },
    ])
    expect(parseVoices(null)).toEqual([])
    expect(parseVideos({ data: 'x' })).toEqual([])
  })
})
