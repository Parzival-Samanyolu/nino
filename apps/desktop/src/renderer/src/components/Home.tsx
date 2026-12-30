import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, ChatMessage } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { api } from '../lib/api'
import { useCast } from '../lib/cast'
import { useT } from '../lib/i18n'
import { Markdown } from '../lib/Markdown'
import { DraftCard } from './AutomationsPanel'
import { AppIcon } from './icons'
import { boardOf } from './TasksPage'

// The main chat: one chat that is always there, tied to no project. What it shows besides messages:
// a hello, the morning brief's offer, what waits or runs elsewhere, and reports of finished work.

interface Acts {
  app: AppState
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

export const isHome = (app: AppState): boolean => app.session?.meta.id === app.main.id

const briefOf = (app: AppState) => app.settings.schedules.find((s) => s.brief)

/** Before the first message: a hello and a few things to start with. */
export function HomeHello({ app, onError, onSettings }: Omit<Acts, 'onState'> & { onSettings: (tab: string) => void }) {
  const { t } = useT()
  const name = app.settings.profile.name.trim()
  const hour = new Date().getHours()
  const hello: MessageKey = hour >= 5 && hour < 12 ? 'home.morning' : hour >= 12 && hour < 18 ? 'home.afternoon' : 'home.evening'
  const mail = app.settings.mail.accounts.some((a) => a.enabled && app.automations.passwords[a.id])
  const asks = [t('home.ask.plate'), mail ? t('home.ask.mail') : t('home.ask.web'), t('home.ask.work')]
  return (
    <div className="empty home-hello">
      <h2>{t(hello, { name: name ? `, ${name}` : '' })}</h2>
      <div className="quick-replies">
        {asks.map((a) => (
          <button key={a} className="chip" onClick={() => void api.agent.send(a).catch(onError)}>
            {a}
          </button>
        ))}
      </div>
      {!mail && (
        <button className="link small" onClick={() => onSettings('tools.mail')}>
          {t('home.connectMail')}
        </button>
      )}
    </div>
  )
}

/** The morning brief, offered until you answer: when, and one press. It uses your model, so it is never on by itself. */
export function BriefOffer({ app, onState, onError }: Acts) {
  const { t } = useT()
  const [time, setTime] = useState('08:00')
  if (!app.settings.app.offerBrief || briefOf(app)?.enabled) return null
  const act = (p: Promise<AppState>) => void p.then(onState, onError)
  return (
    <section className="home-offer" aria-label={t('settings.auto.brief')}>
      <AppIcon name="sunrise" size={24} />
      <div className="home-offer-text">
        <b>{t('home.brief.title')}</b>
        <span className="muted small">{t('home.brief.text')}</span>
      </div>
      <div className="inline">
        <input type="time" value={time} aria-label={t('home.brief.time')} onChange={(e) => setTime(e.target.value || '08:00')} />
        <button className="btn primary" onClick={() => act(api.schedules.setBrief(true, time))}>
          {t('home.brief.on')}
        </button>
        <button className="btn ghost" onClick={() => act(api.schedules.setBrief(false))}>
          {t('home.brief.no')}
        </button>
      </div>
    </section>
  )
}

/** Above the message box: other chats that wait for you. What only runs shows in Nino's panel. */
export function HomeStrip({ app, onState, onError }: Acts) {
  const { t } = useT()
  const waits = useMemo(() => boardOf(app).needsYou.filter((x) => x.sessionId !== app.main.id), [app])
  if (!waits.length) return null
  return (
    <div className="home-strip" role="group" aria-label={t('home.strip')}>
      {waits.slice(0, 3).map((x) => (
        <button key={x.workId ?? x.sessionId} className="chip needs" title={x.title} onClick={() => void api.sessions.open(x.sessionId).then(onState, onError)}>
          <AppIcon name={x.state === 'review' ? 'mail' : x.state === 'question' ? 'chats' : 'shield'} size={15} />
          <span className="ellipsis">{x.title}</span>
          <b>{t('home.waits')}</b>
        </button>
      ))}
      {waits.length > 3 && <span className="muted small">+{waits.length - 3}</span>}
    </div>
  )
}

/** The line over the morning brief. */
export function BriefMark() {
  const { t } = useT()
  return (
    <div className="brief-mark muted small">
      <AppIcon name="sunrise" size={16} />
      {t('settings.auto.brief')}
    </div>
  )
}

/** Messages from before the chat was summarized or cleared, a page at a time, above the rest. */
export function Earlier({ app, onError }: Omit<Acts, 'onState'>) {
  const { t } = useT()
  const cast = useCast()
  const [pages, setPages] = useState<ChatMessage[]>([])
  const [next, setNext] = useState<number | null>(0)
  const count = app.session?.messages.length === 0
  // Cleared again: what was open here is stale.
  useEffect(() => {
    if (count) (setPages([]), setNext(0))
  }, [count])
  if (!app.main.earlier) return null
  const load = () =>
    void api.main.earlier(next ?? 0).then((p) => {
      setPages((cur) => [...p.messages, ...cur])
      setNext(p.more ? p.next : null)
    }, onError)
  // What finished work told you counts as said by Nino.
  const said = pages.map((m): ChatMessage => (m.role === 'user' && m.work && !m.work.stopped && !m.work.quiet ? { role: 'assistant', content: m.work.report } : m)).filter((m) => (m.role === 'user' && !m.synthetic && m.content.trim()) || (m.role === 'assistant' && m.content.trim()))
  return (
    <div className="earlier">
      {next !== null && (
        <button className="link small" onClick={load}>
          {t('home.earlier')}
        </button>
      )}
      {said.map((m, i) =>
        m.role === 'user' ? (
          <div key={i} className="user-turn">
            <div className="user-row">
              <div className="user">{m.content}</div>
            </div>
          </div>
        ) : (
          <div key={i}>
            {said[i - 1]?.role !== 'assistant' && (
              <div className="nino-speaker" aria-hidden>
                <span>{cast.main.name}</span>
              </div>
            )}
            <div className="assistant">
              <Markdown text={m.content} />
            </div>
          </div>
        ),
      )}
      {said.length > 0 && <hr className="earlier-end" />}
    </div>
  )
}

/** Emails this chat wrote and that wait for you. One you just sent or dropped stays until your next message. */
export function ChatDrafts({ app, onState, onError }: Acts) {
  const session = app.session!
  const run = app.automations.runs.find((r) => r.sessionId === session.meta.id && !r.automationId)
  const asks = session.messages.filter((m) => m.role === 'user' && !m.synthetic).length
  const seen = useRef({ asks, ids: new Set<string>() })
  if (seen.current.asks !== asks) seen.current = { asks, ids: new Set() }
  const waits = (s: string) => s === 'pending' || s === 'failed' || s === 'sending'
  const shown = (run?.drafts ?? []).filter((d) => {
    if (waits(d.status)) seen.current.ids.add(d.id)
    return seen.current.ids.has(d.id)
  })
  if (!run || !shown.length) return null
  return (
    <div className="chat-drafts">
      {shown.map((d) => (
        <DraftCard key={d.id} app={app} runId={run.id} draft={d} busy={false} onState={onState} onError={onError} />
      ))}
    </div>
  )
}
