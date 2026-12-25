import { useEffect, useRef, useState } from 'react'
import { ALI } from '../lib/ali'
import { useAway } from '../lib/motion'
import type { NinoMood } from '../lib/nino'
import { Nino } from './Nino'

/**
 * Who does the jobs Nino hands off (subagents). His name and face are set here and nowhere else:
 * change these two lines to give helpers another name or face.
 */
export const HELPER = { name: 'Ali', who: ALI }

type State = 'awaiting' | 'denied' | 'running' | 'error' | 'ok'

/** He hears the job out first, then gets to work; a face for how it went stays a moment. */
const BRIEFED = 1800
const LINGER = 4000
const PARTY = 5200
const BIG_MS = 60_000

/** A helper's face beside a job of his. It moves only while he works and just after. */
export function HelperFace({ size, state, move, durationMs }: { size: number; state: State; move: boolean; durationMs?: number }) {
  const away = useAway()
  const [phase, setPhase] = useState<'briefed' | 'working' | 'after' | 'rest'>(state === 'running' ? 'briefed' : 'rest')
  const active = state === 'running' || state === 'awaiting'
  const was = useRef(active)
  const big = (durationMs ?? 0) > BIG_MS
  useEffect(() => {
    if (was.current && !active) setPhase('after')
    was.current = active
  }, [active])
  useEffect(() => {
    if (phase === 'briefed') {
      const timer = setTimeout(() => setPhase('working'), BRIEFED)
      return () => clearTimeout(timer)
    }
    if (phase !== 'after' || away) return
    const timer = setTimeout(() => setPhase('rest'), big ? PARTY : LINGER)
    return () => clearTimeout(timer)
  }, [phase, away, big])

  const bad = state === 'error' || state === 'denied'
  const mood: NinoMood =
    state === 'awaiting' ? 'idle' : active ? (phase === 'briefed' ? 'listening' : 'thinking') : bad ? 'worried' : phase === 'after' ? (away ? 'sleepy' : big ? 'celebrating' : 'happy') : 'idle'
  return <Nino who={HELPER.who} size={size} mood={mood} move={move && (active || phase === 'after')} />
}
