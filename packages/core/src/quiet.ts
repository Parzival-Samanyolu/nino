// Quiet hours: a daily stretch in which nothing pops up on this computer. What came up shows when it ends.

export interface QuietHours {
  enabled: boolean
  /** "HH:MM", local time. An end before the start is the next morning. */
  from: string
  to: string
}

const minutes = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm)
  const n = m && Number(m[1]) * 60 + Number(m[2])
  return n != null && n < 1440 && Number(m![2]) < 60 ? n : null
}

/** When the quiet stretch `now` is in ends, or null outside quiet hours. A time that can't be read turns them off. */
export function quietUntil(q: QuietHours, now: Date): Date | null {
  const from = minutes(q.from)
  const to = minutes(q.to)
  if (!q.enabled || from == null || to == null || from === to) return null
  const at = now.getHours() * 60 + now.getMinutes()
  const overnight = to < from
  if (overnight ? at < from && at >= to : at < from || at >= to) return null
  const end = new Date(now)
  if (overnight && at >= from) end.setDate(end.getDate() + 1)
  end.setHours(Math.floor(to / 60), to % 60, 0, 0)
  return end
}
