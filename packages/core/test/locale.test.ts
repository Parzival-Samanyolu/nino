import { describe, expect, it } from 'vitest'
import { formatAgo, formatBytes, formatDate, formatDay, formatList, formatNumber, languageName } from '../src/i18n/index.js'

const day = new Date(2026, 11, 26, 8, 5).getTime() // a Saturday

// Electron has no Azerbaijani of its own, so none of this may come from Intl.
describe('Azerbaijani dates, numbers and lists', () => {
  it('writes dates and times', () => {
    expect(formatDate('az', day, { weekday: 'long', hour: '2-digit', minute: '2-digit' })).toBe('şənbə, 08:05')
    expect(formatDate('az', day, { day: 'numeric', month: 'long' })).toBe('26 dekabr')
    expect(formatDate('az', day, { day: 'numeric', month: 'short', year: 'numeric' })).toBe('26 dek 2026')
    expect(formatDate('az', day, { dateStyle: 'medium' })).toBe('26 dek 2026')
    expect(formatDate('az', day)).toBe('26.12.2026, 08:05:00')
    expect([-1, 0, 1].map((d) => formatDay('az', d as -1 | 0 | 1))).toEqual(['dünən', 'bu gün', 'sabah'])
  })
  it('writes numbers, units and sizes', () => {
    expect(formatNumber('az', 1234.5)).toBe('1.234,5')
    expect(formatNumber('az', 0.42, { style: 'percent' })).toBe('42%')
    expect(formatNumber('az', 2, { style: 'unit', unit: 'hour', unitDisplay: 'short' })).toBe('2 saat')
    expect(formatAgo('az', day, day + 5 * 60_000)).toBe('5 dəq')
    expect(formatBytes('az', 1536)).toBe('1,5 KB')
  })
  it('writes lists and language names', () => {
    expect(formatList('az', ['Ali', 'Bea', 'Cem'])).toBe('Ali, Bea və Cem')
    expect(formatList('az', ['Ali'])).toBe('Ali')
    expect(languageName('az', 'tr')).toBe('türk')
  })
  it('leaves the others to Intl', () => {
    expect(formatDate('en', day, { month: 'long', day: 'numeric' })).toBe('December 26')
    expect(formatList('tr', ['A', 'B'])).toBe('A ve B')
    expect(formatDay('ru', 1)).toBe('завтра')
  })
})
