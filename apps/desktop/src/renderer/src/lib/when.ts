import { formatDay } from '@harness/core/i18n'
import { useMemo } from 'react'
import { useFormat, useT } from './i18n'

/** A time ahead or just past, the way it is said: "tomorrow, 08:00" · "Friday, 08:00" · "14 Mar, 08:00". */
export function useWhen(): (ms: number) => string {
  const { lang } = useT()
  const fmt = useFormat()
  return useMemo(
    () => (ms) => {
      const d = new Date(ms)
      const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
      const days = Math.round((midnight(d) - midnight(new Date())) / 86_400_000)
      const day =
        Math.abs(days) <= 1
          ? formatDay(lang, days as -1 | 0 | 1)
          : days > 0 && days < 7
            ? fmt.date(ms, { weekday: 'long' })
            : fmt.date(ms, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })
      return `${day}, ${fmt.date(ms, { hour: lang === 'en' ? 'numeric' : '2-digit', minute: '2-digit' })}`
    },
    [lang, fmt],
  )
}
