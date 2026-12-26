import { useState } from 'react'
import { MAIL_PRESETS, mailPreset } from '@harness/core/mail-presets'
import type { Settings } from '../../../../../shared/ipc'
import { api } from '../../../lib/api'
import { openAutomations } from '../../../lib/automations'
import { modelLabel } from '../../../lib/format'
import { useT } from '../../../lib/i18n'
import { ListField, NumberField, Row, Section, TextField, Toggle } from '../../fields'
import { SecretInput, type PageProps } from '../common'

type MailAccount = Settings['mail']['accounts'][number]
type NotesSource = Settings['notes']['sources'][number]

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

// ---------------------------------------------------------------- Automations

/** The morning brief, and the way to the page where the rest are. */
export function AutomationsPage({ app, onState, onError, close }: PageProps) {
  const { t } = useT()
  const list = app.settings.schedules
  const brief = list.find((s) => s.brief)
  const [briefTime, setBriefTime] = useState('08:00')
  const briefModel = brief?.model ?? app.settings.models.default
  const on = list.filter((s) => !s.brief && s.enabled && !s.ended).length
  return (
    <Section>
      <Row label={t('settings.auto.brief')} hint={t('settings.auto.briefHint', { time: brief?.when.time ?? '08:00', model: modelLabel(briefModel.modelId) })}>
        <span className="inline">
          <input type="time" value={brief?.when.time ?? briefTime} aria-label={t('home.brief.time')} onChange={(e) => (setBriefTime(e.target.value || '08:00'), brief && void api.schedules.setBrief(brief.enabled, e.target.value || '08:00').then(onState, onError))} />
          <Toggle label={t('settings.auto.brief')} value={!!brief?.enabled} onChange={(v) => void api.schedules.setBrief(v, brief?.when.time ?? briefTime).then(onState, onError)} />
        </span>
      </Row>
      <Row label={t('settings.auto.all')} hint={t('settings.auto.allHint')}>
        <span className="inline">
          <span className="muted">{t('settings.auto.countOn', { count: on })}</span>
          <button className="btn" onClick={() => (close(), openAutomations())}>
            {t('common.open')}
          </button>
        </span>
      </Row>
      <Row label={t('auto.pauseAll')} hint={t('settings.auto.pauseHint')}>
        <Toggle label={t('auto.pauseAll')} value={app.settings.schedulesPaused} onChange={(v) => void api.schedules.pause(v).then(onState, onError)} />
      </Row>
    </Section>
  )
}

// ---------------------------------------------------------------- Mail accounts

export function MailAccountsPage({ app, save, onState, onError }: PageProps) {
  const { t } = useT()
  const accounts = app.settings.mail.accounts
  const [testing, setTesting] = useState<string | null>(null)
  const [ok, setOk] = useState<Record<string, boolean>>({})
  const update = (i: number, fn: (a: MailAccount) => void) => save((s) => (fn(s.mail.accounts[i]), s))
  const add = (provider: MailAccount['provider']) => {
    const p = mailPreset(provider)
    save((s) => {
      s.mail.accounts.push({ id: newId('mail'), name: p.id === 'custom' ? t('settings.mail.ownDomain') : p.label, enabled: true, provider, address: '', fromName: '', username: '', imap: { ...p.imap }, smtp: { ...p.smtp }, signature: '' })
      return s
    })
  }
  const test = (id: string) => {
    setTesting(id)
    api.mail
      .test(id)
      .then((s) => {
        onState(s)
        setOk((o) => ({ ...o, [id]: true }))
      }, onError)
      .finally(() => setTesting(null))
  }
  return (
    <Section description={t('settings.mail.intro')}>
      {accounts.length === 0 && (
        <div className="empty-box">
          <b>{t('settings.mail.none')}</b>
          <span className="muted small">{t('settings.mail.noneHint')}</span>
        </div>
      )}
      {accounts.map((a, i) => {
        const preset = mailPreset(a.provider)
        const hasPw = !!app.automations.passwords[a.id]
        return (
          <div key={a.id} className="provider-card">
            <div className="provider-head">
              <Toggle label={t('settings.mail.enable', { name: a.name })} value={a.enabled} onChange={(v) => update(i, (x) => (x.enabled = v))} />
              <b>{a.address || a.name}</b>
              <span className="badge">{preset.label}</span>
              {ok[a.id] && <span className="badge ok">{t('settings.mail.connected')}</span>}
              <div className="spacer" />
              <button className="btn ghost" disabled={!hasPw || !a.address.trim() || testing === a.id} onClick={() => test(a.id)}>
                {testing === a.id ? t('settings.mail.testing') : t('settings.mail.test')}
              </button>
              <button
                className="link danger small"
                onClick={() =>
                  confirm(t('settings.mail.removeConfirm', { name: a.address || a.name })) &&
                  api.mail.setPassword(a.id, null).then(() => save((s) => ((s.mail.accounts = s.mail.accounts.filter((x) => x.id !== a.id)), s)), onError)
                }
              >
                {t('common.remove')}
              </button>
            </div>
            <Row label={t('settings.mail.address')} labelFor={`mail-addr-${a.id}`} search="">
              <TextField id={`mail-addr-${a.id}`} label={t('settings.mail.address')} value={a.address} placeholder="you@example.com" onChange={(v) => update(i, (x) => (x.address = v.trim()))} />
            </Row>
            <Row label={t('settings.mail.fromName')} hint={t('settings.mail.fromNameHint')} labelFor={`mail-name-${a.id}`} search="">
              <TextField id={`mail-name-${a.id}`} label={t('settings.mail.fromName')} value={a.fromName} onChange={(v) => update(i, (x) => (x.fromName = v))} />
            </Row>
            <Row
              label={t('settings.mail.password')}
              hint={
                <>
                  {preset.appPassword ? t(`settings.mail.appPassword.${a.provider as 'gmail' | 'outlook'}`) : t('settings.mail.passwordHint')}
                  {preset.appPassword && (
                    <>
                      {' '}
                      <button className="link small" onClick={() => api.app.openExternal(preset.appPassword!.url)}>
                        {t('settings.mail.makeAppPassword')}
                      </button>
                    </>
                  )}
                </>
              }
              labelFor={`mail-pw-${a.id}`}
              search=""
            >
              <SecretInput id={`mail-pw-${a.id}`} label={t('settings.mail.password')} saved={hasPw} placeholder={t('settings.mail.pastePassword')} onSave={(v) => api.mail.setPassword(a.id, v).then(onState, onError)} />
            </Row>
            <Row label={t('settings.mail.signature')} hint={t('settings.mail.signatureHint')} wide search="">
              <TextField label={t('settings.mail.signature')} multiline rows={3} value={a.signature} onChange={(v) => update(i, (x) => (x.signature = v))} />
            </Row>
            <details className="advanced" open={a.provider === 'custom' && !a.imap.host}>
              <summary>{t('settings.mail.servers')}</summary>
              <Row label={t('settings.mail.username')} hint={t('settings.mail.usernameHint')} search="">
                <TextField label={t('settings.mail.username')} value={a.username} placeholder={a.address} onChange={(v) => update(i, (x) => (x.username = v.trim()))} />
              </Row>
              {(['imap', 'smtp'] as const).map((kind) => (
                <Row key={kind} label={kind === 'imap' ? t('settings.mail.imap') : t('settings.mail.smtp')} hint={kind === 'imap' ? t('settings.mail.imapHint') : t('settings.mail.smtpHint')} search="">
                  <div className="inline">
                    <TextField label={t('settings.mail.host')} mono value={a[kind].host} placeholder={kind === 'imap' ? 'imap.example.com' : 'smtp.example.com'} onChange={(v) => update(i, (x) => (x[kind].host = v.trim()))} />
                    <NumberField label={t('settings.mail.port')} value={a[kind].port} min={1} max={65535} onChange={(v) => v && update(i, (x) => (x[kind].port = v))} />
                    <label className="inline small">
                      <input type="checkbox" checked={a[kind].secure} onChange={(e) => update(i, (x) => (x[kind].secure = e.target.checked))} />
                      {t('settings.mail.tls')}
                    </label>
                  </div>
                </Row>
              ))}
            </details>
          </div>
        )
      })}
      <div className="inline">
        {MAIL_PRESETS.map((p) => (
          <button key={p.id} className="btn" onClick={() => add(p.id)}>
            {p.id === 'custom' ? t('settings.mail.addOwn') : t('settings.mail.addNamed', { name: p.label })}
          </button>
        ))}
      </div>
      <Row label={t('settings.mail.aiDisclosure')} hint={t('settings.mail.aiDisclosureHint')} wide search="">
        <TextField label={t('settings.mail.aiDisclosure')} value={app.settings.mail.aiDisclosure} onChange={(v) => save((s) => ((s.mail.aiDisclosure = v), s))} />
      </Row>
      <Row label={t('settings.mail.blocklist')} hint={t('settings.mail.blocklistHint')} wide search="">
        <ListField label={t('settings.mail.blocklist')} value={app.settings.mail.blocklist} placeholder="@competitor.com" onChange={(v) => save((s) => ((s.mail.blocklist = v), s))} />
      </Row>
    </Section>
  )
}

// ---------------------------------------------------------------- Notes

export function NotesSourcesPage({ app, save, onState, onError }: PageProps) {
  const { t } = useT()
  const sources = app.settings.notes.sources
  const [result, setResult] = useState<Record<string, string>>({})
  const [testing, setTesting] = useState<string | null>(null)
  const update = (i: number, fn: (n: NotesSource) => void) => save((s) => (fn(s.notes.sources[i]), s))
  const kinds: NotesSource['kind'][] = app.platform === 'darwin' ? ['obsidian', 'apple', 'notion'] : ['obsidian', 'notion']
  const label = (k: NotesSource['kind']) => (k === 'obsidian' ? 'Obsidian' : k === 'apple' ? 'Apple Notes' : 'Notion')
  const add = (kind: NotesSource['kind']) =>
    save((s) => {
      s.notes.sources.push({ id: newId('notes'), name: label(kind), enabled: true, kind, path: '', folder: '' })
      return s
    })
  const pickVault = (i: number) => api.notes.pickVault().then((dir) => dir && update(i, (n) => (n.path = dir)), onError)
  const test = (id: string) => {
    setTesting(id)
    api.notes
      .test(id)
      .then((count) => setResult((r) => ({ ...r, [id]: t('settings.notes.found', { count }) })), onError)
      .finally(() => setTesting(null))
  }
  return (
    <Section description={t('settings.notes.intro')}>
      {sources.length === 0 && (
        <div className="empty-box">
          <b>{t('settings.notes.none')}</b>
          <span className="muted small">{t('settings.notes.noneHint')}</span>
        </div>
      )}
      {sources.map((n, i) => {
        const ready = n.kind === 'obsidian' ? !!n.path : n.kind === 'notion' ? !!app.automations.tokens[n.id] : true
        return (
          <div key={n.id} className="provider-card">
            <div className="provider-head">
              <Toggle label={t('settings.notes.enable', { name: n.name })} value={n.enabled} onChange={(v) => update(i, (x) => (x.enabled = v))} />
              <b>{n.name}</b>
              <span className="badge">{label(n.kind)}</span>
              {result[n.id] && <span className="badge ok">{result[n.id]}</span>}
              <div className="spacer" />
              <button className="btn ghost" disabled={!ready || !n.enabled || testing === n.id} onClick={() => test(n.id)}>
                {testing === n.id ? t('settings.mail.testing') : t('settings.mail.test')}
              </button>
              <button
                className="link danger small"
                onClick={() => confirm(t('settings.notes.removeConfirm', { name: n.name })) && api.notes.setToken(n.id, null).then(() => save((s) => ((s.notes.sources = s.notes.sources.filter((x) => x.id !== n.id)), s)), onError)}
              >
                {t('common.remove')}
              </button>
            </div>
            <Row label={t('settings.data.name')} search="">
              <TextField label={t('settings.data.name')} value={n.name} onChange={(v) => update(i, (x) => (x.name = v))} />
            </Row>
            {n.kind === 'obsidian' && (
              <Row label={t('settings.notes.vault')} hint={t('settings.notes.vaultHint')} search="">
                <div className="inline">
                  <span className="mono small schedule-path" title={n.path}>
                    {n.path || t('common.none')}
                  </span>
                  <button className="btn" onClick={() => pickVault(i)}>
                    {t('settings.parts.choose')}
                  </button>
                </div>
              </Row>
            )}
            {n.kind === 'apple' && (
              <Row label={t('settings.notes.appleFolder')} hint={t('settings.notes.appleHint')} search="">
                <TextField label={t('settings.notes.appleFolder')} value={n.folder} placeholder={t('settings.notes.allFolders')} onChange={(v) => update(i, (x) => (x.folder = v))} />
              </Row>
            )}
            {n.kind === 'notion' && (
              <Row
                label={t('settings.notes.notionToken')}
                hint={
                  <>
                    {t('settings.notes.notionHint')}{' '}
                    <button className="link small" onClick={() => api.app.openExternal('https://www.notion.so/profile/integrations')}>
                      {t('settings.notes.notionMake')}
                    </button>
                  </>
                }
                search=""
              >
                <SecretInput id={`notion-${n.id}`} label={t('settings.notes.notionToken')} saved={!!app.automations.tokens[n.id]} placeholder="ntn_…" onSave={(v) => api.notes.setToken(n.id, v).then(onState, onError)} />
              </Row>
            )}
          </div>
        )
      })}
      <div className="inline">
        {kinds.map((k) => (
          <button key={k} className="btn" onClick={() => add(k)}>
            {t('settings.mail.addNamed', { name: label(k) })}
          </button>
        ))}
      </div>
    </Section>
  )
}
