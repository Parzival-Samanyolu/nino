import { useState } from 'react'
import { CHATGPT_PROVIDER_ID, ManageUsageLink } from '../../ChatGpt'
import type { PluginInfo, ProviderUsage, Settings, UpdateStatus, UsageTotals } from '../../../../../shared/ipc'
import { api } from '../../../lib/api'
import { cost, modelLabel, tokens } from '../../../lib/format'
import { useFormat, useT } from '../../../lib/i18n'
import { NumberField, Row, Section, Select, TextField, Toggle } from '../../fields'
import { ModelPicker } from '../../ModelPicker'
import { PluginDialog, includesText } from '../../PluginDialog'
import type { PageProps } from '../common'
import { toolToggle } from './advanced'
import { rich } from '../../../lib/rich'
import { castOf } from '../../../lib/cast'

type T = ReturnType<typeof useT>['t']

// ---------------------------------------------------------------- Usage

/** Money spent. Requests whose model has no known price are said, not counted as nothing. */
function spent(t: T, lang: Parameters<typeof cost>[0], row: UsageTotals): string {
  return row.costPartial && row.cost === 0 ? t('settings.data.notKnown') : cost(lang, row.cost, row.costPartial)
}

/** What a plan's use would have cost on the API. */
function worth(t: T, lang: Parameters<typeof cost>[0], row: UsageTotals): string {
  return row.apiCost > 0 ? `≈ ${cost(lang, row.apiCost, row.apiPartial)}` : row.apiPartial ? t('settings.data.notKnown') : '—'
}

/** One plan's last days: its tokens, and their worth at API prices. */
function PlanUsage({ title, intro, usage, children }: { title: string; intro: string; usage: ProviderUsage; children?: React.ReactNode }) {
  const { t, lang } = useT()
  const row = usage.totals
  return (
    <Section title={title} description={intro}>
      <table className="usage-table">
        <thead>
          <tr>
            <th scope="col">{t('settings.data.requests')}</th>
            <th scope="col">{t('settings.data.promptTokens')}</th>
            <th scope="col">{t('settings.data.completion')}</th>
            <th scope="col">{t('settings.chatgpt.activeDays')}</th>
            <th scope="col">{t('settings.chatgpt.peakDay')}</th>
            <th scope="col">{t('settings.data.apiWorth')}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{row.requests}</td>
            <td>{tokens(lang, row.promptTokens)}</td>
            <td>{tokens(lang, row.completionTokens)}</td>
            <td>{usage.activeDays}</td>
            <td>{tokens(lang, usage.peakDayTokens)}</td>
            <td>{worth(t, lang, row)}</td>
          </tr>
        </tbody>
      </table>
      {children}
    </Section>
  )
}

export function UsagePage({ app, save, onState, onError }: PageProps) {
  const { t, lang } = useT()
  const fmt = useFormat()
  const [looked, setLooked] = useState<'looking' | 'done' | 'failed' | null>(null)
  const u = app.settings.usage
  const sum = app.usage
  const byModel = Object.entries(sum.byModel).sort((a, b) => b[1].cost - a[1].cost || b[1].requests - a[1].requests)
  const plan = app.chatgpt
  const planIds = [CHATGPT_PROVIDER_ID, ...app.plans.map((p) => p.id)]
  const onPlan = (k: string) => planIds.some((id) => k.startsWith(`${id}:`))
  const checkPrices = () => {
    setLooked('looking')
    api.usage.updatePrices().then(
      (r) => (onState(r.state), setLooked(r.reached ? 'done' : 'failed')),
      () => setLooked('failed'),
    )
  }
  return (
    <>
      {(plan.signedIn || plan.usage.totals.requests > 0) && (
        <PlanUsage title={t('settings.chatgpt.usageTitle')} intro={t('settings.chatgpt.usageIntro', { days: plan.usage.days })} usage={plan.usage}>
          <p className="small">
            {t('settings.chatgpt.manageHint')} <ManageUsageLink />
          </p>
        </PlanUsage>
      )}
      {app.plans
        .filter((p) => p.usage.totals.requests > 0)
        .map((p) => (
          <PlanUsage key={p.id} title={t('settings.plans.gemini')} intro={t('settings.plans.usageIntro', { days: p.usage.days, name: p.name })} usage={p.usage}>
            {p.usage.totals.promptTokens === 0 && <p className="small muted">{t('settings.plans.noTokens', { name: p.name })}</p>}
          </PlanUsage>
        ))}
      <Section description={t('settings.data.usageIntro')}>
        <table className="usage-table">
          <thead>
            <tr>
              <th scope="col">{t('settings.data.period')}</th>
              <th scope="col">{t('settings.data.requests')}</th>
              <th scope="col">{t('settings.data.promptTokens')}</th>
              <th scope="col">{t('settings.data.completion')}</th>
              <th scope="col">{t('settings.data.cached')}</th>
              <th scope="col">{t('settings.data.cost')}</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['session', t('settings.data.thisChat'), sum.session],
                ['today', t('settings.data.today'), sum.today],
                ['all', t('settings.data.allTime'), sum.allTime],
              ] as const
            ).map(([id, label, row]) => (
              <tr key={id}>
                <th scope="row">{label}</th>
                <td>{row.requests}</td>
                <td>{tokens(lang, row.promptTokens)}</td>
                <td>{tokens(lang, row.completionTokens)}</td>
                <td>{tokens(lang, row.cachedTokens)}</td>
                <td>{spent(t, lang, row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sum.allTime.unpriced > 0 && <p className="small muted">{t('settings.data.unpriced', { count: sum.allTime.unpriced })}</p>}
        {sum.allTime.apiCost > 0 && <p className="small muted">{t('settings.data.planWorth', { value: cost(lang, sum.allTime.apiCost, sum.allTime.apiPartial) })}</p>}
        {byModel.length > 0 && (
          <table className="usage-table">
            <thead>
              <tr>
                <th scope="col">{t('settings.data.byModel')}</th>
                <th scope="col">{t('settings.data.requests')}</th>
                <th scope="col">{t('settings.data.promptTokens')}</th>
                <th scope="col">{t('settings.data.completion')}</th>
                <th scope="col">{t('settings.data.cost')}</th>
              </tr>
            </thead>
            <tbody>
              {byModel.map(([k, row]) => (
                <tr key={k}>
                  <td>
                    <code>{k}</code>
                  </td>
                  <td>{row.requests}</td>
                  <td>{tokens(lang, row.promptTokens)}</td>
                  <td>{tokens(lang, row.completionTokens)}</td>
                  <td>
                    {!onPlan(k)
                      ? spent(t, lang, row)
                      : row.apiCost > 0
                        ? t('settings.chatgpt.planApiCost', { value: cost(lang, row.apiCost, row.apiPartial) })
                        : t('settings.chatgpt.planCost')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="inline">
          <button className="btn" onClick={() => api.usage.exportCsv().catch(onError)}>
            {t('settings.data.exportCsv')}
          </button>
          <button className="btn ghost danger" onClick={() => confirm(t('settings.data.clearUsageConfirm')) && api.usage.clear().then(onState, onError)}>
            {t('settings.data.clearHistory')}
          </button>
        </div>
      </Section>
      <Section title={t('settings.data.display')}>
        <Row label={t('settings.data.showCost')} search="Show cost" hint={t('settings.data.showCostHint')}>
          <Toggle label={t('settings.data.showCost')} value={u.showCost} onChange={(v) => save((s) => ((s.usage.showCost = v), s))} />
        </Row>
        <Row label={t('settings.data.showLastRequest')} search="Show the last request in the status bar" hint={t('settings.data.showLastRequestHint')}>
          <Toggle label={t('settings.data.showLastRequest')} value={u.showPerMessageUsage} onChange={(v) => save((s) => ((s.usage.showPerMessageUsage = v), s))} />
        </Row>
      </Section>
      <Section title={t('settings.data.prices')}>
        <Row label={t('settings.data.updatePrices')} search="Keep prices up to date" hint={t('settings.data.updatePricesHint')}>
          <Toggle label={t('settings.data.updatePrices')} value={u.updatePrices} onChange={(v) => save((s) => ((s.usage.updatePrices = v), s))} />
        </Row>
        <Row label={t('settings.data.pricesFrom', { date: fmt.date(Date.parse(`${app.pricesDate}T12:00`), { dateStyle: 'medium' }) })} search="Price list" hint={looked === 'failed' ? t('settings.data.pricesFailed') : looked === 'done' ? t('settings.data.pricesDone') : undefined}>
          <button className="btn" disabled={looked === 'looking'} onClick={checkPrices}>
            {t('settings.data.checkPrices')}
          </button>
        </Row>
      </Section>
      <Section title={t('settings.data.budgets')} description={t('settings.data.budgetsHint')}>
        <Row label={t('settings.data.chatBudget')} search="Per-chat budget">
          <NumberField label={t('settings.data.chatBudget')} nullable value={u.sessionBudgetUsd} min={0} step={0.5} placeholder={t('settings.data.noLimit')} suffix="USD" onChange={(v) => save((s) => ((s.usage.sessionBudgetUsd = v), s))} />
        </Row>
        <Row label={t('settings.data.dailyBudget')} search="Daily budget">
          <NumberField label={t('settings.data.dailyBudget')} nullable value={u.dailyBudgetUsd} min={0} step={1} placeholder={t('settings.data.noLimit')} suffix="USD" onChange={(v) => save((s) => ((s.usage.dailyBudgetUsd = v), s))} />
        </Row>
        <Row label={t('settings.data.budgetReached')} search="When a budget is reached">
          <Select
            label={t('settings.data.budgetReached')}
            value={u.budgetAction}
            options={[
              { value: 'warn', label: t('settings.data.budgetWarn') },
              { value: 'stop', label: t('settings.data.budgetStop') },
            ]}
            onChange={(v) => save((s) => ((s.usage.budgetAction = v), s))}
          />
        </Row>
      </Section>
    </>
  )
}

// ---------------------------------------------------------------- Sessions

const retention = (t: T) => [
  { value: '', label: t('settings.data.keepForever') },
  { value: '7', label: t('settings.data.afterDays', { count: 7 }) },
  { value: '30', label: t('settings.data.afterDays', { count: 30 }) },
  { value: '90', label: t('settings.data.afterDays', { count: 90 }) },
  { value: '180', label: t('settings.data.afterSixMonths') },
  { value: '365', label: t('settings.data.afterYear') },
]

export function SessionsPage({ app, save, onState, onError }: PageProps) {
  const { t } = useT()
  const days = app.settings.sessions.retentionDays
  const total = app.looseChats.length + app.projects.reduce((n, p) => n + p.sessions.length, 0)
  const base = retention(t)
  const options = days == null || base.some((r) => r.value === String(days)) ? base : [...base, { value: String(days), label: t('settings.data.afterDays', { count: days }) }]
  return (
    <>
      <Section>
        <Row label={t('settings.data.deleteOldChats')} search="Delete old chats" hint={t('settings.data.deleteOldChatsHint')}>
          <Select
            label={t('settings.data.deleteOldChats')}
            value={days == null ? '' : String(days)}
            options={options}
            onChange={(v) => {
              const n = v ? Number(v) : null
              // Shorter retention deletes chats right away, in every folder.
              if (n != null && (days == null || n < days) && !confirm(t('settings.data.retentionConfirm', { count: n }))) return
              save((s) => ((s.sessions.retentionDays = n), s))
            }}
          />
        </Row>
        <Row label={t('settings.data.searchPastChats')} search="Search past chats" hint={t('settings.data.searchPastChatsHint')}>
          {toolToggle(app, save, 'session_search', t('settings.data.searchPastChats'))}
        </Row>
      </Section>
      <Section title={t('settings.data.storedChats')} search="Stored chats">
        <Row label={t('settings.data.chats')} search="Chats" hint={t('settings.data.chatsHint', { count: total, path: app.paths.sessions })}>
          <div className="inline">
            <button className="btn" onClick={() => api.app.openPath(app.paths.sessions)}>
              {t('settings.parts.openFolder')}
            </button>
            <button className="btn ghost danger" onClick={() => confirm(t('settings.data.deleteAllChatsConfirm')) && api.sessions.removeAll().then(onState, onError)}>
              {t('settings.data.deleteAllChats')}
            </button>
          </div>
        </Row>
      </Section>
    </>
  )
}

// ---------------------------------------------------------------- Plugins

const shortSha = (sha: string) => sha.slice(0, 7)
const folderName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

export function PluginsPage({ app, onState, onError }: PageProps) {
  const { t, lang } = useT()
  const [open, setOpen] = useState<string | null>(null)
  const dialogPlugin = app.plugins.find((p) => p.id === open)
  const remove = (p: PluginInfo) => confirm(t('settings.data.removePluginConfirm', { name: p.name })) && api.plugins.remove(p.id).then(onState, onError)
  return (
    <>
      <Section>
        {app.plugins.map((p) => {
          const inst = p.installed
          const update = !!inst && inst.pin !== p.pin
          return (
            <div key={p.id} className="provider-card plugin-card">
              <div className="provider-head">
                {inst && <Toggle label={t('settings.data.turnOnPlugin', { name: p.name })} value={inst.enabled} onChange={(v) => api.plugins.setEnabled(p.id, v).then(onState, onError)} />}
                <b>{p.name}</b>
                <span className="badge reviewed">{t('settings.data.reviewed')}</span>
                {inst ? (
                  <span className={`badge ${inst.enabled ? 'ok' : ''}`} title={inst.dir}>
                    {inst.enabled ? t('common.on') : t('common.off')} · {inst.scope === 'user' ? t('settings.data.allProjects') : t('settings.data.projectScope', { name: folderName(inst.cwd ?? '') })}
                  </span>
                ) : (
                  p.detected && (
                    <span className="badge" title={p.detected}>
                      {t('settings.data.foundOnComputer')}
                    </span>
                  )
                )}
                <div className="spacer" />
                {p.busy && <span className="spinner" aria-label={t('settings.data.installing')} />}
                {!inst && (
                  <button className="btn" disabled={p.busy} onClick={() => setOpen(p.id)}>
                    {t('settings.data.install')}
                  </button>
                )}
                {update && (
                  <button className="btn" disabled={p.busy} onClick={() => setOpen(p.id)}>
                    {t('settings.data.updatePlugin')}
                  </button>
                )}
                {inst && (
                  <button className="link danger small" disabled={p.busy} onClick={() => remove(p)}>
                    {t('common.remove')}
                  </button>
                )}
              </div>
              <p className="muted small plugin-desc">
                {p.description} {t('settings.data.pluginAdds', { what: includesText(p.includes, t, lang) })}
              </p>
              {update && inst && (
                <p className="small plugin-desc">
                  {rich(t('settings.data.pluginUpdateAvailable'), { installed: <code>{shortSha(inst.pin)}</code>, reviewed: <code>{shortSha(p.pin)}</code> })}
                </p>
              )}
              {inst && !update && (
                <div className="inline small">
                  <span className="muted">{rich(t('settings.data.pluginCommit'), { sha: <code title={inst.pin}>{shortSha(inst.pin)}</code> })}</span>
                  <button className="link small" onClick={() => api.app.openPath(inst.dir)}>
                    {t('settings.parts.openFolder')}
                  </button>
                  <button className="link small" onClick={() => setOpen(p.id)}>
                    {t('settings.data.details')}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </Section>
      {dialogPlugin && <PluginDialog plugin={dialogPlugin} workspace={app.workspace} onClose={() => setOpen(null)} onState={onState} />}
    </>
  )
}

// ---------------------------------------------------------------- About

function updateText(t: T, u: UpdateStatus): string {
  switch (u.state) {
    case 'checking':
      return t('settings.parts.checking')
    case 'none':
      return t('settings.data.upToDate')
    case 'available':
      return t('settings.data.updateAvailable', { version: u.version ?? '' })
    case 'downloading':
      return t('settings.data.updateDownloading', { percent: u.percent ?? 0 })
    case 'ready':
      return t('settings.data.updateReady', { version: u.version ?? '' })
    case 'manual':
      return t('settings.data.updateManual', { version: u.version })
    case 'error':
      return u.message
    default:
      return ''
  }
}

export function VersionPage({ app, save, update }: PageProps) {
  const { t } = useT()
  return (
    <Section>
      <Row label={t('settings.data.version')} search="Version" hint={updateText(t, update) || `${castOf(app.settings.appearance.character).main.name} ${app.version}`}>
        <div className="inline">
          <span className="mono">{app.version}</span>
          {update.state === 'manual' && (
            <button className="btn" onClick={() => api.app.openExternal(update.url)}>
              {t('settings.data.downloadVersion', { version: update.version })}
            </button>
          )}
          {update.state === 'ready' && (
            <button className="btn primary" onClick={() => api.app.installUpdate()}>
              {t('settings.data.restartInstall')}
            </button>
          )}
          <button className="btn" onClick={() => api.app.checkForUpdates()}>
            {t('settings.data.checkNow')}
          </button>
        </div>
      </Row>
      <Row label={t('settings.data.autoUpdate')} search="Check for updates automatically" hint={t('settings.data.autoUpdateHint')}>
        <Toggle label={t('settings.data.autoUpdate')} value={app.settings.app.autoUpdate} onChange={(v) => save((s) => ((s.app.autoUpdate = v), s))} />
      </Row>
      <Row label={t('settings.data.sourceCode')} search="Source code" hint={t('settings.data.sourceCodeHint')}>
        <button className="link small" onClick={() => api.app.openExternal('https://github.com/Parzival-Samanyolu/nino')}>
          github.com/Parzival-Samanyolu/nino ↗
        </button>
      </Row>
    </Section>
  )
}
