import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, ModelInfo, ModelPricing, ModelRef, PlanInfo, Settings } from '../../../shared/ipc'
import { displayName, matchesQuery, passesFilters, sortModels } from '@harness/core/catalog'
import { api } from '../lib/api'
import { perMillion, tokens } from '../lib/format'
import { CHATGPT_PROVIDER_ID } from './ChatGpt'
import { AppIcon } from './icons'
import { ModelLogo, ProviderLogo } from './ProviderLogo'
import { useT } from '../lib/i18n'
import { errorText } from '../lib/errors'

interface Props {
  app: AppState
  onClose: () => void
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  /** When set, the picker returns a choice instead of switching the session model. */
  onPick?: (ref: ModelRef) => void
  title?: string
  /** With `onPick`: a plan's models may be chosen too. Some jobs (naming chats, group chats, helpers) need a model asked directly. */
  plans?: boolean
  /** Opens Settings at the plans, for one that isn't connected yet. */
  onPlans?: () => void
}

type Sort = Settings['models']['picker']['sort']
type Section = 'current' | 'fav' | 'recent' | 'all'
type Row = { header: string; providerId?: string; shown?: number; total?: number; collapsed?: boolean } | { model: ModelInfo; section: Section } | { plan: PlanInfo }

const key = (r: ModelRef) => `${r.providerId}:${r.modelId}`
const refOf = (m: ModelInfo): ModelRef => ({ providerId: m.providerId, modelId: m.id })

const SORTS = [
  { value: 'newest', label: 'chat.picker.sortNewest' },
  { value: 'name', label: 'chat.picker.sortName' },
  { value: 'context', label: 'chat.picker.sortContext' },
  { value: 'price', label: 'chat.picker.sortPrice' },
] as const satisfies readonly { value: Sort; label: string }[]

/** What a model costs, and the words for when that needs explaining. */
function price(m: ModelInfo, plan: boolean, t: ReturnType<typeof useT>['t']): { text: string; hint?: string } {
  const free = t('chat.picker.free')
  const both = (p: ModelPricing) => `${perMillion(p.prompt, free)} / ${perMillion(p.completion, free)}`
  if (m.free) return { text: free }
  // Plan models bill nothing per token; their API price is shown for comparison.
  if (plan) return m.apiPricing ? { text: `≈ ${both(m.apiPricing)}`, hint: t('chat.picker.apiPriceHint') } : { text: t('chat.picker.onPlan'), hint: t('chat.picker.planUnknownHint') }
  if (!m.pricing) return { text: t('chat.picker.priceUnknown'), hint: t('chat.picker.priceUnknownHint') }
  return { text: both(m.pricing), ...(m.freeTier && { hint: t('chat.picker.freeTierHint') }) }
}

export function ModelPicker({ app, onClose, onState, onError, onPick, title, plans, onPlans }: Props) {
  const { t, lang } = useT()
  const [q, setQ] = useState('')
  const [models, setModels] = useState<Record<string, ModelInfo[]>>({})
  const [loading, setLoading] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const { picker } = app.settings.models
  // Only connected providers (a key, or keyless and on) appear; the rest live in Settings › Models › API keys.
  const providers = app.settings.providers.filter((p) => app.ready[p.id])
  const planned = onPick && !plans ? [] : app.plans
  /** Paid by a plan: a program's, or the ChatGPT sign-in. */
  const onPlan = (id: string) => isPlan(id) || id === CHATGPT_PROVIDER_ID
  const isPlan = (id: string) => app.plans.some((p) => p.id === id)
  const usable = (r: ModelRef) => app.ready[r.providerId] && (!isPlan(r.providerId) || planned.length > 0)
  const favorites = app.settings.models.favorites.filter(usable)
  const recent = app.settings.models.recent.filter(usable)
  const current = onPick ? undefined : app.session?.meta.model
  /** A plan's models come from its own program. */
  const planModels = (p: PlanInfo): ModelInfo[] => p.models.map((m) => ({ id: m.id, name: m.name, providerId: p.id, free: false, supportsTools: true, ...(m.apiPricing && { apiPricing: m.apiPricing }) }))
  const favSet = new Set(favorites.map(key))

  const savePicker = (patch: Partial<typeof picker>) =>
    api.settings.set({ ...app.settings, models: { ...app.settings.models, picker: { ...picker, ...patch } } }).then(onState, onError)

  const load = (id: string, refresh = false) => {
    setLoading((l) => ({ ...l, [id]: true }))
    api.models
      .list(id, refresh)
      .then((m) => {
        setModels((all) => ({ ...all, [id]: m }))
        setErrors((e) => ({ ...e, [id]: '' }))
      })
      .catch((e) => setErrors((all) => ({ ...all, [id]: errorText(e) })))
      .finally(() => setLoading((l) => ({ ...l, [id]: false })))
  }

  useEffect(() => {
    input.current?.focus()
    for (const p of providers) load(p.id)
  }, [])

  const find = (r: ModelRef): ModelInfo =>
    app.plans.filter((p) => p.id === r.providerId).flatMap(planModels).find((m) => m.id === r.modelId) ??
    models[r.providerId]?.find((m) => m.id === r.modelId) ?? { id: r.modelId, name: r.modelId, providerId: r.providerId, free: false, supportsTools: true }

  const rows = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
    const match = (m: ModelInfo) => matchesQuery(m, q)
    const passes = (m: ModelInfo, priced: boolean) => passesFilters(m, picker, priced)
    const out: Row[] = []
    const pinned = new Set<string>()
    const pin = (header: string, section: Section, ms: ModelInfo[]) => {
      const fresh = ms.filter((m) => !pinned.has(key(refOf(m))) && match(m))
      if (!fresh.length) return
      out.push({ header })
      for (const m of fresh) {
        pinned.add(key(refOf(m)))
        out.push({ model: m, section })
      }
    }
    // Current, favorites and recents are always shown, whatever the filters say.
    if (current) pin(t('chat.picker.current'), 'current', [find(current)])
    pin(t('chat.picker.favorites'), 'fav', favorites.map(find))
    if (!terms.length) pin(t('chat.picker.recent'), 'recent', recent.slice(0, 5).map(find))
    // Plans first: their models once connected, else the way to connect one.
    for (const p of planned) {
      const words = `gemini plan ${p.name} ${p.maker}`.toLowerCase()
      if (!app.ready[p.id]) {
        if (onPlans && terms.every((x) => words.includes(x))) out.push({ header: t('settings.plans.gemini') }, { plan: p })
        continue
      }
      const all = planModels(p)
      const shown = all.filter((m) => !pinned.has(key(refOf(m))) && (match(m) || terms.every((x) => words.includes(x))))
      if (!shown.length && terms.length) continue
      const collapsed = !terms.length && picker.collapsed.includes(p.id)
      out.push({ header: t('settings.plans.gemini'), providerId: p.id, shown: shown.length, total: all.length, collapsed })
      if (!collapsed) shown.forEach((m) => out.push({ model: m, section: 'all' }))
    }
    for (const p of providers) {
      const all = models[p.id] ?? []
      const priced = all.some((m) => m.pricing)
      const shown = sortModels(all.filter((m) => passes(m, priced) && match(m) && !pinned.has(key(refOf(m)))), picker.sort)
      // Hide empty groups unless they have something to say (loading, error, missing key).
      // One whose models are all paid stays, with how many "free only" hides, so its key doesn't seem to do nothing.
      const hidden = picker.freeOnly && !all.some((m) => pinned.has(key(refOf(m))))
      if (!shown.length && (terms.length || (app.ready[p.id] && !loading[p.id] && !errors[p.id] && all.length && !hidden))) continue
      // Folded groups open up while searching, so matches are never hidden.
      const collapsed = !terms.length && picker.collapsed.includes(p.id)
      out.push({ header: p.name, providerId: p.id, shown: shown.length, total: all.length, collapsed })
      if (!collapsed) shown.forEach((m) => out.push({ model: m, section: 'all' }))
    }
    return out
  }, [q, models, favorites, recent, picker, current?.providerId, current?.modelId, loading, errors, app.plans, app.ready, t])

  const selectable = rows.filter((r): r is Exclude<Row, { header: string }> => !('header' in r))
  const noMatches = q.trim() !== '' && selectable.length === 0
  const optionId = (i: number) => `model-opt-${i}`

  const choose = (r: Exclude<Row, { header: string }>) => {
    if ('plan' in r) {
      onPlans?.()
      return onClose()
    }
    const m = r.model
    const ref = refOf(m)
    if (onPick) onPick(ref)
    else api.agent.setModel(ref).then(onState, onError)
    onClose()
  }
  const toggleFav = (m: ModelInfo) => {
    const ref = refOf(m)
    const all = app.settings.models.favorites
    const next = favSet.has(key(ref)) ? all.filter((f) => key(f) !== key(ref)) : [...all, ref]
    api.settings.set({ ...app.settings, models: { ...app.settings.models, favorites: next } }).then(onState, onError)
  }

  useEffect(() => {
    document.getElementById(optionId(sel))?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    } else if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, selectable.length - 1)))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)))
    else if (e.key === 'Enter' && e.target === input.current && selectable[sel]) choose(selectable[sel])
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && selectable[sel]) {
      e.preventDefault()
      const r = selectable[sel]
      if ('model' in r) toggleFav(r.model)
    }
    else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const f = [...(dialog.current?.querySelectorAll<HTMLElement>('input, select, button:not([disabled])') ?? [])]
      const i = f.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && i <= 0) (e.preventDefault(), f.at(-1)?.focus())
      else if (!e.shiftKey && i === f.length - 1) (e.preventDefault(), f[0]?.focus())
    }
  }

  let idx = -1
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className={`picker ${q ? 'searching' : ''}`}
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? t('chat.picker.title')}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKey}
      >
        <div className="picker-head">
          <input
            ref={input}
            value={q}
            role="combobox"
            aria-expanded="true"
            aria-controls="model-list"
            aria-activedescendant={selectable.length ? optionId(sel) : undefined}
            aria-label={t('chat.picker.search')}
            placeholder={title ?? t('chat.picker.searchPlaceholder')}
            onChange={(e) => (setQ(e.target.value), setSel(0))}
          />
        </div>
        <div className="picker-filters">
          <button className={`fchip ${picker.freeOnly ? 'on' : ''}`} aria-pressed={picker.freeOnly} onClick={() => savePicker({ freeOnly: !picker.freeOnly })}>
            {picker.freeOnly && <AppIcon name="check" size={13} />}
            {t('chat.picker.freeOnly')}
          </button>
          <button
            className={`fchip ${picker.toolsOnly ? 'on' : ''}`}
            aria-pressed={picker.toolsOnly}
            onClick={() => savePicker({ toolsOnly: !picker.toolsOnly })}
            title={t('chat.picker.toolsTitle')}
          >
            {picker.toolsOnly && <AppIcon name="check" size={13} />}
            {t('chat.picker.tools')}
          </button>
          <div className="spacer" />
          <label className="muted small" htmlFor="model-sort">
            {t('chat.picker.sort')}
          </label>
          <select id="model-sort" value={picker.sort} onChange={(e) => savePicker({ sort: e.target.value as Sort })}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {t(s.label)}
              </option>
            ))}
          </select>
        </div>
        <div className="picker-cols muted small" aria-hidden>
          <span>{t('chat.picker.colModel')}</span>
          <span>{t('chat.picker.colContext')}</span>
          <span>{t('chat.picker.colPrice')}</span>
        </div>
        <div className="picker-list" ref={list} id="model-list" role="listbox" aria-label={t('chat.picker.models')}>
          {rows.map((r, i) => {
            if ('header' in r) {
              const id = r.providerId
              return (
                <div key={`h${i}`} className="picker-group" role="presentation">
                  {id ? (
                    <button
                      className="picker-fold"
                      aria-expanded={!r.collapsed}
                      title={t(r.collapsed ? 'chat.picker.showGroup' : 'chat.picker.hideGroup', { provider: r.header })}
                      onClick={() => savePicker({ collapsed: r.collapsed ? picker.collapsed.filter((x) => x !== id) : [...picker.collapsed, id] })}
                    >
                      <span className="fold-caret turns" aria-hidden>
                        <AppIcon name="right" size={14} />
                      </span>
                      <ProviderLogo id={id} name={r.header} size={16} />
                      <span>{r.header}</span>
                    </button>
                  ) : (
                    <span>{r.header}</span>
                  )}
                  {id && (
                    <>
                      {r.total ? <span className="muted small">{r.shown === r.total ? r.total : t('chat.picker.shownOf', { shown: r.shown ?? 0, total: r.total })}</span> : null}
                      {onPlan(id) && <span className="muted small">{t('chat.picker.planNote')}</span>}
                      {loading[id] && <span className="muted small">{t('chat.picker.loading')}</span>}
                      {errors[id] && <span className="warn small">{errors[id]}</span>}
                      <button className="link small" hidden={isPlan(id)} onClick={() => load(id, true)}>
                        {t('chat.picker.refresh')}
                      </button>
                    </>
                  )}
                </div>
              )
            }
            idx++
            const my = idx
            if ('plan' in r) {
              const p = r.plan
              return (
                <div key={`p:${p.id}`} id={optionId(my)} role="option" aria-selected={my === sel} className={`picker-row plan ${my === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(my)} onClick={() => choose(r)}>
                  <span />
                  <span className="picker-logo">
                    <ProviderLogo id={p.id} name={p.name} size={20} />
                  </span>
                  <span className="picker-name">{t('chat.picker.connectPlan')}</span>
                  <span className="muted picker-plan-act">{t(p.found ? 'settings.plans.connect' : 'chat.picker.setUp')}</span>
                </div>
              )
            }
            const m = r.model
            const isFav = favSet.has(key(refOf(m)))
            const cost = price(m, onPlan(m.providerId), t)
            const isCur = current && current.providerId === m.providerId && current.modelId === m.id
            return (
              <div
                key={`${r.section}:${m.providerId}:${m.id}`}
                id={optionId(my)}
                role="option"
                aria-selected={my === sel}
                className={`picker-row ${my === sel ? 'sel' : ''} ${isCur ? 'cur' : ''}`}
                onMouseEnter={() => setSel(my)}
                onClick={() => choose(r)}
              >
                <button
                  className={`star ${isFav ? 'on' : ''}`}
                  aria-pressed={isFav}
                  aria-label={t(isFav ? 'chat.picker.removeFav' : 'chat.picker.addFav', { name: displayName(m) })}
                  tabIndex={-1}
                  onClick={(e) => (e.stopPropagation(), toggleFav(m))}
                >
                  ★
                </button>
                <span className="picker-logo">
                  <ModelLogo modelId={m.id} providerId={m.providerId} size={20} />
                </span>
                <span className="picker-name" title={m.id} data-current={isCur ? t('chat.picker.currentMark') : undefined}>
                  {displayName(m)}
                  {displayName(m) !== m.id && !isPlan(m.providerId) && <span className="muted picker-id"> {m.id}</span>}
                  {r.section !== 'all' && (
                    <span className="badge">
                      <ProviderLogo id={m.providerId} size={11} />
                      {isPlan(m.providerId) ? t('settings.plans.gemini') : m.providerId}
                    </span>
                  )}
                </span>
                <span className="muted">{m.contextLength ? tokens(lang, m.contextLength) : '—'}</span>
                <span className={m.free ? 'okc' : 'muted'} title={cost.hint}>
                  {cost.text}
                </span>
              </div>
            )
          })}
          {providers.length === 0 && !planned.some((p) => app.ready[p.id]) && (
            <div className="picker-empty">
              <p>{t('chat.picker.noProvider')}</p>
            </div>
          )}
          {noMatches && providers.length > 0 && (
            <div className="picker-empty">
              <p>{t('chat.picker.noMatches', { query: q.trim() })}</p>
              <div className="inline">
                <button className="btn" onClick={() => (setQ(''), input.current?.focus())}>
                  {t('chat.picker.clearSearch')}
                </button>
                {(picker.freeOnly || picker.toolsOnly) && (
                  <button className="btn" onClick={() => savePicker({ freeOnly: false, toolsOnly: false })}>
                    {t('chat.picker.showAll')}
                  </button>
                )}
              </div>
            </div>
          )}
          {!noMatches && picker.freeOnly && !q && (
            <div className="picker-hint muted small">
              {t('chat.picker.showingFree')}{' '}
              <button className="link small" onClick={() => savePicker({ freeOnly: false })}>
                {t('chat.picker.showPaid')}
              </button>
            </div>
          )}
        </div>
        <div className="picker-foot muted small">
          <span>
            <kbd>↑↓</kbd> {t('chat.picker.keyMove')} · <kbd>↵</kbd> {t('chat.picker.keySelect')} · <kbd>{app.platform === 'darwin' ? '⌘D' : 'Ctrl+D'}</kbd> {t('chat.picker.keyFavorite')} · <kbd>Esc</kbd>{' '}
            {t('chat.picker.keyClose')}
          </span>
          {picker.freeOnly && <span>{t('chat.picker.rateLimited')}</span>}
        </div>
      </div>
    </div>
  )
}
