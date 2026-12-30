import { isThemeFile } from '../lib/themes'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, AttachmentInput, PermissionMode } from '../../../shared/ipc'
import { api } from '../lib/api'
import { onAttach } from '../lib/attach'
import { PATH_DRAG_TYPE } from './Panels'
import { modelLabel } from '../lib/format'
import { MicButton } from './MicButton'
import { HandsFree } from './HandsFree'
import { MakerLogo, ProviderLogo } from './ProviderLogo'
import { PlanThinking, ThinkingPicker } from './ThinkingPicker'
import { moaOn, moaReady } from '@harness/core/moa'
import { activeBot } from '@harness/core/bots'
import { useFormat, useT } from '../lib/i18n'
import { AppIcon, type AppIconName } from './icons'
import { Menu } from './Menu'

type T = ReturnType<typeof useT>['t']

/** The permission modes with their labels in the interface language. */
export function modes(t: T): { id: PermissionMode; label: string; hint: string }[] {
  return [
    { id: 'ask', label: t('chat.mode.ask'), hint: t('chat.mode.askHint') },
    { id: 'acceptEdits', label: t('chat.mode.acceptEdits'), hint: t('chat.mode.acceptEditsHint') },
    { id: 'plan', label: t('chat.mode.plan'), hint: t('chat.mode.planHint') },
    { id: 'auto', label: t('chat.mode.auto'), hint: t('chat.mode.autoHint') },
  ]
}

interface Pending extends AttachmentInput {
  id: number
  /** Data URL thumbnail for images we have bytes for. */
  preview?: string
}

let attachId = 0

/** What's typed but not sent in each chat, so looking at another chat, a project or Media loses nothing. */
const drafts = new Map<string, { text: string; attachments: Pending[] }>()
/** Whether something is written in a chat's message box but not sent. */
export const hasDraft = (chatId: string) => drafts.has(chatId)
/** Begins a message for somebody to finish, in a chat that is open or about to open. */
export function startWriting(chatId: string, text: string) {
  drafts.set(chatId, { text, attachments: drafts.get(chatId)?.attachments ?? [] })
  window.dispatchEvent(new CustomEvent('nino:write', { detail: { chatId, text } }))
}
/** Sent messages, newest first, for the up arrow. */
let sent: string[] = []
const IMAGE = /^image\/(png|jpeg|gif|webp)$/

/** Descriptions of the built-in slash commands (main sends them in English). */
const MODE_ICONS: Record<PermissionMode, AppIconName> = { ask: 'shield', acceptEdits: 'pencil', plan: 'plan', auto: 'bolt' }

const BUILTIN_DESCRIPTIONS = { compact: 'chat.slash.compact', clear: 'chat.slash.clear', model: 'chat.slash.model', mode: 'chat.slash.mode', undo: 'chat.slash.undo' } as const

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** Dropped or pasted files: real files are sent by path; pasted images (no path) by content. */
async function toPending(files: File[], t: T): Promise<Pending[]> {
  return Promise.all(
    files.map(async (f) => {
      const path = api.files.pathFor(f)
      const image = IMAGE.test(f.type)
      const preview = image && f.size < 8 * 1024 * 1024 ? await readAsDataUrl(f) : undefined
      if (path) return { id: ++attachId, name: f.name, path, size: f.size, preview }
      if (image && preview) return { id: ++attachId, name: f.name || 'pasted-image.png', mediaType: f.type, data: preview.split(',')[1], size: f.size, preview }
      throw new Error(t('chat.composer.attachFailed', { name: f.name }))
    }),
  )
}


interface Props {
  app: AppState
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  onOpenPicker: () => void
  /** Undoes the latest turn that changed files (/undo), after asking. */
  onUndo: () => void
  /** Shown while the box is empty, in place of "Ask Nino…". */
  placeholder?: string
}

/** The message box. Each chat gets its own, so give it the chat's id as `key`. */
export function Composer({ app, onState, onError, onOpenPicker, onUndo, placeholder }: Props) {
  const { t } = useT()
  const fmt = useFormat()
  const MODE_LIST = modes(t)
  const chatId = app.session?.meta.id ?? ''
  const [text, setText] = useState(() => drafts.get(chatId)?.text ?? '')
  const [sel, setSel] = useState(0)
  const [history, setHistory] = useState(sent)
  const [hIdx, setHIdx] = useState(-1)
  const [attachments, setAttachments] = useState<Pending[]>(() => drafts.get(chatId)?.attachments ?? [])
  useEffect(() => {
    if (text || attachments.length) drafts.set(chatId, { text, attachments })
    else drafts.delete(chatId)
  }, [chatId, text, attachments])
  useEffect(() => void (sent = history), [history])
  const handsFree = useRef<(() => void) | null>(null)
  const [dragging, setDragging] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const sendWithEnter = app.settings.appearance.sendWithEnter
  const bot = activeBot(app.settings, app.session?.meta.botId)
  /** A lobby on screen: chat only, so no attachments, commands, model or mode; you can jump in while the bots talk. */
  const lobby = app.session?.meta.lobbyId ? (app.settings.lobbies.find((l) => l.id === app.session!.meta.lobbyId) ?? null) : undefined

  useEffect(() => ref.current?.focus(), [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 280) + 'px'
  }, [text])

  /** A plan's program runs this chat (Google's, say): its thinking levels are its own, and it makes room in a full chat by itself. */
  const ext = app.external
  const home = !!app.session?.meta.main
  const slash = lobby === undefined ? /^\/(\S*)$/.exec(text) : null
  const matches = useMemo(
    () => (slash ? app.extensions.commands.filter((c) => c.name.startsWith(slash[1]) && !(ext && c.name === 'compact')).slice(0, 8) : []),
    [slash?.[1], app.extensions.commands, !ext],
  )

  const cycleMode = () => {
    const i = MODE_LIST.findIndex((m) => m.id === app.mode)
    api.agent.setMode(MODE_LIST[(i + 1) % MODE_LIST.length].id).then(onState, onError)
  }

  const add = (files: File[]) => {
    if (!files.length || lobby !== undefined) return
    toPending(files, t).then((p) => setAttachments((a) => [...a, ...p]), onError)
    ref.current?.focus()
  }

  // Files handed over from another screen (the Media tab's "Use in chat").
  useEffect(
    () =>
      onAttach((files) => {
        if (lobby !== undefined) return
        setAttachments((a) => [...a, ...files.map((f) => ({ id: ++attachId, name: f.name, path: f.path }))])
        ref.current?.focus()
      }),
    [lobby],
  )

  // Dropping a file anywhere in the window attaches it (and never navigates away).
  useEffect(() => {
    let depth = 0
    // Real files, or a file dragged from the Files panel (by path).
    const isFile = (e: DragEvent) => !!e.dataTransfer && (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(PATH_DRAG_TYPE))
    const over = (e: DragEvent) => {
      if (!isFile(e)) return
      e.preventDefault()
    }
    const enter = (e: DragEvent) => isFile(e) && (depth++, setDragging(true))
    const leave = () => --depth <= 0 && ((depth = 0), setDragging(false))
    const drop = (e: DragEvent) => {
      e.preventDefault()
      depth = 0
      setDragging(false)
      const dragged = e.dataTransfer?.getData(PATH_DRAG_TYPE)
      if (dragged) {
        setAttachments((a) => [...a, { id: ++attachId, name: dragged.split(/[\\/]/).pop() || dragged, path: dragged }])
        ref.current?.focus()
        return
      }
      // A theme isn't something to send: the window offers to add it (Themes.tsx).
      add([...(e.dataTransfer?.files ?? [])].filter((f) => !isThemeFile(f.name)))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files]
    if (!files.length) return
    e.preventDefault()
    add(files)
  }

  /** Dictated text goes where the cursor is (or replaces the selection), with a space on either side when needed. */
  const insert = (said: string) => {
    const el = ref.current
    setText((cur) => {
      const start = el ? el.selectionStart : cur.length
      const end = el ? el.selectionEnd : cur.length
      const before = cur.slice(0, start)
      const after = cur.slice(end)
      const piece = (before && !/\s$/.test(before) ? ' ' : '') + said + (after && !/^\s/.test(after) ? ' ' : '')
      requestAnimationFrame(() => {
        if (!el) return
        el.focus()
        el.setSelectionRange(start + piece.length, start + piece.length)
      })
      return before + piece + after
    })
  }

  useEffect(() => {
    const on = (e: Event) => {
      const got = (e as CustomEvent<{ chatId: string; text: string }>).detail
      if (got.chatId !== chatId) return
      setText(got.text)
      requestAnimationFrame(() => (ref.current?.focus(), ref.current?.setSelectionRange(got.text.length, got.text.length)))
    }
    window.addEventListener('nino:write', on)
    return () => window.removeEventListener('nino:write', on)
  }, [chatId])

  const pick = () =>
    api.files.pick().then((p) => p.length && setAttachments((a) => [...a, ...p.map((x) => ({ ...x, id: ++attachId }))]), onError)

  const submit = async (raw = text) => {
    const msg = raw.trim()
    if (lobby !== undefined) {
      // Sending while the bots talk interrupts them.
      if (!msg) return
      setHistory((h) => [msg, ...h.filter((x) => x !== msg)].slice(0, 50))
      setHIdx(-1)
      setText('')
      api.agent.send(msg).catch((e) => {
        setText((cur) => cur || msg)
        onError(e)
      })
      return
    }
    // /undo answers even while a turn runs (it says to wait).
    if (msg === '/undo' && !attachments.length) {
      setHistory((h) => [msg, ...h.filter((x) => x !== msg)].slice(0, 50))
      setHIdx(-1)
      setText('')
      return onUndo()
    }
    // While a turn runs this is answered beside it; nothing here waits for the turn to end.
    if (!msg && !attachments.length) return
    if (attachments.length) {
      const sending = attachments
      setText('')
      setAttachments([])
      if (msg) setHistory((h) => [msg, ...h.filter((x) => x !== msg)].slice(0, 50))
      // Put them back if the send is rejected (e.g. an unreadable file), so nothing is lost.
      api.agent.send(msg, sending.map(({ id, preview, ...a }) => a)).catch((e) => {
        setText((cur) => cur || msg)
        setAttachments((cur) => (cur.length ? cur : sending))
        onError(e)
      })
      return
    }
    setHistory((h) => [msg, ...h.filter((x) => x !== msg)].slice(0, 50))
    setHIdx(-1)
    setText('')
    // Built-in commands handled by the UI.
    // In a bot chat, /clear starts a new conversation with the same bot; the main chat is emptied and stays.
    if (msg === '/clear') return (home ? api.main.clear() : bot ? api.bots.newThread(bot.id) : api.sessions.create()).then(onState, onError)
    if (msg === '/model') return onOpenPicker()
    if (msg === '/mode') return cycleMode()
    if (msg === '/compact') return api.agent.compact().catch(onError)
    // What couldn't go out comes back into the box.
    api.agent.send(msg).catch((e) => (setText((cur) => cur || msg), onError(e)))
  }

  // Transcribed speech: typed in, or sent right away (Settings › Agent). A ref, because the
  // recording finishes long after the render that started it.
  const onVoice = useRef((_said: string) => {})
  onVoice.current = (said: string) => {
    if (app.settings.voice.autoSend) submit(text.trim() ? `${text.trimEnd()} ${said}` : said)
    else insert(said)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
      return
    }
    if (matches.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
      e.preventDefault()
      const cmd = matches[Math.min(sel, matches.length - 1)]
      if (cmd.source === 'builtin' && e.key === 'Enter') submit(`/${cmd.name}`)
      else setText(`/${cmd.name} `)
      setSel(0)
      return
    }
    if (e.key === 'Tab' && e.shiftKey && lobby === undefined) {
      e.preventDefault()
      cycleMode()
      return
    }
    if (e.key === 'ArrowUp' && !text.includes('\n') && (text === '' || hIdx >= 0) && history.length) {
      e.preventDefault()
      const i = Math.min(hIdx + 1, history.length - 1)
      setHIdx(i)
      setText(history[i])
      return
    }
    if (e.key === 'ArrowDown' && hIdx >= 0) {
      e.preventDefault()
      const i = hIdx - 1
      setHIdx(i)
      setText(i >= 0 ? history[i] : '')
      return
    }
    const isSend = e.key === 'Enter' && (sendWithEnter ? !e.shiftKey : e.metaKey || e.ctrlKey)
    if (isSend && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  const model = app.session?.meta.model
  const ready = model ? app.ready[model.providerId] : false
  const moa = app.settings.moa
  const mixing = moaOn(app.settings, app.session?.meta)
  const sentAt = useRef(-1e9)
  // Writing something turns Stop back into Send.
  const stopping = app.running && !text.trim() && !attachments.length

  return (
    <div className="composer">
      {matches.length > 0 && (
        <div className="slash-menu">
          {matches.map((c, i) => (
            <button key={c.name} className={i === sel ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => (c.source === 'builtin' ? submit(`/${c.name}`) : setText(`/${c.name} `))}>
              <span className="slash-name">/{c.name}</span>
              <span className="muted">{c.source === 'builtin' && c.name in BUILTIN_DESCRIPTIONS ? t(BUILTIN_DESCRIPTIONS[c.name as keyof typeof BUILTIN_DESCRIPTIONS]) : c.description}</span>
              {c.source !== 'builtin' && <span className="badge">{c.skill ? t('chat.slash.skillBadge') : c.source}</span>}
            </button>
          ))}
        </div>
      )}
      <div className={`composer-box ${app.running ? 'running' : ''} ${dragging ? 'dragging' : ''}`}>
        {dragging && <div className="drop-hint">{t('chat.composer.drop')}</div>}
        {attachments.length > 0 && (
          <ul className="attachments" aria-label={t('chat.composer.attachments')}>
            {attachments.map((a) => (
              <li key={a.id} className="attachment" title={a.path ?? a.name}>
                {a.preview ? <img src={a.preview} alt="" /> : <span className="attachment-icon" aria-hidden>{IMAGE.test(a.mediaType ?? '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name) ? '▣' : '≡'}</span>}
                <span className="attachment-name">{a.name}</span>
                <span className="muted small">{a.size == null ? '' : fmt.bytes(a.size)}</span>
                <button className="attachment-del" aria-label={t('chat.composer.remove', { name: a.name })} onClick={() => setAttachments((x) => x.filter((y) => y.id !== a.id))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={ref}
          value={text}
          rows={1}
          aria-label={t('chat.composer.message')}
          placeholder={
            lobby !== undefined
              ? app.running
                ? t('chat.composer.lobbyRunning')
                : lobby
                  ? t('chat.composer.lobbyIdle', { name: lobby.name })
                  : t('chat.composer.lobbyIdleUnnamed')
              : app.running
                ? t('chat.composer.working')
                : bot
                  ? t('chat.composer.messageBot', { name: bot.name })
                  : (placeholder ?? t(home ? 'home.placeholder' : 'chat.composer.placeholder'))
          }
          onChange={(e) => {
            setText(e.target.value)
            setSel(0)
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        <div className="composer-bar">
          <div className="composer-tools">
          {lobby === undefined && (
            <>
              <Menu
                side="up"
                label={t('shell.composer.add')}
                className="composer-plus"
                items={[
                  { id: 'files', icon: 'clip', label: t('chat.composer.attach'), hint: t('shell.composer.attachHint'), onSelect: pick },
                  !!app.voice.engine && { id: 'handsfree', icon: 'headset', label: t('chat.handsfree.start'), hint: t(app.settings.voice.tts.provider === 'off' ? 'chat.handsfree.silentTitle' : 'chat.handsfree.startTitle'), onSelect: () => handsFree.current?.() },
                  !!model &&
                    !ext &&
                    app.settings.extras.mix && moaReady(app.settings) && {
                      id: 'mix',
                      icon: 'mix',
                      kind: 'check',
                      checked: mixing,
                      label: t('chat.composer.mix'),
                      hint: t('chat.composer.mixTitle', { count: moa.proposers.length, model: modelLabel(moa.aggregator!.modelId) }),
                      onSelect: () => void api.agent.setMoa(!mixing).then(onState, onError),
                    },
                ]}
              >
                <AppIcon name="plus" />
              </Menu>
              <button className="chip model-chip" onClick={onOpenPicker} title={[t('chat.composer.switchModel', { key: app.platform === 'darwin' ? '⌘K' : 'Ctrl+K' }), model && `${model.providerId} · ${t(ready ? 'chat.composer.providerReady' : 'chat.composer.providerSetup')}`].filter(Boolean).join('\n')}>
                {!ready && <span className="dot bad" role="img" aria-label={t('chat.composer.providerSetup')} />}
                {/* Keyed: a new model's logo and name pop in. */}
                <span key={model ? `${model.providerId}:${model.modelId}` : ''} className="model-chip-in">
                  {model && <ProviderLogo id={model.providerId} size={17} />}
                  {model && <MakerLogo modelId={model.modelId} providerId={model.providerId} size={17} />}
                  <span className="model-chip-name">{model ? modelLabel(model.modelId) : t('chat.composer.pickModel')}</span>
                </span>
                <AppIcon name="down" size={14} />
              </button>
              {ext ? <PlanThinking view={ext} onState={onState} onError={onError} /> : model && <ThinkingPicker app={app} model={model} onState={onState} onError={onError} />}
              <Menu
                side="up"
                named
                label={t('chat.composer.mode')}
                title={t('chat.composer.modeTitle')}
                className={`chip mode-chip mode-${app.mode}`}
                items={MODE_LIST.map((m) => ({ id: m.id, kind: 'radio', checked: app.mode === m.id, icon: MODE_ICONS[m.id], label: m.label, hint: m.hint, onSelect: () => void api.agent.setMode(m.id).then(onState, onError) }))}
              >
                <span key={app.mode} className="mode-chip-in">
                  <AppIcon name={MODE_ICONS[app.mode]} size={16} />
                  {MODE_LIST.find((m) => m.id === app.mode)?.label}
                </span>
                <AppIcon name="down" size={14} />
              </Menu>
              {mixing && !ext && (
                <button className="chip mix on" onClick={() => api.agent.setMoa(false).then(onState, onError)} title={t('shell.composer.mixOff')}>
                  {t('chat.composer.mixCount', { count: moa.proposers.length })} <AppIcon name="close" size={12} />
                </button>
              )}
              {app.afk && (
                <button className="chip afk" onClick={() => api.agent.setAfk(false).then(onState, onError)} title={t('chat.composer.afkTitle')}>
                  {t('chat.composer.afk')}
                </button>
              )}
              <HandsFree app={app} send={(said) => void api.agent.send(said).catch(onError)} onError={onError} control={handsFree} />
            </>
          )}
          </div>
          <MicButton app={app} onText={(said) => onVoice.current(said)} onError={onError} />
          {/* One button that turns from send into stop, so the change can move. */}
          <button
            className={`send ${stopping ? 'stop' : ''}`}
            disabled={!stopping && !text.trim() && !attachments.length}
            onClick={() => {
              if (!stopping) return void ((sentAt.current = performance.now()), submit())
              // The second click of a double click on send isn't a stop.
              if (performance.now() - sentAt.current > 450) api.agent.stop()
            }}
            aria-label={t(stopping ? 'common.stop' : 'chat.composer.send')}
            title={stopping ? `${t('common.stop')} (Esc)` : app.running && lobby !== undefined ? t('chat.composer.interrupt') : t('chat.composer.send')}
          >
            <span className="send-icon">
              <AppIcon name="send" size={22} />
            </span>
            <span className="send-icon stop-icon">
              <AppIcon name="stop" />
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
