import { useEffect, useRef, useState } from 'react'
import { MEDIA_TOOL_KIND } from '@harness/core/media'
import type { AppState } from '../../../shared/ipc'
import type { LiveState } from '../App'
import { MAKING } from '../components/MediaPreview'
import { useCast } from './cast'
import { useT } from './i18n'
import { useAway, useListening } from './motion'
import type { NinoMood } from './nino'
import { isQuiet } from './quiet-tools'
import { skillName } from './skills'

/** How long her words stay after a turn ends, happy or worried; longer when she celebrates. */
const LINGER = 4000
const PARTY = 5200
/** A turn this long, or that changed this many files, or finished a plan of this many steps, is a big job. */
const BIG_MS = 60_000
const BIG_FILES = 3
const BIG_STEPS = 3

type After = 'happy' | 'worried' | 'celebrating'

export interface NinoStatus {
  mood: NinoMood
  /** What she does right now; empty while nothing happens. */
  text: string
  working: boolean
  waiting: 'approval' | 'question' | null
  /** Helpers at work in this chat. None in the main chat, where only she shows. */
  helping: number
}

/** What Nino, or whoever you chose, does in the chat on screen: her mood and a few words. */
export function useNinoStatus(app: AppState, live: LiveState, asked: 'approval' | 'question' | null): NinoStatus {
  const { t } = useT()
  const cast = useCast()
  const away = useAway()
  const listening = useListening()
  const session = app.session
  const id = session?.meta.id
  const home = !!id && id === app.main.id
  const behind = home ? 0 : app.works.filter((w) => w.chat === id && !w.run && app.runningSessions.includes(w.id)).length
  // What runs in the background of the main chat is hers too.
  const jobs = home ? app.works.filter((w) => w.chat === id && app.runningSessions.includes(w.id)).map((w) => w.id) : []
  const waiting = asked ?? (app.questions.some((q) => jobs.includes(q.sessionId)) ? 'question' : app.awaitingSessions.some((x) => jobs.includes(x)) ? 'approval' : null)
  const working = app.running || jobs.length > 0

  const last = session?.messages.at(-1)
  const report = last?.role === 'user' && last.synthetic === 'work' ? last.work : undefined
  const failed = live.notices.at(-1)?.level === 'error' || report?.ok === false
  const [after, setAfter] = useState<After | null>(null)
  const was = useRef({ id, working, jobs, since: performance.now() })
  useEffect(() => {
    const before = was.current
    was.current = { ...before, id, working, since: before.id === id && before.working === working ? before.since : performance.now() }
    if (before.id !== id || working) return setAfter(null)
    if (!before.working) return
    // Work that you stopped yourself didn't end well or badly.
    if (before.jobs.length && before.jobs.every((x) => app.works.find((w) => w.id === x)?.ended === 'aborted')) return
    const lastAsk = session?.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic && !m.aside) ?? -1
    const files = report?.files ?? Object.keys(session?.checkpoints.find((c) => c.at === lastAsk)?.files ?? {}).length
    const plan = session?.todos ?? []
    const big = performance.now() - before.since > BIG_MS || files >= BIG_FILES || (plan.length >= BIG_STEPS && plan.every((x) => x.status === 'completed'))
    setAfter(failed ? 'worried' : big ? 'celebrating' : 'happy')
    // The rest is read when the work ends; a notice dismissed later doesn't change her face.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, working])
  // What ran last, for when it ends.
  useEffect(() => {
    if (working) was.current.jobs = jobs
  })
  // It passes after a moment, or once you are back to see how it went.
  useEffect(() => {
    if (!after || away) return
    const timer = setTimeout(() => setAfter(null), after === 'celebrating' ? PARTY : LINGER)
    return () => clearTimeout(timer)
  }, [after, away])

  const ears = listening && !app.running && !waiting
  const tool = Object.values(live.tools).find((x) => !x.done)
  const inTurn = home ? 0 : Object.values(live.tools).filter((x) => !x.done && x.name === 'task').length
  const helping = inTurn + behind
  const doing = () => {
    if (!app.running) return t('bots.sidebar.working')
    if (tool && tool.name in MEDIA_TOOL_KIND) return t(MAKING[MEDIA_TOOL_KIND[tool.name]])
    if (tool?.name === 'learn_skill') return t('skills.learn.busy', { skill: skillName(t, tool.subject) })
    if (tool?.name === 'task' && !home) return t('chat.live.helper', { name: cast.helper.name, count: inTurn })
    if (tool && !(home && isQuiet(tool.name, tool.subject))) return t('chat.live.running', { tool: tool.name })
    if (tool) return t('bots.sidebar.working')
    if (live.status) return t(live.status.key, live.status.vars)
    return t(live.streamText ? 'shell.status.writing' : 'shell.status.thinking')
  }
  return {
    mood: waiting ? 'listening' : app.running && live.streamText && !live.status ? 'talking' : ears ? 'listening' : working ? 'thinking' : away ? 'sleepy' : (after ?? 'idle'),
    text: waiting === 'approval' ? t('shell.status.waiting') : waiting ? t('shell.status.question') : ears ? t('chat.handsfree.listening') : working ? doing() : after ? t(after === 'worried' ? 'shell.status.failed' : 'common.done') : '',
    working,
    waiting,
    helping,
  }
}
