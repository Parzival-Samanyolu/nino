import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { formatDay } from '@harness/core/i18n'
import { estimateCost, videoSeconds, type MediaPrice } from '@harness/core/media'
import type { MediaItem, MediaJobView, MediaKind, MediaModel, MediaOptions, MediaQuality, MediaSourceView } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { api } from './api'
import { useFormat, useT } from './i18n'

/** What the Media page is about: each has its own list and its own message box. */
export type MediaArea = 'pictures' | 'voice' | 'video' | 'audio'
export const MEDIA_AREAS: MediaArea[] = ['pictures', 'voice', 'video', 'audio']
export const AREA_KINDS: Record<MediaArea, MediaKind[]> = { pictures: ['image', 'edit'], voice: ['speech'], video: ['video'], audio: ['music', 'sound'] }
export const areaOf = (kind: MediaKind): MediaArea => MEDIA_AREAS.find((a) => AREA_KINDS[a].includes(kind))!

// ---------- what was made and is being made, kept while the app runs ----------

interface Store {
  items: MediaItem[]
  jobs: MediaJobView[]
  ready: boolean
}
let store: Store = { items: [], jobs: [], ready: false }
const listeners = new Set<() => void>()
const put = (next: Store) => {
  store = next
  for (const l of listeners) l()
}
let started = false
function start() {
  if (started) return
  started = true
  api.onEvent((e) => {
    if (e.type === 'media') put({ items: e.items ?? store.items, jobs: e.jobs, ready: true })
  })
  void api.media.list().then((x) => put({ ...x, ready: true }))
}

export function useMedia(): Store {
  useEffect(start, [])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => store,
  )
}

/** What is connected and what each kind goes to, as it changes. */
export function useMediaOptions(onError: (e: unknown) => void): MediaOptions | null {
  const [options, setOptions] = useState<MediaOptions | null>(null)
  useEffect(() => {
    const ask = () => void api.media.options().then(setOptions, onError)
    ask()
    return api.onEvent((e) => e.type === 'media_options' && ask())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return options
}

/** The source and model a kind goes to now. */
export function usedFor(options: MediaOptions | null, kind: MediaKind): { source: MediaSourceView; model: MediaModel } | null {
  const use = options?.use[kind]
  const source = options?.sources.find((s) => s.id === use?.providerId)
  const model = source?.models.find((m) => m.id === use!.model)
  return source && model ? { source, model } : null
}

// ---------- versions of a picture ----------

export interface Versions {
  id: string
  /** Oldest first. */
  all: MediaItem[]
  /** The one that shows, and that changes start from. */
  now: MediaItem
  at: number
}

export function versionsOf(items: MediaItem[]): Versions[] {
  const by = new Map<string, MediaItem[]>()
  for (const i of items) by.set(i.root ?? i.id, [...(by.get(i.root ?? i.id) ?? []), i])
  return [...by.entries()]
    .map(([id, list]) => {
      const all = [...list].sort((a, b) => a.createdAt - b.createdAt)
      const now = all.reduce((best, i) => ((i.front ?? i.createdAt) >= (best.front ?? best.createdAt) ? i : best))
      return { id, all, now, at: all.at(-1)!.createdAt }
    })
    .sort((a, b) => b.at - a.at)
}

// ---------- words for prices and times ----------

const usd = (n: number) => (n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`)
const PER: Record<MediaPrice['per'], MessageKey> = { image: 'media.price.image', second: 'media.price.second', minute: 'media.price.minute', chars: 'media.price.chars' }

export function useMediaWords() {
  const { t, lang } = useT()
  const fmt = useFormat()
  return useMemo(() => {
    const unit = (source: Pick<MediaSourceView, 'pays'>, m: MediaModel, quality: MediaQuality = 'medium') =>
      source.pays === 'plan' ? t('media.price.plan') : source.pays === 'credits' ? t('media.price.credits') : m.price ? t(PER[m.price.per], { cost: usd(typeof m.price.usd === 'number' ? m.price.usd : m.price.usd[quality]) }) : t('media.price.unknown')
    return {
      /** "about $0.03 a picture" */
      unit,
      /** What pressing send costs. */
      cost(source: MediaSourceView, m: MediaModel, job: { kind: MediaKind; text: string; quality: MediaQuality; count: number; seconds: number }) {
        if (source.pays === 'plan') return t('media.cost.plan')
        if (source.pays === 'credits') return t('media.cost.credits')
        const timed = job.kind === 'video' && m.seconds?.length ? videoSeconds({ info: m }, job.seconds) : undefined
        // Without a length of its own to go by, the price of a second says more than a guess.
        if (!m.price || (job.kind === 'video' && !timed) || (job.kind === 'speech' && !job.text.trim())) return unit(source, m, job.quality)
        const one = estimateCost({ provider: source.provider, model: m.id, info: m }, { kind: job.kind, quality: job.quality, text: job.text }, { seconds: timed })
        return one == null ? t('media.price.unknown') : t(m.price.from ? 'media.cost.from' : 'media.cost.about', { cost: usd(one * job.count) })
      },
      /** What an approval says it will cost. */
      ask: (x: { pays: 'plan' | 'credits' | 'each'; usd: number | null; from?: boolean }) => (x.pays === 'plan' ? t('media.cost.plan') : x.pays === 'credits' ? t('media.cost.credits') : x.usd == null ? t('media.price.unknown') : t(x.from ? 'media.cost.from' : 'media.cost.about', { cost: usd(x.usd) })),
      /** What it cost: "on your plan", "$0.03". */
      paid: (x: { cost: number | null; paid?: 'plan' | 'credits' }) => (x.paid === 'plan' ? t('media.paid.plan') : x.paid === 'credits' ? t('media.paid.credits') : x.cost == null ? '' : usd(x.cost)),
      clock: (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`,
      time: (ts: number) => fmt.date(ts, { hour: '2-digit', minute: '2-digit' }),
      /** "2h50m1s" → "2 hr 50 min". */
      wait(reset: string) {
        const [h, m] = ['h', 'm'].map((u) => Number(new RegExp(`(\\d+)${u}`).exec(reset)?.[1] ?? 0))
        const say = (n: number, u: 'hour' | 'minute') => fmt.num(n, { style: 'unit', unit: u, unitDisplay: 'short' })
        return [h && say(h, 'hour'), (m || !h) && say(Math.max(1, m), 'minute')].filter(Boolean).join(' ')
      },
      day(ts: number) {
        const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
        const days = Math.round((start(new Date()) - start(new Date(ts))) / 86_400_000)
        const said = days < 2 ? formatDay(lang, days === 1 ? -1 : 0) : fmt.date(ts, { day: 'numeric', month: 'long', ...(new Date(ts).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })
        return said.charAt(0).toLocaleUpperCase(lang) + said.slice(1)
      },
    }
  }, [t, lang, fmt])
}

// ---------- one sound at a time ----------

let playing: HTMLMediaElement | null = null
/** Starts this one and stops the one before it. */
export function playOnly(el: HTMLMediaElement): void {
  if (playing && playing !== el) playing.pause()
  playing = el
  void el.play().catch(() => {})
}

interface Wave {
  bars: number[]
  seconds: number
}
const waves = new Map<string, Promise<Wave>>()
const BARS = 74
/** How loud a sound is along its length, 0 to 1, and how long it is, read from the file itself. */
export function waveOf(file: string): Promise<Wave> {
  let got = waves.get(file)
  if (!got) {
    got = (async () => {
      const data = await api.media.read(file)
      if (!data) throw new Error('No sound')
      const audio = await new OfflineAudioContext(1, 1, 22_050).decodeAudioData(data.slice().buffer as ArrayBuffer)
      const samples = audio.getChannelData(0)
      const step = Math.max(1, Math.floor(samples.length / BARS))
      const bars = Array.from({ length: BARS }, (_, i) => {
        let sum = 0
        let n = 0
        for (let j = i * step; j < Math.min(samples.length, (i + 1) * step); j += 8, n++) sum += samples[j] * samples[j]
        return Math.sqrt(sum / Math.max(1, n))
      })
      const top = Math.max(...bars) || 1
      return { bars: bars.map((b) => b / top), seconds: audio.duration }
    })()
    got.catch(() => waves.delete(file))
    waves.set(file, got)
  }
  return got
}
