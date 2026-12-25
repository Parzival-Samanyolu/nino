import { useEffect, useRef, useState } from 'react'
import type { AppState } from '../../../shared/ipc'
import type { LiveState } from '../App'
import type { NinoMood } from '../lib/nino'
import { useT } from '../lib/i18n'
import { Nino } from './Nino'

interface Props {
  app: AppState
  live: LiveState
  /** An approval or question is open in this chat. */
  waiting: 'approval' | 'question' | null
}

/** How long she stays after a turn ends, happy or worried. */
const LINGER = 4000

/** Nino above the message box while the chat works: what she's doing, and a face to match. */
export function StatusLine({ app, live, waiting }: Props) {
  const { t } = useT()
  const id = app.session?.meta.id
  const failed = live.notices.at(-1)?.level === 'error'
  const [after, setAfter] = useState<'happy' | 'worried' | null>(null)
  const was = useRef({ id, running: app.running })
  useEffect(() => {
    const before = was.current
    was.current = { id, running: app.running }
    if (before.id !== id || app.running) return setAfter(null)
    if (!before.running) return
    setAfter(failed ? 'worried' : 'happy')
    const timer = setTimeout(() => setAfter(null), LINGER)
    return () => clearTimeout(timer)
    // `failed` is read when the turn ends; a notice dismissed later doesn't change her face.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, app.running])

  if (!app.running && !waiting && !after) return null
  const tool = Object.values(live.tools).find((x) => !x.done)
  const mood: NinoMood = waiting ? 'idle' : app.running ? (live.streamText && !live.status ? 'talking' : 'thinking') : (after ?? 'idle')
  const text =
    waiting === 'approval'
      ? t('shell.status.waiting')
      : waiting === 'question'
        ? t('shell.status.question')
        : app.running
          ? tool
            ? tool.name === 'task'
              ? t('chat.live.subagent')
              : t('chat.live.running', { tool: tool.name })
            : live.status
              ? t(live.status.key, live.status.vars)
              : t(live.streamText ? 'shell.status.writing' : 'shell.status.thinking')
          : t(after === 'worried' ? 'shell.status.failed' : 'common.done')
  const { show, move } = app.settings.appearance.nino
  return (
    <div className="status-line">
      {show ? (
        <Nino size={38} mood={mood} move={move} />
      ) : (
        app.running && (
          <span className="dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        )
      )}
      {/* Announced by the chat's own live region. */}
      <span className="muted" aria-hidden={app.running || !!waiting}>
        {text}
      </span>
    </div>
  )
}
