import { useEffect, useMemo, useRef, useState } from 'react'
import type { MediaKind, MediaModel, MediaOptions, MediaSourceView } from '../../../../shared/ipc'
import { useT } from '../../lib/i18n'
import { AREA_KINDS, MEDIA_AREAS, areaOf, usedFor, useMediaWords, type MediaArea } from '../../lib/media'
import { fold } from '../../lib/text'
import { AppIcon } from '../icons'
import { ModelLogo, ProviderLogo } from '../ProviderLogo'
import { PLACES, type Place } from './Connect'

type Row = { source: MediaSourceView } | { source: MediaSourceView; model: MediaModel; kind: MediaKind; name: string } | { place: (typeof PLACES)[number] }

/** Every model that makes media here, what it makes and what it costs. */
export function MediaPicker({ options, area, onPick, onConnect, onClose }: { options: MediaOptions; area: MediaArea; onPick: (kind: MediaKind, source: string, model: string) => void; onConnect: (p: Place) => void; onClose: () => void }) {
  const { t } = useT()
  const words = useMediaWords()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<MediaArea | null>(area)
  const [sel, setSel] = useState(0)
  const [shut, setShut] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => void input.current?.focus(), [])

  const rows = useMemo(() => {
    const terms = fold(q).split(/\s+/).filter(Boolean)
    const has = (...text: string[]) => terms.every((x) => fold(text.join(' ')).includes(x))
    const out: Row[] = []
    for (const source of options.sources) {
      const shown = source.models.flatMap((model) =>
        // An account that makes several things has a row for each.
        (source.provider === 'elevenlabs' ? model.kinds : model.kinds.filter((k) => k !== 'edit').slice(0, 1))
          .filter((k) => !only || areaOf(k) === only)
          .map((kind) => ({ source, model, kind, name: source.provider === 'elevenlabs' ? t(`media.makes.${kind}`) : model.name }))
          .filter((r) => has(r.name, model.id, source.name)),
      )
      if (!shown.length) continue
      out.push({ source })
      if (terms.length || !shut.includes(source.id)) out.push(...shown)
    }
    for (const place of PLACES) if (!options.sources.some((s) => s.id === place.id) && (!only || place.makes.includes(only)) && has(t(place.name))) out.push({ place })
    return out
  }, [options, only, q, shut, t])
  const picks = rows.filter((r) => 'model' in r || 'place' in r)
  const current = (r: { source: MediaSourceView; model: MediaModel; kind: MediaKind }) => {
    const u = usedFor(options, r.kind)
    return u?.source.id === r.source.id && u.model.id === r.model.id
  }
  const choose = (r: Row | undefined) => {
    if (!r) return
    if ('place' in r) onConnect(r.place.id)
    else if ('model' in r) onPick(r.kind, r.source.id, r.model.id)
    onClose()
  }
  useEffect(() => void document.getElementById(`mm-${sel}`)?.scrollIntoView({ block: 'nearest' }), [sel])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') (e.stopPropagation(), onClose())
    else if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, picks.length - 1)))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)))
    else if (e.key === 'Enter' && e.target === input.current) choose(picks[sel])
    else if (e.key === 'Tab') {
      const f = [...(dialog.current?.querySelectorAll<HTMLElement>('input, button') ?? [])]
      const i = f.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && i <= 0) (e.preventDefault(), f.at(-1)?.focus())
      else if (!e.shiftKey && i === f.length - 1) (e.preventDefault(), f[0]?.focus())
    }
  }
  let at = -1
  return (
    <div className="overlay md-pick" onMouseDown={onClose}>
      <div className="picker" ref={dialog} role="dialog" aria-modal="true" aria-label={t('media.model')} onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <div className="picker-head">
          <input ref={input} value={q} role="combobox" aria-expanded="true" aria-controls="mm-list" aria-activedescendant={picks.length ? `mm-${sel}` : undefined} aria-label={t('chat.picker.search')} placeholder={t('chat.picker.searchPlaceholder')} onChange={(e) => (setQ(e.target.value), setSel(0))} />
        </div>
        <div className="picker-filters">
          {[null, ...MEDIA_AREAS].map((a) => (
            <button key={a ?? 'all'} className={`fchip ${only === a ? 'on' : ''}`} aria-pressed={only === a} onClick={() => (setOnly(a), setSel(0))}>
              {only === a && <AppIcon name="check" size={13} />}
              {t(a ? `media.area.${a}` : 'media.all')}
            </button>
          ))}
        </div>
        <div className="picker-cols muted small" aria-hidden>
          <span>{t('chat.picker.colModel')}</span>
          <span>{t('media.makes')}</span>
          <span>{t('media.price')}</span>
        </div>
        <div className="picker-list" id="mm-list" role="listbox" aria-label={t('chat.picker.models')}>
          {rows.map((r) => {
            if ('place' in r) {
              const i = ++at
              return (
                <div key={r.place.id} id={`mm-${i}`} role="option" aria-selected={i === sel} className={`picker-row plan ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => choose(r)}>
                  <span className="picker-logo">
                    <ProviderLogo id={r.place.id} size={20} />
                  </span>
                  <span className="picker-name">{t(r.place.name)}</span>
                  <span className="muted md-makes ellipsis">{r.place.makes.map((m) => t(`media.area.${m}`)).join(', ')}</span>
                  <span className="picker-plan-act">{t(r.place.act)}</span>
                </div>
              )
            }
            if (!('model' in r)) {
              const open = !shut.includes(r.source.id)
              return (
                <div key={r.source.id} className="picker-group" role="presentation">
                  <button className="picker-fold" aria-expanded={open} onClick={() => setShut(open ? [...shut, r.source.id] : shut.filter((x) => x !== r.source.id))}>
                    <span className="fold-caret turns" aria-hidden>
                      <AppIcon name="right" size={14} />
                    </span>
                    <ProviderLogo id={r.source.provider} name={r.source.name} size={16} />
                    <span>{r.source.provider === 'antigravity' ? t('media.place.gemini') : r.source.name}</span>
                  </button>
                  <span className="muted small md-src">{t(r.source.signedOut ? 'media.signedOut' : (`media.pays.${r.source.pays}` as const))}</span>
                </div>
              )
            }
            const i = ++at
            const now = current(r)
            return (
              <div key={`${r.source.id}:${r.model.id}:${r.kind}`} id={`mm-${i}`} role="option" aria-selected={i === sel} className={`picker-row ${i === sel ? 'sel' : ''} ${now ? 'cur' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => choose(r)}>
                <span className="picker-logo">
                  <ModelLogo modelId={r.model.id} providerId={r.source.provider} size={20} />
                </span>
                <span className="picker-name" title={r.model.id} data-current={now ? t('chat.picker.currentMark') : undefined}>
                  {r.name}
                </span>
                <span className="muted">{t(`media.makes.${r.kind}`)}</span>
                <span className="muted">{words.unit(r.source, r.model, options.defaults.quality)}</span>
              </div>
            )
          })}
          {!picks.length && <p className="muted pad">{t('media.noModel')}</p>}
        </div>
      </div>
    </div>
  )
}
