/** When a schedule runs. Times are local wall-clock times, so 09:00 stays 09:00 across DST changes. */
export interface ScheduleWhen {
  kind: 'daily' | 'weekly' | 'monthly' | 'interval' | 'once'
  /** "HH:MM", local time (daily, weekly and monthly). */
  time?: string
  /** 0 = Sunday … 6 = Saturday (weekly). */
  weekday?: number
  /** Several days a week (weekly); when there are any, `weekday` is not used. */
  days?: number[]
  /** 1–31 (monthly); shorter months run on their last day. */
  day?: number
  /** Hours between runs (interval); fractions allowed, at least one minute. */
  hours?: number
  /** The moment it runs, ms since epoch (once). */
  at?: number
}

const HOUR = 3_600_000
const MIN_INTERVAL = 60_000

export function parseTime(time: string | undefined): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time?.trim() ?? '')
  const h = match ? Number(match[1]) : NaN
  const m = match ? Number(match[2]) : NaN
  return h >= 0 && h < 24 && m >= 0 && m < 60 ? { h, m } : { h: 9, m: 0 }
}

export function intervalMs(when: ScheduleWhen): number {
  const ms = (when.hours ?? 24) * HOUR
  return Number.isFinite(ms) ? Math.max(MIN_INTERVAL, ms) : 24 * HOUR
}

/** The days a weekly schedule runs on, Sunday = 0, in order. */
export function weekdaysOf(when: Pick<ScheduleWhen, 'weekday' | 'days'>): number[] {
  const ok = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 6
  const days = [...new Set((when.days ?? []).filter(ok))].sort((a, b) => a - b)
  return days.length ? days : [ok(when.weekday) ? when.weekday : 1]
}

/**
 * The first run strictly after `after` (ms). For intervals that is `after` plus the interval,
 * so pass the last run (or when the schedule was first seen). Infinity: it never runs again.
 */
export function nextRun(when: ScheduleWhen, after: number): number {
  if (when.kind === 'interval') return after + intervalMs(when)
  if (when.kind === 'once') return when.at && when.at > after ? when.at : Infinity
  const { h, m } = parseTime(when.time)
  const d = new Date(after)
  // Move by calendar days and set the wall-clock time each time, never add 24h: DST days are 23 or 25 hours.
  const at = (dayOffset: number) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + dayOffset)
    x.setHours(h, m, 0, 0)
    return x.getTime()
  }
  if (when.kind === 'weekly') {
    const next = weekdaysOf(when).map((weekday) => {
      const offset = (weekday - d.getDay() + 7) % 7
      const t = at(offset)
      return t > after ? t : at(offset + 7)
    })
    return Math.min(...next)
  }
  if (when.kind === 'monthly') {
    const want = Number.isInteger(when.day) && when.day! >= 1 && when.day! <= 31 ? when.day! : 1
    const inMonth = (add: number) => {
      const last = new Date(d.getFullYear(), d.getMonth() + add + 1, 0).getDate()
      const x = new Date(d.getFullYear(), d.getMonth() + add, Math.min(want, last))
      x.setHours(h, m, 0, 0)
      return x.getTime()
    }
    const t = inMonth(0)
    return t > after ? t : inMonth(1)
  }
  const t = at(0)
  return t > after ? t : at(1)
}

/**
 * Whether a run was missed while the app was closed: a slot fell between the last run
 * (or when the schedule was first seen) and now. However many slots were missed, this
 * is one catch-up run; after it, the last run is now and nothing is missed.
 */
export function missedRun(when: ScheduleWhen, lastRunAt: number, now: number): boolean {
  return nextRun(when, lastRunAt) <= now
}
