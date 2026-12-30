import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { QuickApi, QuickState } from '../../shared/quick'
import { AppIcon } from './components/icons'
import { Nino } from './components/Nino'
import { CastContext, castOf, useCast } from './lib/cast'
import { I18nProvider, useT } from './lib/i18n'
import { wear } from './lib/wear'
import './styles.css'
import './shell.css'
import './motion.css'
import './themes.css'
import './quick.css'

const quick = (window as unknown as { quick: QuickApi }).quick

/** What the main chat is doing with what you asked here. */
interface Reply {
  text: string
  state: 'working' | 'needs' | 'done' | 'failed'
}

/** The quick entry box: write, Enter, and the answer comes right here. Or start a chat in a project. */
function Box({ state, shown }: { state: QuickState; shown: number }) {
  const { t } = useT()
  const cast = useCast()
  const [text, setText] = useState('')
  const [to, setTo] = useState('main')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState<Reply | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const answer = useRef<HTMLDivElement>(null)
  // What you wrote stays until it's sent; an old answer doesn't.
  useEffect(() => {
    setProblem(null)
    setReply((r) => (r?.state === 'working' ? r : null))
    // A project is picked for one message at a time.
    setTo('main')
    input.current?.focus()
  }, [shown])
  useEffect(
    () =>
      quick.onReply((e) =>
        setReply((r) => {
          const cur = r ?? { text: '', state: 'working' as const }
          if (e.type === 'text') return { ...cur, state: 'working', text: cur.text + e.delta }
          // Between steps it starts a new paragraph.
          if (e.type === 'step') return { ...cur, text: cur.text && !cur.text.endsWith('\n\n') ? `${cur.text}\n\n` : cur.text }
          if (e.type === 'aside') return { ...cur, text: e.reply }
          if (e.type === 'needs') return { ...cur, state: 'needs' }
          if (e.type === 'error') return { text: e.message, state: 'failed' }
          return { ...cur, state: cur.state === 'failed' ? 'failed' : 'done' }
        }),
      ),
    [],
  )
  useLayoutEffect(() => {
    quick.size(172 + (answer.current ? answer.current.scrollHeight + 10 : 0))
  }, [reply, text])
  const send = async () => {
    const said = text.trim()
    if (!said || busy) return
    setBusy(true)
    if (to === 'main') setReply({ text: '', state: 'working' })
    setText('')
    const why = await quick.send(said, to).catch((e: Error) => e.message)
    setBusy(false)
    if (why) (setProblem(why), setText((cur) => cur || said), setReply(null))
  }
  const who = cast.main.name
  return (
    <form
      className="quick"
      onSubmit={(e) => (e.preventDefault(), void send())}
      onKeyDown={(e) => {
        if (e.key === 'Escape') (e.preventDefault(), void quick.hide())
      }}
    >
      <div className="quick-top">
        {state.nino.show && <Nino size={38} move={state.nino.move} mood={busy || reply?.state === 'working' ? 'thinking' : 'idle'} />}
        <textarea
          ref={input}
          autoFocus
          rows={2}
          value={text}
          aria-label={t('chat.composer.message')}
          placeholder={t('shell.quick.placeholder')}
          onChange={(e) => (setText(e.target.value), setProblem(null))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            void send()
          }}
        />
      </div>
      {reply && (
        <div ref={answer} className="quick-reply" role="status">
          {reply.text.trim() ? <p>{reply.text.trim().replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#+ /gm, '').replace(/`([^`\n]+)`/g, '$1')}</p> : reply.state === 'working' && <span className="dots" aria-label={t('shell.status.thinking')}><i /><i /><i /></span>}
          {reply.state === 'needs' && <p className="warn">{t('shell.status.waiting')}</p>}
        </div>
      )}
      <div className="quick-foot">
        {state.projects.length > 0 && (
          <select aria-label={t('shell.quick.project')} value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="main">{who}</option>
            {state.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {t('shell.quick.inProject', { name: p.name })}
              </option>
            ))}
          </select>
        )}
        {problem ? (
          <span className="small warn ellipsis" role="alert" title={problem}>
            {problem}
          </span>
        ) : reply ? (
          <button type="button" className="link small" onClick={() => void quick.open()}>
            {t('home.openChat')}
          </button>
        ) : (
          <span className="muted small ellipsis">{state.model}</span>
        )}
        <div className="spacer" />
        <button type="submit" className="send" disabled={!text.trim() || busy} aria-label={t('chat.composer.send')} title={`${t('chat.composer.send')} (↵)`}>
          <AppIcon name="send" size={20} />
        </button>
      </div>
    </form>
  )
}

function Quick() {
  const [state, setState] = useState<QuickState | null>(null)
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const load = () => void quick.state().then((s) => s && (setState(s), setShown((n) => n + 1)))
    load()
    return quick.onShown(load)
  }, [])
  useEffect(() => {
    if (!state) return
    const root = document.documentElement
    wear(state.theme, state.dress)
    root.dataset.motion = state.nino.move ? 'on' : 'off'
    if (state.fontFamily) root.style.setProperty('--sans', state.fontFamily)
  }, [state])
  if (!state) return null
  return (
    <I18nProvider setting={state.language} system={state.systemLanguages} character={state.nino.character}>
      <CastContext value={castOf(state.nino.character)}>
        <Box state={state} shown={shown} />
      </CastContext>
    </I18nProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Quick />
  </StrictMode>,
)
