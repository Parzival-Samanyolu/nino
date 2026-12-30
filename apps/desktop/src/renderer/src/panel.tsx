import { StrictMode, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { PanelApi, PanelState } from '../../shared/panel'
import { AppIcon, type AppIconName } from './components/icons'
import { Nino } from './components/Nino'
import { TASK_STATE } from './lib/task-state'
import { CastContext, castOf, useCast } from './lib/cast'
import { I18nProvider, useT } from './lib/i18n'
import { wear } from './lib/wear'
import { setMotion } from './lib/motion'
import { useWhen } from './lib/when'
import { formatCombo } from './lib/shortcuts'
import './styles.css'
import './shell.css'
import './motion.css'
import './themes.css'
import './panel.css'

const panel = (window as unknown as { panel: PanelApi }).panel
/** Rows of one kind shown; the app has the rest. */
const MAX = 4

function Card({ state }: { state: PanelState }) {
  const { t } = useT()
  const cast = useCast()
  const at = useWhen()
  const card = useRef<HTMLDivElement>(null)
  const { needsYou, working, next } = state
  useLayoutEffect(() => {
    if (card.current) panel.size(card.current.scrollHeight + 2) // and its border
  }, [state])

  const move = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return panel.hide()
    const rows = [...card.current!.querySelectorAll('button')]
    const here = rows.indexOf(document.activeElement as HTMLButtonElement)
    const to = e.key === 'ArrowDown' ? here + 1 : e.key === 'ArrowUp' ? (here < 0 ? rows.length - 1 : here - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null
    if (to === null) return
    e.preventDefault()
    rows[(to + rows.length) % rows.length].focus()
  }
  const row = (key: string, icon: AppIconName, label: string, act: () => void, side?: ReactNode, sub?: string) => (
    <button key={key} className="panel-row" onClick={act}>
      <AppIcon name={icon} size={18} />
      <span className="panel-text">
        <span className="ellipsis">{label}</span>
        {sub && <small className="ellipsis">{sub}</small>}
      </span>
      {side}
    </button>
  )
  const mood = needsYou.length ? 'listening' : working.length ? 'thinking' : 'idle'
  const says = needsYou.length ? t('shell.rail.waiting', { count: needsYou.length }) : working.length ? t('bots.sidebar.working') : ''
  return (
    <div ref={card} className="panel-card" role="menu" aria-label={cast.main.name} tabIndex={-1} onKeyDown={move}>
      <header className="panel-head">
        {state.nino.show && <Nino size={42} move={state.nino.move} mood={mood} />}
        <div>
          <b>{cast.main.name}</b>
          {says && <small>{says}</small>}
        </div>
      </header>
      {needsYou.length > 0 && (
        <section aria-label={t('shell.tasks.needsYou')}>
          {needsYou.slice(0, MAX).map((x) => row(x.workId ?? x.runId ?? x.sessionId, 'bell', x.title, () => panel.act({ type: 'chat', id: x.sessionId }), <i className="panel-dot" />, t(TASK_STATE[x.state], { count: x.count ?? 0 })))}
        </section>
      )}
      {working.length > 0 && (
        <section aria-label={t('shell.tasks.working')}>
          {working.slice(0, MAX).map((x) => row(x.workId ?? x.runId ?? x.sessionId, 'bolt', x.title, () => panel.act({ type: 'chat', id: x.sessionId }), <span className="panel-spin" aria-hidden />))}
        </section>
      )}
      {next && <section>{row('next', 'clock', next.name, () => panel.act({ type: 'automation', id: next.id }), undefined, at(next.at))}</section>}
      <section>
        {row('ask', 'send', t('main.tray.ask'), () => panel.act({ type: 'ask' }), state.shortcut && <kbd>{formatCombo(state.shortcut, state.platform === 'darwin')}</kbd>)}
        {row('main', 'chats', t('main.tray.openMain'), () => panel.act({ type: 'main' }))}
        {row('app', 'window', t('main.tray.open'), () => panel.act({ type: 'app' }))}
        {row('settings', 'settings', t('main.menu.settings'), () => panel.act({ type: 'settings' }))}
      </section>
      <section>{row('quit', 'power', t('main.menu.quit'), () => panel.act({ type: 'quit' }))}</section>
    </div>
  )
}

function Panel() {
  const [state, setState] = useState<PanelState | null>(null)
  const [open, setOpen] = useState(false)
  const [above, setAbove] = useState(false)
  useEffect(() => {
    const load = () => panel.state().then((s) => s && setState(s))
    void load()
    const off = [
      panel.onShown((up) => {
        setAbove(up)
        void load().then(() => {
          setOpen(true)
          document.querySelector<HTMLElement>('.panel-card')?.focus({ preventScroll: true })
        })
      }),
      panel.onChanged(() => void load()),
      panel.onClosing(() => setOpen(false)),
    ]
    panel.ready()
    return () => off.forEach((f) => f())
  }, [])
  useEffect(() => {
    if (!state) return
    const root = document.documentElement
    wear(state.theme, state.dress)
    setMotion(state.nino.move)
    if (state.fontFamily) root.style.setProperty('--sans', state.fontFamily)
  }, [state])
  if (!state) return null
  return (
    <I18nProvider setting={state.language} system={state.systemLanguages} character={state.nino.character}>
      <CastContext value={castOf(state.nino.character)}>
        <div className={`panel ${open ? 'open' : ''} ${above ? 'above' : ''}`}>
          <Card state={state} />
        </div>
      </CastContext>
    </I18nProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Panel />
  </StrictMode>,
)
