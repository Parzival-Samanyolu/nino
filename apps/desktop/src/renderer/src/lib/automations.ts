import { useMemo } from 'react'
import { weekdaysOf } from '@harness/core/schedule'
import type { AppState, Settings } from '../../../shared/ipc'
import type { AppIconName } from '../components/icons'
import { api } from './api'
import { useFormat, useT } from './i18n'

export type Automation = Settings['schedules'][number]

/** Weekday names in the UI language, Sunday first. */
export function weekdayNames(lang: string, weekday: 'long' | 'short'): string[] {
  const name = new Intl.DateTimeFormat(lang, { weekday })
  // 1 January 2023 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => name.format(new Date(2023, 0, 1 + i)))
}

/** What starts an automation and when, in words. */
export function useAutomationText() {
  const { t, lang } = useT()
  const fmt = useFormat()
  return useMemo(() => {
    const time = (ms: number) => fmt.date(ms, { hour: lang === 'en' ? 'numeric' : '2-digit', minute: '2-digit' })
    const clock = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number)
      return time(new Date(2026, 0, 1, h || 0, m || 0).getTime())
    }
    /** "tomorrow, 08:00" · "Friday, 08:00" · "14 Mar, 08:00" */
    const at = (ms: number) => {
      const d = new Date(ms)
      const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
      const days = Math.round((midnight(d) - midnight(new Date())) / 86_400_000)
      const day =
        Math.abs(days) <= 1
          ? new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(days, 'day')
          : days > 0 && days < 7
            ? fmt.date(ms, { weekday: 'long' })
            : fmt.date(ms, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })
      return `${day}, ${time(ms)}`
    }
    const cap = (s: string) => s.charAt(0).toLocaleUpperCase(lang) + s.slice(1)
    const when = (s: Automation): string => {
      if (s.trigger === 'mail') return s.mailTrigger.from ? t('auto.when.mailFrom', { from: s.mailTrigger.from }) : t('auto.when.mail')
      const w = s.when
      if (w.kind === 'once') return cap(at(w.at))
      if (w.kind === 'interval') return w.hours < 1 ? t('auto.when.minutes', { count: Math.round(w.hours * 60) }) : t('auto.when.hours', { count: Math.round(w.hours * 100) / 100 })
      if (w.kind === 'monthly') return t('auto.when.month', { day: w.day, time: clock(w.time) })
      if (w.kind === 'daily') return t('auto.when.day', { time: clock(w.time) })
      const days = weekdaysOf(w)
      if (days.join() === '1,2,3,4,5') return t('auto.when.weekdays', { time: clock(w.time) })
      if (days.length === 7) return t('auto.when.day', { time: clock(w.time) })
      const names = weekdayNames(lang, days.length > 1 ? 'short' : 'long')
      // Monday first, the way a week is said.
      return t('auto.when.week', { days: [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => names[d]).join(', '), time: clock(w.time) })
    }
    /** How it stands: running, paused, over, or when it comes next. '' when `when` says it all. */
    const state = (s: Automation, app: AppState): string => {
      const st = app.schedules.find((x) => x.id === s.id)
      if (st?.running) return t('auto.status.running')
      if (s.ended) return t(`auto.ended.${s.ended.why}`)
      if (!s.enabled || app.settings.schedulesPaused) return t('auto.paused')
      if (s.trigger === 'mail' || s.when.kind === 'once') return ''
      return st?.nextRun ? t('auto.next', { when: at(st.nextRun) }) : ''
    }
    return { at, when, state }
  }, [t, lang, fmt])
}

export const automationIcon = (s: Pick<Automation, 'kind' | 'brief' | 'trigger'>): AppIconName => (s.brief ? 'sunrise' : s.kind === 'reminder' ? 'bell' : s.kind === 'watch' ? 'eye' : s.trigger === 'mail' ? 'mail' : 'clock')

/** Turning one on again: what ended starts over, when its time still lies ahead. */
export const canTurnOn = (s: Automation) => !(s.trigger !== 'mail' && s.when.kind === 'once' && s.when.at <= Date.now())

export const turn = (s: Automation, on: boolean) => {
  if (s.brief) return api.schedules.setBrief(on, s.when.time)
  const until = on && s.until !== null && s.until <= Date.now() ? Date.now() + 14 * 86_400_000 : s.until
  return api.schedules.save({ ...s, enabled: on, ended: on ? null : s.ended, until })
}

// Another screen asks for the Automations page (Settings, a card in a chat), with one of them open.
const OPEN = 'nino:automations'
export const openAutomations = (id?: string) => void window.dispatchEvent(new CustomEvent(OPEN, { detail: id ?? null }))
export const onOpenAutomations = (open: (id: string | null) => void): (() => void) => {
  const on = (e: Event) => open((e as CustomEvent<string | null>).detail)
  window.addEventListener(OPEN, on)
  return () => window.removeEventListener(OPEN, on)
}
