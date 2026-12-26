import { useEffect, useRef, useState } from 'react'
import { EFFORT_LEVELS, batchMode, fastMode, refKey, type ReasoningEffort } from '@harness/core/catalog'
import { activeBot } from '@harness/core/bots'
import type { AcpView, AppState, ModelRef, Settings } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { AppIcon } from './icons'
import { Menu } from './Menu'

const EFFORT_LABELS: Record<ReasoningEffort, MessageKey> = {
  none: 'chat.thinking.effort.none',
  low: 'chat.thinking.effort.low',
  medium: 'chat.thinking.effort.medium',
  high: 'chat.thinking.effort.high',
  xhigh: 'chat.thinking.effort.xhigh',
  max: 'chat.thinking.effort.max',
}

/** Five bars, filled up to the level. */
function EffortBars({ level }: { level: ReasoningEffort | null }) {
  const n = level ? EFFORT_LEVELS.indexOf(level) : -1
  return (
    <span className={`effort ${level ? '' : 'auto'}`} aria-hidden>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={i <= n ? 'on' : ''} />
      ))}
    </span>
  )
}

interface Props {
  app: AppState
  model: ModelRef
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

/** A plan's model: the thinking levels its program offers, if it offers any. */
export function PlanThinking({ view, onState, onError }: { view: AcpView; onState: Props['onState']; onError: Props['onError'] }) {
  const { t } = useT()
  const o = view.options.find((x) => x.category === 'thought_level')
  if (!o) return null
  const i = o.choices.findIndex((c) => c.value === o.value)
  const now = o.choices[i]?.name ?? o.value
  // Its levels stand between none and all five bars, in the order it gives them.
  const bars = (at: number) => <EffortBars level={EFFORT_LEVELS[Math.max(1, Math.round(((at + 1) / o.choices.length) * (EFFORT_LEVELS.length - 1)))]} />
  return (
    <Menu
      side="up"
      named
      label={t('chat.thinking.level')}
      title={t('chat.thinking.chip', { level: now })}
      className="chip"
      items={o.choices.map((c) => ({ id: c.value, kind: 'radio', checked: c.value === o.value, label: c.name, hint: c.description, onSelect: () => void api.external.setOption(o.id, c.value).then(onState, onError) }))}
    >
      {bars(i)}
      <span className="thinking-label">{t('chat.thinking.chip', { level: now })}</span>
      <AppIcon name="down" size={14} />
    </Menu>
  )
}

/** Thinking level and fast mode for the model on screen, saved as that model's override. */
export function ThinkingPicker({ app, model, onState, onError }: Props) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const key = refKey(model)
  const o = app.settings.models.overrides[key] ?? {}
  // A bot's thinking level replaces the default for its chats; the model's own setting still wins.
  const bot = activeBot(app.settings, app.session?.meta.botId)
  const fallback = bot?.thinking ?? app.settings.models.reasoningEffort ?? null
  const effort = o.reasoningEffort ?? fallback
  const provider = app.settings.providers.find((p) => p.id === model.providerId)
  const none = { supported: false, hint: '' }
  const fast = provider ? fastMode(provider, model.modelId) : none
  const batch = provider ? batchMode(provider) : none
  const planBatch = batch.supported && app.mode === 'plan' && app.settings.agent.batchInPlanMode
  // What the next request uses: Plan mode's batch setting wins over the model's own speed.
  const speed = planBatch ? 'batch' : o.speed === 'fast' && fast.supported ? 'fast' : o.speed === 'batch' && batch.supported ? 'batch' : 'standard'
  const speeds = [
    { id: 'standard' as const, label: t('chat.thinking.standard'), hint: t('chat.thinking.standardHint'), show: true },
    { id: 'fast' as const, label: t('chat.thinking.fast'), hint: fast.hint, show: fast.supported },
    { id: 'batch' as const, label: t('chat.thinking.batch'), hint: batch.hint, show: batch.supported },
  ].filter((x) => x.show)

  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    pop.current?.querySelector<HTMLElement>('[aria-checked="true"], button')?.focus()
    const onDown = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) close(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const saveBatchInPlan = (on: boolean) => {
    const s = structuredClone(app.settings)
    s.agent.batchInPlanMode = on
    api.settings.set(s).then(onState, onError)
  }

  const save = (fn: (o: NonNullable<Settings['models']['overrides'][string]>) => void) => {
    const s = structuredClone(app.settings)
    const next = { ...(s.models.overrides[key] ?? {}) }
    fn(next)
    // Drop unset fields, and the whole override once nothing is left.
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k]
    if (Object.keys(next).length) s.models.overrides[key] = next
    else delete s.models.overrides[key]
    api.settings.set(s).then(onState, onError)
  }

  const onKey = (e: React.KeyboardEvent) => {
    const items = [...(pop.current?.querySelectorAll<HTMLElement>('button') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close())
    else if (e.key === 'ArrowDown') (e.preventDefault(), items[(i + 1) % items.length]?.focus())
    else if (e.key === 'ArrowUp') (e.preventDefault(), items[(i - 1 + items.length) % items.length]?.focus())
    else if (e.key === 'Tab') close(false)
  }

  const levels: (ReasoningEffort | null)[] = [null, ...EFFORT_LEVELS]
  const label = effort ? t(EFFORT_LABELS[effort]) : t('chat.thinking.default')

  return (
    <div className="thinking-picker">
      <button
        ref={trigger}
        className={`chip ${speed !== 'standard' ? 'fast' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${t('chat.thinking.chip', { level: label })}\n${t('chat.thinking.chipTitle')}`}
        onClick={() => setOpen((v) => !v)}
      >
        <EffortBars level={effort} />
        <span className="thinking-label">{t('chat.thinking.chip', { level: label })}</span>
        {speed !== 'standard' && <span className="fast-tag">· {t(speed === 'fast' ? 'chat.thinking.fast' : 'chat.thinking.batch')}</span>}
        <AppIcon name="down" size={14} />
      </button>
      {open && (
        <div className="thinking-pop" ref={pop} role="dialog" aria-label={t('chat.thinking.dialog')} onKeyDown={onKey}>
          <div className="menu-label">{t('chat.thinking.heading')}</div>
          <div role="radiogroup" aria-label={t('chat.thinking.level')}>
            {levels.map((l) => {
              const on = (o.reasoningEffort ?? null) === l
              return (
                <button
                  key={l ?? 'default'}
                  role="radio"
                  aria-checked={on}
                  className={on ? 'on' : ''}
                  onClick={() => save((x) => (x.reasoningEffort = l ?? undefined))}
                >
                  <span className="check" aria-hidden>{on ? '✓' : ''}</span>
                  <EffortBars level={l} />
                  {l ? t(EFFORT_LABELS[l]) : t('chat.thinking.default')}
                  {!l && (
                    <span className="muted small">
                      {fallback
                        ? bot?.thinking
                          ? t('chat.thinking.botLevel', { level: t(EFFORT_LABELS[fallback]), bot: bot.name })
                          : t(EFFORT_LABELS[fallback])
                        : t('chat.thinking.providerDefault')}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {speeds.length > 1 && (
            <>
              <div className="menu-label">{t('chat.thinking.speed')}</div>
              <div role="radiogroup" aria-label={t('chat.thinking.speed')}>
                {speeds.map((x) => {
                  const on = (o.speed ?? 'standard') === x.id
                  return (
                    <button key={x.id} role="radio" aria-checked={on} className={`speed-row ${on ? 'on' : ''}`} onClick={() => save((y) => (y.speed = x.id === 'standard' ? undefined : x.id))}>
                      <span className="check" aria-hidden>{on ? '✓' : ''}</span>
                      <span className="speed-text">
                        {x.label}
                        <span className="muted small">{x.hint}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
          {batch.supported && (
            <button role="switch" aria-checked={app.settings.agent.batchInPlanMode} className="speed-row" onClick={() => saveBatchInPlan(!app.settings.agent.batchInPlanMode)}>
              <span className={`toggle ${app.settings.agent.batchInPlanMode ? 'on' : ''}`} aria-hidden>
                <span />
              </span>
              <span className="speed-text">
                {t('chat.thinking.batchPlanning')}
                <span className="muted small">{t('chat.thinking.batchPlanningHint')}</span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
