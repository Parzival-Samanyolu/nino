import { describe, expect, it } from 'vitest'
import { quietUntil, SettingsSchema } from '../src/index.js'

const at = (h: number, m = 0) => new Date(2026, 11, 26, h, m)
const q = (from: string, to: string, enabled = true) => ({ enabled, from, to })

describe('quiet hours', () => {
  it('runs over midnight and ends in the morning', () => {
    expect(quietUntil(q('22:00', '08:00'), at(21, 59))).toBeNull()
    expect(quietUntil(q('22:00', '08:00'), at(22))).toEqual(new Date(2026, 11, 27, 8, 0))
    expect(quietUntil(q('22:00', '08:00'), at(3))).toEqual(at(8))
    expect(quietUntil(q('22:00', '08:00'), at(8))).toBeNull()
  })
  it('works within a day', () => {
    expect(quietUntil(q('12:30', '14:00'), at(12, 29))).toBeNull()
    expect(quietUntil(q('12:30', '14:00'), at(13))).toEqual(at(14))
    expect(quietUntil(q('12:30', '14:00'), at(14))).toBeNull()
  })
  it('is off when turned off, empty or unreadable, and off by default', () => {
    for (const x of [q('22:00', '08:00', false), q('08:00', '08:00'), q('25:00', '08:00'), q('', '08:00'), q('10:75', '12:00')]) expect(quietUntil(x, at(23))).toBeNull()
    const s = SettingsSchema.parse({})
    expect(s.app.quietHours).toEqual({ enabled: false, from: '22:00', to: '08:00' })
    expect(s.schedules).toEqual([])
  })
})
