import { MEDIA_TOOL_KIND } from '@harness/core/media'
import { MAKING } from './MediaPreview'
import { useEffect, useRef, useState } from 'react'
import type { AppState } from '../../../shared/ipc'
import type { LiveState } from '../App'
import { useCast } from '../lib/cast'
import { useAway, useListening } from '../lib/motion'
import type { NinoMood } from '../lib/nino'
import { useT } from '../lib/i18n'
import { HelperFace } from './Helper'
import { Nino } from './Nino'

interface Props {
  app: AppState
  live: LiveState
  /** An approval or question is open in this chat. */
  waiting: 'approval' | 'question' | null
}

/** How long she stays after a turn ends, happy or worried; longer when she celebrates. */
const LINGER = 4000
const PARTY = 5200
/** A turn this long, or that changed this many files, or finished a plan of this many steps, is a big job. */
const BIG_MS = 60_000
const BIG_FILES = 3
const BIG_STEPS = 3

type After = 'happy' | 'worried' | 'celebrating'

/** Nino, or whoever you chose, above the message box while the chat works: the work, and a face to match. */
export function StatusLine({ app, live, waiting }: Props) {
  const { t } = useT()
  const cast = useCast()
  const away = useAway()
  const listening = useListening()
  const session = app.session
  const id = session?.meta.id
  const failed = live.notices.at(-1)?.level === 'error'
  const [after, setAfter] = useState<After | null>(null)
  const was = useRef({ id, running: app.running, since: performance.now() })
  useEffect(() => {
    const before = was.current
    was.current = { id, running: app.running, since: before.id === id && before.running === app.running ? before.since : performance.now() }
    if (before.id !== id || app.running) return setAfter(null)
    if (!before.running) return
    const lastAsk = session?.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic && !m.aside) ?? -1
    const files = Object.keys(session?.checkpoints.find((c) => c.at === lastAsk)?.files ?? {}).length
    const plan = session?.todos ?? []
    const big = performance.now() - before.since > BIG_MS || files >= BIG_FILES || (plan.length >= BIG_STEPS && plan.every((x) => x.status === 'completed'))
    setAfter(failed ? 'worried' : big ? 'celebrating' : 'happy')
    // The rest is read when the turn ends; a notice dismissed later doesn't change her face.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, app.running])
  // She leaves after a moment, or once you are back to see how it went.
  useEffect(() => {
    if (!after || away) return
    const timer = setTimeout(() => setAfter(null), after === 'celebrating' ? PARTY : LINGER)
    return () => clearTimeout(timer)
  }, [after, away])

  const ears = listening && !app.running && !waiting
  if (!app.running && !waiting && !after && !ears) return null
  const tool = Object.values(live.tools).find((x) => !x.done)
  const helping = Object.values(live.tools).filter((x) => !x.done && x.name === 'task').length
  const mood: NinoMood = waiting ? 'idle' : app.running ? (live.streamText && !live.status ? 'talking' : 'thinking') : ears ? 'listening' : away ? 'sleepy' : (after ?? 'idle')
  const text =
    waiting === 'approval'
      ? t('shell.status.waiting')
      : waiting === 'question'
        ? t('shell.status.question')
        : app.running
          ? tool
            ? tool.name === 'task'
              ? t('chat.live.helper', { name: cast.helper.name, count: helping })
              : tool.name in MEDIA_TOOL_KIND
                ? t(MAKING[MEDIA_TOOL_KIND[tool.name]])
                : t('chat.live.running', { tool: tool.name })
            : live.status
              ? t(live.status.key, live.status.vars)
              : t(live.streamText ? 'shell.status.writing' : 'shell.status.thinking')
          : ears
            ? t('chat.handsfree.listening')
            : t(after === 'worried' ? 'shell.status.failed' : 'common.done')
  const { show, move } = app.settings.appearance.nino
  const helper = <HelperFace size={38} state={waiting ? 'awaiting' : 'running'} move={move} />
  return (
    <div className="status-line">
      {show ? (
        <span className="faces">
          {/* They face each other: Nino is drawn looking right and Ali left, whoever is helping. */}
          {helping > 0 && cast.main.who.facing === -1 && helper}
          <Nino size={38} mood={mood} move={move} />
          {helping > 0 && cast.main.who.facing === 1 && helper}
        </span>
      ) : (
        app.running && (
          <span className="dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        )
      )}
      {/* Announced by the chat's own live region. Keyed by the kind of work, so a counter in it doesn't jump. */}
      <span key={live.status && app.running && !tool ? live.status.key : text} className={`status-text muted ${app.running && !waiting ? 'busy' : ''}`} aria-hidden={app.running || !!waiting}>
        {text}
      </span>
    </div>
  )
}
