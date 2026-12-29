import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AppState } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { api } from '../lib/api'
import { weekdayNames, type Automation } from '../lib/automations'
import { modelLabel } from '../lib/format'
import { useT } from '../lib/i18n'
import { NumberField, Row, Segmented, Select, TextField, Toggle } from './fields'
import { ModelPicker } from './ModelPicker'

type T = ReturnType<typeof useT>['t']

const newId = () => `sch-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

/** A new automation made by hand: a task every day at nine that tells its result in the main chat. */
export function blankAutomation(): Automation {
  return {
    id: newId(),
    name: '',
    kind: 'task',
    enabled: true,
    brief: false,
    cwd: '',
    prompt: '',
    when: { kind: 'daily', time: '09:00', weekday: 1, days: [], day: 1, hours: 24, at: 0 },
    until: null,
    ended: null,
    model: null,
    mode: 'ask',
    trigger: 'time',
    mailTrigger: { account: '', folder: 'INBOX', from: '', everyMinutes: 5 },
    mailAccounts: [],
    notes: [],
    send: { mode: 'review', maxPerRun: 10, maxPerDay: 50, discloseAi: false },
    after: { notify: 'desktop', chat: true, runNext: '' },
  }
}

/** Ready-made tasks. The prompt is written in the UI language; the model reads any. */
const TEMPLATES = ['followUps', 'replyNew', 'greetings', 'digest'] as const

function withTemplate(s: Automation, tpl: (typeof TEMPLATES)[number], t: T, account: string): Automation {
  const out: Automation = { ...s, kind: 'task', trigger: tpl === 'replyNew' ? 'mail' : 'time', name: t(`settings.auto.tpl.${tpl}.name` as MessageKey), prompt: t(`settings.auto.tpl.${tpl}.prompt` as MessageKey), when: { ...s.when, kind: 'daily', time: tpl === 'greetings' ? '08:00' : tpl === 'digest' ? '08:30' : '09:00' } }
  if (tpl === 'replyNew') out.mailTrigger = { ...s.mailTrigger, account: s.mailTrigger.account || account }
  return out
}

type Every = 'once' | 'day' | 'week' | 'month' | 'hours' | 'mail'
const EVERY: Record<Automation['when']['kind'], Every> = { once: 'once', daily: 'day', weekly: 'week', monthly: 'month', interval: 'hours' }
const KIND = { once: 'once', day: 'daily', week: 'weekly', month: 'monthly', hours: 'interval' } as const

const pad = (n: number) => String(n).padStart(2, '0')
const dayOf = (ms: number) => ((d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)(new Date(ms))
const inTwoWeeks = () => new Date(Date.now() + 14 * 86_400_000).setHours(23, 59, 0, 0)
const timeOf = (ms: number) => ((d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`)(new Date(ms))

/** One automation, by hand: what it does and when, and everything else behind "More". */
export function AutomationEditor({ app, value, fresh, onClose, onState, onError }: { app: AppState; value: Automation; fresh?: boolean; onClose: () => void; onState: (s: AppState) => void; onError: (e: unknown) => void }) {
  const { t, lang } = useT()
  const [s, setS] = useState(value)
  const [more, setMore] = useState(false)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => dialog.current?.querySelector<HTMLElement>('input, textarea')?.focus(), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !picking && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [picking, busy, onClose])

  const set = (patch: Partial<Automation>) => setS((x) => ({ ...x, ...patch }))
  const when = (patch: Partial<Automation['when']>) => setS((x) => ({ ...x, when: { ...x.when, ...patch } }))
  const accounts = app.settings.mail.accounts
  const sources = app.settings.notes.sources
  /** A folder of yours; the app's own stands for none. */
  const folder = s.cwd && !s.cwd.startsWith(app.paths.data) ? s.cwd : ''
  const others = app.settings.schedules.filter((x) => x.id !== s.id && !x.brief)
  const reminder = s.kind === 'reminder'
  const every: Every = s.trigger === 'mail' ? 'mail' : EVERY[s.when.kind]
  const days = s.when.days.length ? s.when.days : [s.when.weekday]
  const names = weekdayNames(lang, 'short')
  const toggleIn = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id])

  const pickEvery = (v: Every) => {
    if (v === 'mail') return set({ trigger: 'mail', mailTrigger: { ...s.mailTrigger, account: s.mailTrigger.account || (accounts[0]?.id ?? '') } })
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    tomorrow.setHours(9, 0, 0, 0)
    setS((x) => ({ ...x, trigger: 'time', when: { ...x.when, kind: KIND[v], ...(v === 'once' && x.when.at <= Date.now() && { at: tomorrow.getTime() }) } }))
  }
  const pickKind = (kind: Automation['kind']) => {
    set({ kind, ...(kind === 'watch' && { after: { ...s.after, chat: true }, until: s.until ?? inTwoWeeks() }) })
    if (kind === 'reminder' && s.trigger === 'mail') pickEvery('day')
    if (kind === 'watch' && every === 'once') pickEvery('hours')
  }
  const problem = !s.prompt.trim() ? t(reminder ? 'auto.edit.needsWords' : 'settings.data.writePrompt') : every === 'mail' && !s.mailTrigger.account ? t('settings.auto.chooseTriggerAccount') : every === 'once' && s.enabled && s.when.at <= Date.now() ? t('auto.edit.over') : s.until !== null && s.enabled && s.until <= Date.now() ? t('auto.edit.endOver') : null

  const save = () => {
    if (problem || busy) return
    setBusy(true)
    const name = s.name.trim() || s.prompt.trim().split('\n')[0].slice(0, 60)
    api.schedules
      .save({ ...s, name, ended: s.enabled ? null : s.ended })
      .then((st) => (onState(st), onClose()), onError)
      .finally(() => setBusy(false))
  }

  const whenField = (
    <div className="inline wrap">
      <Select
        label={t('auto.edit.when')}
        value={every}
        options={[
          ...(s.kind === 'watch' ? [] : [{ value: 'once' as const, label: t('auto.every.once') }]),
          { value: 'day', label: t('settings.data.everyDay') },
          { value: 'week', label: t('settings.data.everyWeek') },
          { value: 'month', label: t('auto.every.month') },
          { value: 'hours', label: t('settings.data.everyFewHours') },
          ...(reminder ? [] : [{ value: 'mail' as const, label: t('settings.auto.startsMail') }]),
        ]}
        onChange={pickEvery}
      />
      {every === 'once' && (
        <>
          <input type="date" aria-label={t('auto.edit.date')} value={dayOf(s.when.at)} min={dayOf(Date.now())} onChange={(e) => e.target.value && when({ at: new Date(`${e.target.value}T${timeOf(s.when.at)}`).getTime() })} />
          <input type="time" aria-label={t('settings.data.time')} value={timeOf(s.when.at)} onChange={(e) => e.target.value && when({ at: new Date(`${dayOf(s.when.at)}T${e.target.value}`).getTime() })} />
        </>
      )}
      {every === 'month' && <NumberField label={t('auto.edit.day')} value={s.when.day} min={1} max={31} suffix={t('auto.edit.dayOfMonth')} onChange={(v) => v && when({ day: Math.round(v) })} />}
      {(every === 'day' || every === 'week' || every === 'month') && <input type="time" aria-label={t('settings.data.time')} value={s.when.time} onChange={(e) => e.target.value && when({ time: e.target.value })} />}
      {every === 'hours' && <IntervalField hours={s.when.hours} onChange={(hours) => when({ hours })} />}
      {every === 'week' && (
        <div className="day-chips" role="group" aria-label={t('settings.data.weekday')}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(d)}
              className={days.includes(d) ? 'on' : ''}
              onClick={() => {
                const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort()
                if (next.length) when({ days: next, weekday: next[0] })
              }}
            >
              {names[d]}
            </button>
          ))}
        </div>
      )}
      {every === 'mail' && (
        <>
          <Select label={t('settings.auto.watchAccount')} value={s.mailTrigger.account} options={[{ value: '', label: t('settings.auto.pickAccount') }, ...accounts.map((a) => ({ value: a.id, label: a.address || a.name }))]} onChange={(account) => set({ mailTrigger: { ...s.mailTrigger, account } })} />
          <input aria-label={t('settings.auto.watchFrom')} value={s.mailTrigger.from} placeholder={t('auto.edit.fromAnyone')} onChange={(e) => set({ mailTrigger: { ...s.mailTrigger, from: e.target.value } })} />
        </>
      )}
    </div>
  )

  // Over the whole window, also when a card inside a chat opened it.
  return createPortal(
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <div className="dialog auto-editor" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="auto-editor-title" onMouseDown={(e) => e.stopPropagation()}>
        <span className="dialog-title" id="auto-editor-title">
          {t(fresh ? 'auto.edit.new' : 'auto.edit.title')}
        </span>
        <div className="auto-editor-body">
          <Segmented label={t('auto.edit.kind')} value={s.kind} options={(['task', 'reminder', 'watch'] as const).map((k) => ({ value: k, label: t(`auto.kind.${k}`) }))} onChange={pickKind} />
          {s.kind !== 'task' && <p className="muted small">{t(`auto.kind.${s.kind}Hint`)}</p>}
          {fresh && s.kind === 'task' && (
            <div className="quick-chips">
              {TEMPLATES.map((x) => (
                <button key={x} type="button" className="chip" onClick={() => setS((cur) => withTemplate(cur, x, t, accounts[0]?.id ?? ''))}>
                  {t(`settings.auto.tpl.${x}.name` as MessageKey)}
                </button>
              ))}
            </div>
          )}
          <label className="auto-field">
            <span>{t(reminder ? 'auto.edit.words' : s.kind === 'watch' ? 'auto.edit.look' : 'auto.edit.what')}</span>
            <textarea rows={reminder ? 2 : 5} value={s.prompt} placeholder={t(reminder ? 'auto.edit.wordsHint' : s.kind === 'watch' ? 'auto.edit.lookHint' : 'auto.edit.whatHint')} onChange={(e) => set({ prompt: e.target.value })} />
          </label>
          <div className="auto-field" role="group" aria-label={t('auto.edit.when')}>
            <span>{t('auto.edit.when')}</span>
            {whenField}
          </div>
          <label className="auto-field">
            <span>{t('settings.data.name')}</span>
            <input value={s.name} placeholder={t('auto.edit.nameHint')} onChange={(e) => set({ name: e.target.value })} />
          </label>

          <details className="advanced" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
            <summary>{t('auto.edit.more')}</summary>
            <Row label={t('auto.edit.ends')} search="">
              <div className="inline">
                <Toggle label={t('auto.edit.ends')} value={s.until !== null} onChange={(v) => set({ until: v ? inTwoWeeks() : null })} />
                {s.until !== null && <input type="date" aria-label={t('auto.edit.ends')} value={dayOf(s.until)} onChange={(e) => e.target.value && set({ until: new Date(`${e.target.value}T23:59`).getTime() })} />}
              </div>
            </Row>
            <Row label={t('settings.auto.tellMe')} hint={s.after.notify === 'whatsapp' && app.whatsapp.state !== 'connected' ? t('settings.auto.whatsappOff') : undefined} search="">
              <Select
                label={t('settings.auto.tellMe')}
                value={s.after.notify}
                options={[{ value: 'desktop' as const, label: t('settings.auto.notifyDesktop') }, ...(app.settings.botOptions.enabled || s.after.notify === 'whatsapp' ? [{ value: 'whatsapp' as const, label: 'WhatsApp' }] : []), ...(app.platform === 'darwin' && (app.settings.botOptions.enabled || s.after.notify === 'imessage') ? [{ value: 'imessage' as const, label: 'iMessage' }] : []), { value: 'none' as const, label: t('settings.auto.notifyNone') }]}
                onChange={(notify) => set({ after: { ...s.after, notify } })}
              />
            </Row>
            {!reminder && (
              <>
                {s.kind !== 'watch' && (
                  <Row label={t('auto.edit.toChat')} hint={t('auto.edit.toChatHint')} search="">
                    <Toggle label={t('auto.edit.toChat')} value={s.after.chat} onChange={(chat) => set({ after: { ...s.after, chat } })} />
                  </Row>
                )}
                <Row label={t('settings.data.folder')} hint={t('auto.edit.folderHint')} search="">
                  <div className="inline">
                    <span className={folder ? 'mono small schedule-path' : 'muted small'} title={folder}>
                      {folder || t('auto.edit.noFolder')}
                    </span>
                    <button className="btn" onClick={() => api.schedules.pickFolder().then((cwd) => cwd && set({ cwd }), onError)}>
                      {t('settings.parts.choose')}
                    </button>
                    {folder && (
                      <button className="link small" onClick={() => set({ cwd: '' })}>
                        {t('settings.parts.resetLink')}
                      </button>
                    )}
                  </div>
                </Row>
                <Row label={t('settings.data.model')} search="">
                  <div className="inline">
                    <button className="btn" onClick={() => setPicking(true)}>
                      {s.model ? `${modelLabel(s.model.modelId)} · ${s.model.providerId}` : t('settings.data.defaultModel')}
                    </button>
                    {s.model && (
                      <button className="link small" onClick={() => set({ model: null })}>
                        {t('settings.parts.resetLink')}
                      </button>
                    )}
                  </div>
                </Row>
                <Row label={t('settings.data.permissions')} hint={t('settings.data.permissionsHint')} search="">
                  <Select label={t('settings.data.permissions')} value={s.mode} options={(['ask', 'acceptEdits', 'auto'] as const).map((m) => ({ value: m as Automation['mode'], label: t(`chat.mode.${m}`) }))} onChange={(mode) => set({ mode })} />
                </Row>
                {every === 'mail' && (
                  <Row label={t('settings.auto.watch')} hint={t('settings.auto.watchHint')} search="">
                    <div className="inline">
                      <TextField label={t('settings.auto.watchFolder')} value={s.mailTrigger.folder} placeholder="INBOX" onChange={(v) => set({ mailTrigger: { ...s.mailTrigger, folder: v.trim() || 'INBOX' } })} />
                      <NumberField label={t('settings.auto.everyMinutes')} value={s.mailTrigger.everyMinutes} min={1} max={1440} suffix={t('settings.auto.minutesSuffix')} onChange={(v) => v && set({ mailTrigger: { ...s.mailTrigger, everyMinutes: v } })} />
                    </div>
                  </Row>
                )}
                {accounts.length > 0 && (
                  <>
                    <Row label={t('settings.auto.mailAccounts')} hint={t('settings.auto.allWhenNone')} wide search="">
                      <Choices items={accounts.map((a) => ({ id: a.id, label: a.address || a.name }))} chosen={s.mailAccounts} onToggle={(id) => set({ mailAccounts: toggleIn(s.mailAccounts, id) })} />
                    </Row>
                    <Row label={t('settings.auto.emails')} hint={s.send.mode === 'auto' ? t('settings.auto.sendAutoHint') : t('settings.auto.sendReviewHint')} search="">
                      <Select
                        label={t('settings.auto.emails')}
                        value={s.send.mode}
                        options={[
                          { value: 'review', label: t('settings.auto.sendReview') },
                          { value: 'auto', label: t('settings.auto.sendAuto') },
                        ]}
                        onChange={(mode) => (mode !== 'auto' || confirm(t('settings.auto.sendAutoConfirm', { name: s.name }))) && set({ send: { ...s.send, mode } })}
                      />
                    </Row>
                    {s.send.mode === 'auto' && (
                      <Row label={t('settings.auto.limits')} hint={t('settings.auto.limitsHint')} search="">
                        <div className="inline">
                          <NumberField label={t('settings.auto.maxPerRun')} value={s.send.maxPerRun} min={1} max={500} suffix={t('settings.auto.perRun')} onChange={(v) => v && set({ send: { ...s.send, maxPerRun: v } })} />
                          <NumberField label={t('settings.auto.maxPerDay')} value={s.send.maxPerDay} min={1} max={2000} suffix={t('settings.auto.perDay')} onChange={(v) => v && set({ send: { ...s.send, maxPerDay: v } })} />
                        </div>
                      </Row>
                    )}
                    <Row label={t('settings.auto.discloseAi')} hint={t('settings.auto.discloseAiHint', { text: app.settings.mail.aiDisclosure.trim() })} search="">
                      <Toggle label={t('settings.auto.discloseAi')} value={s.send.discloseAi} onChange={(discloseAi) => set({ send: { ...s.send, discloseAi } })} />
                    </Row>
                  </>
                )}
                {sources.length > 0 && (
                  <Row label={t('settings.auto.notes')} hint={t('settings.auto.allWhenNone')} wide search="">
                    <Choices items={sources.map((n) => ({ id: n.id, label: n.name }))} chosen={s.notes} onToggle={(id) => set({ notes: toggleIn(s.notes, id) })} />
                  </Row>
                )}
                {others.length > 0 && (
                  <Row label={t('settings.auto.thenRun')} search="">
                    <Select label={t('settings.auto.thenRun')} value={s.after.runNext} options={[{ value: '', label: t('settings.auto.thenNothing') }, ...others.map((o) => ({ value: o.id, label: t('settings.auto.thenRunName', { name: o.name }) }))]} onChange={(runNext) => set({ after: { ...s.after, runNext } })} />
                  </Row>
                )}
              </>
            )}
          </details>
        </div>
        <div className="dialog-actions">
          {problem && <span className="muted small">{problem}</span>}
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!!problem || busy} onClick={save}>
            {t(fresh ? 'auto.edit.add' : 'common.save')}
          </button>
        </div>
      </div>
      {picking && <div onMouseDown={(e) => e.stopPropagation()}><ModelPicker plans app={app} onClose={() => setPicking(false)} onState={onState} onError={onError} onPick={(model) => set({ model })} title={t('settings.data.pickModelTitle')} /></div>}
    </div>,
    document.body,
  )
}

function Choices({ items, chosen, onToggle }: { items: { id: string; label: string }[]; chosen: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="choice-chips">
      {items.map((x) => (
        <label key={x.id} className={`choice-chip ${chosen.includes(x.id) ? 'on' : ''}`}>
          <input type="checkbox" checked={chosen.includes(x.id)} onChange={() => onToggle(x.id)} />
          {x.label}
        </label>
      ))}
    </div>
  )
}

/** "Every N minutes/hours"; stored as hours. */
function IntervalField({ hours, onChange }: { hours: number; onChange: (hours: number) => void }) {
  const { t } = useT()
  const [unit, setUnit] = useState<'minutes' | 'hours'>(hours < 1 ? 'minutes' : 'hours')
  const shown = unit === 'minutes' ? Math.round(hours * 60) : Math.round(hours * 100) / 100
  return (
    <>
      <NumberField label={t('settings.data.interval')} value={shown} min={1} onChange={(v) => v && onChange(unit === 'minutes' ? v / 60 : v)} />
      <Select
        label={t('settings.data.unit')}
        value={unit}
        options={[
          { value: 'minutes', label: t('settings.data.minutes') },
          { value: 'hours', label: t('settings.data.hours') },
        ]}
        onChange={(u) => {
          setUnit(u)
          onChange(u === 'minutes' ? shown / 60 : shown)
        }}
      />
    </>
  )
}
