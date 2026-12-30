import { useContext, useEffect, useRef, useState } from 'react'
import type { AppState, Box, PreviewPick, PreviewView, ToolDisplay } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { AppIcon } from './icons'
import { WorkContext } from './Works'

// The live preview beside a chat: the site or game that is being worked on, running. "Change a part"
// waits for a click on it, then asks what should change, and that goes to the chat as your message.

const PHONE = 390

interface Props {
  view: PreviewView
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  onClose: () => void
}

export function PreviewPanel({ view, onState, onError, onClose }: Props) {
  const { t } = useT()
  const frame = useRef<HTMLIFrameElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [phone, setPhone] = useState(false)
  const [picking, setPicking] = useState(false)
  const [pick, setPick] = useState<PreviewPick | null>(null)
  const [loaded, setLoaded] = useState(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      void api.preview.stopPick()
    }
  }, [])
  useEffect(() => {
    setLoaded(false)
    setPick(null)
  }, [view.url])
  // Its server may have stopped while another chat was on screen.
  useEffect(() => void api.preview.check().then(onState, () => {}), [view.chat, onState])

  const start = async () => {
    const box = frame.current?.getBoundingClientRect()
    if (!box) return
    setPick(null)
    setPicking(true)
    try {
      const got = await api.preview.pick({ x: box.x, y: box.y, width: box.width, height: box.height })
      if (alive.current) setPick(got)
    } catch (e) {
      onError(e)
    } finally {
      if (alive.current) setPicking(false)
    }
  }
  const stop = () => void api.preview.stopPick()
  // Esc also stops it while the focus is still here and not in the page.
  useEffect(() => {
    if (!picking) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      stop()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [picking])

  const send = (text: string) => {
    const part = pick
    setPick(null)
    if (part) void api.preview.ask(text, part).catch(onError)
  }
  const reload = () => {
    setPick(null)
    void api.preview.check().then(onState, onError)
    void api.preview.reload().catch(onError)
  }
  const shows = view.up && !view.starting
  // The page it waited for is gone.
  useEffect(() => void (!shows && (setPick(null), api.preview.stopPick())), [shows])

  return (
    <div className="rpanel preview">
      <div className="ptabs preview-bar">
        <span className="ptabs-title ellipsis" title={view.url}>
          {view.title}
        </span>
        <span className="spacer" />
        <button className={`btn small preview-pick ${picking ? 'on' : ''}`} aria-pressed={picking} disabled={!shows} onClick={() => (picking ? stop() : void start())}>
          <AppIcon name="pointer" size={16} /> {t('preview.pick')}
        </button>
        <button className={`preview-btn ${phone ? 'on' : ''}`} aria-pressed={phone} title={t('preview.phone')} aria-label={t('preview.phone')} onClick={() => (setPick(null), setPhone(!phone))}>
          <AppIcon name="phone" size={17} />
        </button>
        <button className="preview-btn" title={t('preview.reload')} aria-label={t('preview.reload')} onClick={reload}>
          <AppIcon name="reload" size={17} />
        </button>
        <button className="preview-btn" title={t('preview.browser')} aria-label={t('preview.browser')} disabled={!shows} onClick={() => void api.app.openExternal(view.url)}>
          <AppIcon name="out" size={17} />
        </button>
        <button className="preview-btn" title={t('preview.close')} aria-label={t('preview.close')} onClick={onClose}>
          <AppIcon name="close" size={17} />
        </button>
      </div>
      <div ref={stage} className={`preview-stage ${phone ? 'phone' : ''}`}>
        {shows ? (
          <iframe
            ref={frame}
            key={view.url}
            name="nino-preview"
            className={loaded ? 'in' : ''}
            style={phone ? { width: PHONE } : undefined}
            src={view.url}
            title={view.title}
            // It runs as a site of its own: it reaches neither the app nor this window.
            sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-modals allow-downloads"
            onLoad={() => setLoaded(true)}
          />
        ) : view.starting ? (
          <p className="preview-empty muted" role="status">
            <span className="dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            {t('preview.loading')}
          </p>
        ) : (
          <div className="preview-empty">
            <b>{t('preview.down')}</b>
            <span className="muted">{t('preview.downHint')}</span>
            <button className="btn" onClick={() => void api.preview.open(true).then(onState, onError)}>
              {t('preview.startAgain')}
            </button>
          </div>
        )}
        {/* Over the page, so that nothing in it moves. */}
        {picking && (
          <p className="preview-hint" role="status">
            {t('preview.picking')}
          </p>
        )}
        {pick && <Ask key={pick.selector} pick={pick} frame={frame} stage={stage} onSend={send} onCancel={() => setPick(null)} />}
      </div>
    </div>
  )
}

/** Over the page: the part you clicked, and what should change about it. */
function Ask({ pick, frame, stage, onSend, onCancel }: { pick: PreviewPick; frame: React.RefObject<HTMLIFrameElement | null>; stage: React.RefObject<HTMLDivElement | null>; onSend: (text: string) => void; onCancel: () => void }) {
  const { t } = useT()
  const [text, setText] = useState('')
  const [at, setAt] = useState<{ part: Box; top: number; left: number; width: number } | null>(null)
  useEffect(() => {
    const place = () => {
      const f = frame.current?.getBoundingClientRect()
      const s = stage.current?.getBoundingClientRect()
      if (!f || !s) return
      const x = f.x - s.x + pick.rect.x
      const y = f.y - s.y + pick.rect.y
      const left = Math.max(0, x)
      const top = Math.max(0, y)
      const part = { x: left, y: top, width: Math.max(8, Math.min(s.width, x + pick.rect.width) - left), height: Math.max(8, Math.min(s.height, y + pick.rect.height) - top) }
      const width = Math.min(340, s.width - 24)
      const below = part.y + part.height + 10
      // Under the part, over it, or inside it when it fills the page.
      const h = 150
      const spot = below + h < s.height ? below : part.y - h - 10 > 0 ? part.y - h - 10 : Math.max(12, s.height - h - 16)
      setAt({ part, width, top: spot, left: Math.max(12, Math.min(part.x, s.width - width - 12)) })
    }
    place()
    const watch = new ResizeObserver(place)
    if (stage.current) watch.observe(stage.current)
    return () => watch.disconnect()
  }, [pick, frame, stage])
  if (!at) return null
  return (
    <div className="preview-over" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <i className="preview-mark" style={{ left: at.part.x, top: at.part.y, width: at.part.width, height: at.part.height }} />
      <form
        className="preview-ask"
        style={{ left: at.left, top: at.top, width: at.width }}
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) onSend(text)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (e.stopPropagation(), onCancel())
        }}
      >
        <label>
          <b>{t('preview.what')}</b>
          <span className="muted small ellipsis">{pick.label}</span>
          <textarea
            autoFocus
            rows={2}
            value={text}
            placeholder={t('preview.example')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }}
          />
        </label>
        <footer>
          <button type="button" className="btn small ghost" onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn small primary" disabled={!text.trim()}>
            {t('chat.user.send')}
          </button>
        </footer>
      </form>
    </div>
  )
}

/** Where a page was shown in the chat, with the way back to it. */
export function PreviewTile({ what }: { what: Extract<ToolDisplay, { kind: 'preview' }> }) {
  const { t } = useT()
  const ctx = useContext(WorkContext)
  const now = ctx?.app.preview
  const open = !!now?.open && now.title === what.title
  const { title, url, path, command } = what
  return (
    <div className="tool preview-tile">
      <div className="tool-top">
        <div className="tool-head">
          <span className="tool-glyph" aria-hidden>
            <AppIcon name="eye" size={18} />
          </span>
          <b className="tool-plain">{t('chat.tool.preview')}</b>
          <span className="tool-subject">{title}</span>
          <span className="spacer" />
          {ctx && !open && (
            <button className="link small" onClick={() => void api.preview.show({ title, url, path, command }).then(ctx.onState, ctx.onError)}>
              {t('preview.open')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
