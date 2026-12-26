import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { QuickApi, QuickState } from '../../shared/quick'
import { AppIcon } from './components/icons'
import { Nino } from './components/Nino'
import { CastContext, castOf } from './lib/cast'
import { I18nProvider, useT } from './lib/i18n'
import './styles.css'
import './shell.css'
import './motion.css'
import './quick.css'

const quick = (window as unknown as { quick: QuickApi }).quick

/** The quick entry box: write, pick a project, Enter. */
function Box({ state, shown }: { state: QuickState; shown: number }) {
  const { t } = useT()
  const [text, setText] = useState('')
  const [projectId, setProjectId] = useState(state.projectId ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // What you wrote stays until it's sent; the project follows the main window each time.
  useEffect(() => {
    setProjectId(state.projectId ?? '')
    setProblem(null)
    input.current?.focus()
  }, [shown, state.projectId])
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    const why = await quick.send(text, projectId || null).catch((e: Error) => e.message)
    setBusy(false)
    if (why) setProblem(why)
    else setText('')
  }
  return (
    <form
      className="quick"
      onSubmit={(e) => (e.preventDefault(), void send())}
      onKeyDown={(e) => {
        if (e.key === 'Escape') (e.preventDefault(), void quick.hide())
      }}
    >
      <div className="quick-top">
        {state.nino.show && <Nino size={38} move={state.nino.move} mood={busy ? 'thinking' : 'idle'} />}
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
      <div className="quick-foot">
        <select aria-label={t('shell.quick.project')} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">{t('shell.quick.noProject')}</option>
          {state.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {problem ? (
          <span className="small warn ellipsis" role="alert" title={problem}>
            {problem}
          </span>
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
    root.dataset.theme = state.theme
    root.dataset.motion = state.nino.move ? 'on' : 'off'
    if (state.fontFamily) root.style.setProperty('--sans', state.fontFamily)
  }, [state])
  if (!state) return null
  return (
    <I18nProvider setting={state.language} system={state.systemLanguages}>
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
