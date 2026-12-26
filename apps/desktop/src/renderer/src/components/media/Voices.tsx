import { useEffect, useMemo, useRef, useState } from 'react'
import { mediaUrl } from '../../../../shared/ipc'
import type { MediaItem, MediaOptions, MediaVoice } from '../../../../shared/ipc'
import type { MessageKey } from '../../../../shared/i18n/catalog'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { playOnly, usedFor, useMediaWords } from '../../lib/media'
import { fold } from '../../lib/text'
import { AppIcon } from '../icons'
import { ProviderLogo } from '../ProviderLogo'

/** How Google describes its voices. */
const TONE: Record<string, MessageKey> = Object.fromEntries(
  Object.entries({
    bright: 'Zephyr Autonoe', upbeat: 'Puck Laomedeia', informative: 'Charon Rasalgethi', firm: 'Kore Orus Alnilam', excitable: 'Fenrir', youthful: 'Leda', breezy: 'Aoede',
    easygoing: 'Callirrhoe Umbriel', breathy: 'Enceladus', clear: 'Iapetus Erinome', smooth: 'Algieba Despina', gravelly: 'Algenib', soft: 'Achernar', even: 'Schedar', mature: 'Gacrux',
    forward: 'Pulcherrima', friendly: 'Achird', casual: 'Zubenelgenubi', gentle: 'Vindemiatrix', lively: 'Sadachbia', knowledgeable: 'Sadaltager', warm: 'Sulafat',
  }).flatMap(([tone, names]) => names.split(' ').map((n) => [n, `media.tone.${tone}` as MessageKey])),
)

/** The voices of everything connected that speaks. */
export function Voices({ options, items, onPick }: { options: MediaOptions; items: MediaItem[]; onPick: (source: string, model: string, v: MediaVoice) => void }) {
  const { t } = useT()
  const words = useMediaWords()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<string | null>(null)
  const [voices, setVoices] = useState<Record<string, MediaVoice[]>>({})
  const [on, setOn] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const used = usedFor(options, 'speech')
  const speakers = useMemo(
    () => options.sources.flatMap((source) => {
      const model = used?.source.id === source.id ? used.model : source.models.find((m) => m.kinds.includes('speech'))
      return model && !source.signedOut ? [{ source, model }] : []
    }),
    [options, used?.source.id, used?.model.id],
  )
  const ask = speakers.map((s) => `${s.source.id}:${s.model.id}`).join()
  useEffect(() => {
    for (const { source } of speakers) void api.media.voices(source.id).then((v) => setVoices((all) => ({ ...all, [source.id]: v })), () => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask])
  const chosen = options.voice?.id ?? (used ? voices[used.source.id]?.[0]?.id : undefined)

  /** A voice's own sample, or the last thing it said here. */
  const heard = (v: MediaVoice) => items.find((i) => i.kind === 'speech' && i.voice?.toLowerCase() === v.name.toLowerCase())?.file
  const listen = async (key: string, v: MediaVoice) => {
    const el = audio.current!
    if (on === key) return el.pause()
    const file = v.sample ? await api.media.sample(v.id).catch(() => null) : heard(v)
    if (!file) return
    el.src = mediaUrl(file)
    playOnly(el)
    setOn(key)
  }
  const terms = fold(q).split(/\s+/).filter(Boolean)
  return (
    <aside className="md-voices" aria-label={t('media.voices')}>
      <audio ref={audio} onPause={() => setOn(null)} onEnded={() => setOn(null)} />
      <h2>{t('media.voices')}</h2>
      <div className="side-search">
        <AppIcon name="search" />
        <input value={q} aria-label={t('media.voices.search')} placeholder={t('media.voices.search')} onChange={(e) => setQ(e.target.value)} />
      </div>
      {speakers.length > 1 && (
        <div className="md-from">
          {[null, ...speakers.map((s) => s.source)].map((s) => (
            <button key={s?.id ?? 'all'} className={`fchip ${only === (s?.id ?? null) ? 'on' : ''}`} aria-pressed={only === (s?.id ?? null)} onClick={() => setOnly(s?.id ?? null)}>
              {s?.name ?? t('media.all')}
            </button>
          ))}
        </div>
      )}
      <div className="md-voice-list">
        {speakers
          .filter((s) => !only || s.source.id === only)
          .map(({ source, model }) => {
            const list = (voices[source.id] ?? []).filter((v) => terms.every((x) => fold(`${v.name} ${v.about ?? ''} ${TONE[v.name] ? t(TONE[v.name]) : ''}`).includes(x)))
            if (!list.length) return null
            return (
              <section key={source.id}>
                <h3>
                  <ProviderLogo id={source.provider} name={source.name} size={15} />
                  {source.name}
                  <span>{words.unit(source, model)}</span>
                </h3>
                <ul>
                  {list.map((v) => {
                    const key = `${source.id}:${v.id}`
                    const mine = used?.source.id === source.id && chosen === v.id
                    const about = v.about ?? (TONE[v.name] ? t(TONE[v.name]) : '')
                    return (
                      <li key={v.id} className={`md-voice ${mine ? 'sel' : ''}`}>
                        {v.sample || heard(v) ? (
                          <button className={`md-play s ${on === key ? 'on' : ''}`} aria-label={`${t(on === key ? 'media.pause' : 'media.listen')}: ${v.name}`} onClick={() => void listen(key, v)}>
                            <AppIcon name={on === key ? 'pause' : 'play'} size={16} />
                          </button>
                        ) : (
                          <span className="md-play s flat" aria-hidden>
                            <AppIcon name="speech" size={16} />
                          </span>
                        )}
                        <button className="md-voice-pick" aria-pressed={mine} onClick={() => onPick(source.id, model.id, v)}>
                          <b className="ellipsis">{v.name}</b>
                          {about && <small className="ellipsis">{about}</small>}
                        </button>
                        {on === key ? (
                          <span className="md-eq" aria-hidden>
                            <i />
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : (
                          mine && <AppIcon name="check" size={18} />
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
      </div>
    </aside>
  )
}
