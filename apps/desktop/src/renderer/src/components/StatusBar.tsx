import { useEffect, useState } from 'react'
import { SYNAPSE_PROVIDER_ID, type SynapseAccount } from '@harness/core/synapse'
import type { AppState, UpdateStatus } from '../../../shared/ipc'
import { CHATGPT_PROVIDER_ID, UsingPlanNote } from './ChatGpt'
import type { LiveState } from '../App'
import { api } from '../lib/api'
import { cost, tokens } from '../lib/format'
import { cpuText, useResources } from '../lib/resources'
import { useFormat, useT } from '../lib/i18n'
import { rich } from '../lib/rich'
import { useCount } from '../lib/motion'
import { Count } from './Count'

interface Props {
  app: AppState
  live: LiveState
  onUsage: () => void
  /** Opens Settings › System, at the app's memory and CPU use. */
  onResources: () => void
  /** Opens Settings › Models, where the Synapse plan row lives. */
  onPlan: () => void
  /** Opens the files panel at the chat's changes. */
  onChanges: () => void
}

/** One quiet line under the message box: the branch and changed files, then plan, cost and context. */
export function StatusBar({ app, live, onUsage, onResources, onPlan, onChanges }: Props) {
  const { t: tr, lang } = useT()
  const fmt = useFormat()
  const bytes = (n: number | null | undefined) => (n == null ? '—' : fmt.bytes(n))
  const percent = (n: number) => fmt.num(n / 100, { style: 'percent' })
  const res = useResources(app.settings.app.showResources, 3000)
  const s = app.usage.session
  const t = app.usage.today
  const showCost = app.settings.usage.showCost
  const ctx = live.context
  const pct = ctx ? Math.min(100, Math.round((ctx.tokens / ctx.length) * 100)) : null
  const promptShown = useCount(live.lastUsage?.prompt ?? 0)
  const completionShown = useCount(live.lastUsage?.completion ?? 0)
  const budget = app.settings.usage.sessionBudgetUsd
  /** Money spent; requests whose price isn't known aren't shown as free. */
  const spent = (u: typeof s) => (u.costPartial && u.cost === 0 ? tr('chat.statusbar.costUnknown') : cost(lang, u.cost, u.costPartial))
  const model = app.session?.meta.model
  const changed = new Set(app.session?.checkpoints.flatMap((c) => Object.keys(c.files))).size
  // Tokens and requests are one hover (or a click) away.
  const usage = [
    `${tr('chat.statusbar.tokensTitle')}: ${tokens(lang, s.promptTokens)}↑ ${tokens(lang, s.completionTokens)}↓${s.cachedTokens > 0 ? ` ${tr('chat.statusbar.cached', { tokens: tokens(lang, s.cachedTokens) })}` : ''}`,
    `${tr('chat.statusbar.requestsTitle')}: ${s.requests} / ${t.requests}`,
    ...(showCost ? [`${tr('chat.statusbar.costTitle')}: ${spent(s)} / ${spent(t)}`] : []),
    ...(showCost && s.apiCost > 0 ? [tr('chat.statusbar.planWorth', { value: cost(lang, s.apiCost, s.apiPartial) })] : []),
  ].join('\n')

  return (
    <footer className="statusbar">
      {app.git && (
        <span className="sb-item sb-branch" title={tr('shell.bar.branch')}>
          <span className="sr-only">{tr('shell.bar.branch')} </span>
          <span className="ellipsis">{app.git}</span>
        </span>
      )}
      {changed > 0 && (
        <button className="sb-item" onClick={onChanges}>
          <Count value={changed}>{(n) => tr('shell.bar.changed', { count: n })}</Count>
        </button>
      )}
      <div className="spacer" />
      {model?.providerId === CHATGPT_PROVIDER_ID && (
        <span className="sb-item">
          <UsingPlanNote />
        </span>
      )}
      {model?.providerId === SYNAPSE_PROVIDER_ID && <SynapseMeter refresh={t.requests} onClick={onPlan} />}
      {live.lastUsage && app.settings.usage.showPerMessageUsage && (
        <span className="sb-item sb-last" title={tr('chat.statusbar.lastTitle')}>
          {tr('chat.statusbar.last', {
            usage: `${tokens(lang, promptShown)}↑ ${tokens(lang, completionShown)}↓${showCost && live.lastUsage.cost != null ? ` ${cost(lang, live.lastUsage.cost)}` : ''}`,
          })}
        </span>
      )}
      {res && (
        <button
          className="sb-item sb-res"
          onClick={onResources}
          title={
            res.children.measured && res.children.memory
              ? tr('chat.statusbar.resourcesChildren', { app: bytes(res.app.memory), children: bytes(res.children.memory), total: bytes(res.system.total), cpu: cpuText(lang, res.app.cpu + res.children.cpu) })
              : tr('chat.statusbar.resources', { app: bytes(res.app.memory), total: bytes(res.system.total), cpu: cpuText(lang, res.app.cpu + res.children.cpu) })
          }
        >
          {tr('chat.statusbar.ram')} {bytes(res.app.memory + res.children.memory)} · {tr('chat.statusbar.cpu')} {cpuText(lang, res.app.cpu + res.children.cpu)}
        </button>
      )}
      {s.requests > 0 && (
        <button className={`sb-item ${showCost && budget != null && s.cost >= budget ? 'warn' : ''}`} onClick={onUsage} title={usage}>
          {showCost ? `${spent(s)}${budget != null ? ` / ${cost(lang, budget)}` : ''}` : <Count value={s.requests}>{(n) => tr('chat.statusbar.requests', { count: n })}</Count>}
        </button>
      )}
      {pct != null && (
        <span className={`sb-item ${pct > 80 ? 'warn' : ''}`} title={tr('chat.statusbar.contextTitle', { used: tokens(lang, ctx!.tokens), total: tokens(lang, ctx!.length) })}>
          <Count value={pct} from={0}>
            {(n) => tr('shell.bar.context', { percent: percent(n) })}
          </Count>
        </span>
      )}
    </footer>
  )
}

/** A new version, at the foot of the sidebar: getting it, or how far the download is. */
export function UpdateButton({ update }: { update: UpdateStatus }) {
  const { t } = useT()
  const fmt = useFormat()
  if (update.state === 'ready')
    return (
      <button className="btn primary side-update" onClick={() => api.app.installUpdate()}>
        {t('chat.statusbar.restart', { version: update.version ?? '' })}
      </button>
    )
  if (update.state === 'manual')
    return (
      <button className="btn side-update" onClick={() => api.app.openExternal(update.url)}>
        {t('chat.statusbar.download', { version: update.version })}
      </button>
    )
  if (update.state === 'downloading') return <span className="muted small side-update">{t('chat.statusbar.downloading', { percent: fmt.num((update.percent ?? 0) / 100, { style: 'percent' }) })}</span>
  return null
}

/** The Synapse plan's weekly allowance, re-read after each turn (today's request count changes). */
function SynapseMeter({ refresh, onClick }: { refresh: number; onClick: () => void }) {
  const { t, lang } = useT()
  const fmt = useFormat()
  const [acct, setAcct] = useState<SynapseAccount | null>(null)
  useEffect(() => {
    let live = true
    api.providers.synapseAccount().then((a) => live && setAcct(a), () => {})
    return () => {
      live = false
    }
  }, [refresh])
  if (!acct || !(acct.limits.usdPerWeek > 0)) return null
  const share = Math.min(1, acct.usdThisWeek / acct.limits.usdPerWeek)
  const vars = { plan: acct.planLabel, used: cost(lang, acct.usdThisWeek), total: cost(lang, acct.limits.usdPerWeek) }
  return (
    <button
      className={`sb-item sb-plan ${share > 0.9 ? 'warn' : ''}`}
      onClick={onClick}
      title={t('chat.statusbar.synapseTitle', { ...vars, time: fmt.date(acct.resetsAt, { weekday: 'long', hour: '2-digit', minute: '2-digit' }) })}
    >
      <span className="meter">
        <span className={`meter-fill ${share > 0.9 ? 'hot' : ''}`} style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      {rich(t('chat.statusbar.synapse', { ...vars, used: '{u}' }), { u: <b>{vars.used}</b> })}
    </button>
  )
}
